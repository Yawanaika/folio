# 站内媒体链接同域代理方案（隐藏图床域名）

> **目标**：让站点内所有对外暴露的自托管资源链接——包括网站图标（Favicon）、博主头像、文章/笔记配图与视频、动态附件、照片墙、项目封面、音乐封面等——统一通过 Folio 自身域名（`blog.example.com`）分发，不再向浏览器、RSS 订阅器、搜索引擎或网页源码暴露 `img.example.com`。
>
> **状态**：已实施归档（对应迁移 `0007`、`0011` 与路由 `/m/[...path]`；现行架构见 [`docs/architecture.md`](./architecture.md)）。

---

## 1. 现状实查结果（源站服务器 + Cloudflare）

### 1.1 Cloudflare 侧实查（Zone: `example.com`，Free Plan）

| 域名 | DNS 记录 | 路由 / 托管方式 | 说明 |
| :--- | :--- | :--- | :--- |
| `blog.example.com` | `CNAME -> <tunnel-uuid>.cfargotunnel.com`（橙云 Proxied） | Cloudflare Tunnel `<tunnel-name>` -> `http://caddy:80` | Folio 生产入口 |
| `example.com` | `A -> 192.0.2.1`（橙云 Proxied） | Dynamic Redirect 301 -> `https://blog.example.com{path}` | 根域名跳转 |
| `img.example.com` | `AAAA -> 100::`（橙云 Proxied） | **Workers Custom Domain** -> Worker `cloudflare-imgbed` | 绑定图床存储与数据库资源 |

- 当前 Zone 下**尚未配置** Cache Rules、Origin Rules 或自定义 Worker Routes。
- `blog.example.com` 与 `cloudflare-imgbed` 位于**同一个 Cloudflare 账号与同一个 Zone** 下，天然具备边缘零跳（Service Binding）条件。

### 1.2 源站服务器侧实查

- 运行容器：`folio`（`127.0.0.1:3000`）、`caddy`（`caddy:2-alpine`，接入 `web` Docker 网络）、`cloudflared`（承接 `<tunnel-name>` 隧道）等。
- `Caddyfile` 当前对 `blog.example.com` 的配置：
  ```caddyfile
  http://blog.example.com {
      encode zstd gzip
      request_body {
          max_size 20MB
      }
      reverse_proxy folio:3000
  }
  ```
- `folio/.env`：`SITE_URL=https://blog.example.com`、`FRONTEND_ORIGIN=https://blog.example.com`。
- 备注：当前实际图床为 Cloudflare Worker `cloudflare-imgbed`（`img.example.com`）。

### 1.3 Folio 代码侧实查

- `src/server/modules/imagebed/client.ts` 上传到 `POST https://img.example.com/upload` 后，会调用 `resolvePublicImageUrl(source, target.baseUrl)` 把返回的 `/file/<key>` 拼成绝对地址 `https://img.example.com/file/<key>`，并提取 `remotePath = <key>` 存入 `media` 表。
- 站内多处持久化或渲染外部链接：
  - `media.url`（资源库）
  - `site_setting`（`favicon`、`hero.avatar`、`ogImage` 等）
  - `post.cover` 与 `post.contentMd`（Markdown 内嵌图片/视频链接）
  - `memo.imagesJson` 与 `memo.content`
  - `album.cover` 与 `photo.url`
  - `project.cover`、`bookmark.icon`、`friend_link.avatar`、`music_playlist.cover`、`music_track.cover` / `audioUrl`
  - `rss.xml`、OpenGraph Meta、JSON-LD 等对外输出

---

## 2. 代理架构方案对比

目标是让所有站内资源使用统一前缀路径，例如 **`/m/<remotePath>`**（对外即 `https://blog.example.com/m/<remotePath>`，兼容未来换域名而无需洗库）。

> 为什么推荐 `/m/<path>` 而不是直接占 `/file/<path>`？
> - 路径短、语义清晰（Media），不会和 Next.js 页面路由或未来功能冲突；
> - 代理层仅将 `/m/<path>` 映射至上游 `cloudflare-imgbed` 的 `/file/<path>`，**物理隔离**图床的 `/upload`、`/api/manage/*`、`/admin` 等管理入口，绝不随主站域名暴露。

### 方案 A（推荐）：Cloudflare 边缘薄代理 Worker + Service Binding

```mermaid
flowchart LR
    Browser["浏览器 / 搜索引擎 / RSS"] -->|"GET/HEAD blog.example.com/m/*"| CFEdge["Cloudflare Edge"]
    CFEdge -->|"Worker Route: blog.example.com/m/*"| ProxyWorker["folio-media-proxy Worker"]
    ProxyWorker -->|"Service Binding 内部直连\nGET /file/*"| ImgBed["cloudflare-imgbed Worker"]
    CFEdge -->|"其余所有路径"| Tunnel["Cloudflare Tunnel"]
    Tunnel --> Caddy["源站 Caddy"] --> Folio["Folio Next.js"]
    Folio -->|"后台上传/删除 (服务端直连)\nPOST /upload & DELETE /api/manage/delete/*"| ImgBed
```

**工作原理**：
1. 在 Cloudflare 新建一个极简 Worker（如 `folio-media-proxy`，约 40 行代码），通过 **Service Binding** 绑定现有 `cloudflare-imgbed` Worker（不走公网 DNS/TCP，零延迟、不计额外子请求费用）。
2. 在 `example.com` Zone 添加一条 Worker Route：`blog.example.com/m/*` -> `folio-media-proxy`。
3. `folio-media-proxy` 严格校验：
   - 仅放行 `GET` / `HEAD` / `OPTIONS`，其他方法一律返回 `405`；
   - 将 `/m/<key>` 重写为上游 `/file/<key>`，禁止路径穿越（`..`）与访问 `/api/*`、`/upload`、`/admin`；
   - 透传 `Range`、`If-None-Match`、`If-Modified-Since` 头，完整支持 **MP4 / WebM 视频拖动（206 Partial Content）** 与条件缓存（304）；
   - 强制附加安全与缓存响应头：`Cache-Control: public, max-age=31536000, immutable`（或配合 Cloudflare Cache API）、`X-Content-Type-Options: nosniff`，对非安全 MIME（如 `text/html`、`image/svg+xml`）降级或附加 `Content-Disposition: attachment` 防同源 XSS；
   - 可选支持 `Referer` 白名单防盗链（允许空 Referer 与 `*.example.com`）。
4. 后续可进一步在 Cloudflare WAF 为 `img.example.com` 添加访问限制（例如仅允许携带自定义秘钥 Header 或仅允许源站出口 IP 访问 `/upload` 与 `/api/manage/*`，对公网隐藏 `img.example.com/file/*`）。

**优点**：
- **零回源源站服务器**：图片和视频流完全在 Cloudflare 边缘就近出流，不占用源站 VPS 带宽、CPU、内存和 Tunnel 连接数。
- **视频体验最佳**：完整支持 HTTP `Range` 分片流式播放，避免大视频拖垮单进程 Node.js。
- **高安全性**：管理接口不会暴露在 `blog.example.com` 下；通过 Service Binding，即使将来把 `img.example.com` 的公网 DNS 撤掉（仅保留内部上传 Secret 或私有 Custom Domain），主站媒体仍可正常分发。
- **零额外成本**：Cloudflare Free 计划每日 10 万次 Worker 请求（命中 Cache Rule / 边缘缓存后请求量更低）。

### 方案 B：源站 Caddy 反向代理 `/m/*` -> `https://img.example.com/file/*`

在 `Caddyfile` 的 `http://blog.example.com` 中增加：
```caddyfile
handle_path /m/* {
    @blocked not method GET HEAD
    respond @blocked 405
    rewrite * /file{uri}
    reverse_proxy https://img.example.com {
        header_up Host img.example.com
        header_down -Set-Cookie
    }
}
```
同时在 Cloudflare Zone 增加一条 Cache Rule（命中 `blog.example.com/m/*` 时 `Cache Everything`，Edge TTL 30d）。

**优缺点**：
- 优点：不新增 Cloudflare Worker，只在源站 Caddy + CF Cache Rule 上改动即可生效。
- 缺点：缓存未命中时流量路径为 `用户 -> CF -> Tunnel -> 源站 Caddy -> CF(img.example.com)` 绕路回源一次；且视频 Range 大文件容易占用源站出口带宽与 Tunnel 隧道吞吐。

### 方案 C：Folio Next.js Route Handler 代理（`/m/[...path]/route.ts`）

**不推荐作为生产主方案**（但可作为本地 `next dev` 开发环境兜底）：
- 生产环境让单进程 Node.js 流式转发所有图片/视频会显著抬高内存与事件循环压力，同样会穿过 Tunnel + Caddy；
- 但可以在开发模式（或无外部反代的自托管部署）中提供可选的 `/m/[...path]` 路由兜底，确保本地开发访问 `/m/...` 也能正常显示图片与视频。

### 综合推荐结论

**生产环境采用「方案 A（Cloudflare 边缘薄代理 Worker + Service Binding）」+「Folio 应用层统一 URL 重写」+「本地开发 `/m/[...path]` 兜底」**。

---

## 3. Folio 应用层改造设计

### 3.1 配置模型扩展（`imagebed_setting`）

新增 1 个可选配置项（通过新迁移 `0007_xxx.sql` 与环境变量 `IMAGEBED_PUBLIC_BASE_URL` 兼容）：
- `publicBaseUrl`（或 `publicPathPrefix`）：默认空（保持兼容）；配置为 `/m` 或 `https://blog.example.com/m` 后：
  - **新上传的媒体**：`uploadToImagebed` 仍使用 `baseUrl`（`https://img.example.com`）做服务端上传与删除，但入库与返回的 `url` 自动转为 `/m/<remotePath>`（相对路径优先，页面和 RSS/OG 自动用 `toAbsoluteSiteUrl` 补全当前站点域名）。
  - **已配置的图床源域名识别**：自动把 `imagebed_setting.baseUrl`（如 `https://img.example.com`）视作内部源域。

### 3.2 全站输出统一转换与防泄漏边界

建立共享纯函数 `toPublicMediaUrl(url, config)`（位于 `src/server/modules/imagebed/public-url.ts`）：
1. **入库阶段**：新上传媒体（图片/视频）直接写入 `/m/<remotePath>`。
2. **读出与渲染兜底阶段**：
   - `settings`（`favicon`、`hero.avatar`、`ogImage`）
   - `media`、`albums`/`photos`、`memos`、`projects`、`bookmarks`、`friends`、`music`
   - `markdown` 渲染管线（新增轻量 `rehype` 插件：重写 `<img src>`、`<video src>`、`<source src>`、`<a href>` 中匹配图床域名的 URL 为 `/m/...`）
   - `rss.xml` 与 OpenGraph Meta：调用 `toAbsoluteSiteUrl()` 将 `/m/...` 转为 `https://blog.example.com/m/...`（RSS 阅读器和社交卡片要求绝对 URL）。
3. **一次性存量数据迁移脚本**：新增 `scripts/db-rewrite-media-urls.ts`（支持 `--dry-run` 预览），将 `folio.db` 中所有存量 `https://img.example.com/file/...` 替换为 `/m/...`，并更新对应文章 HTML / FTS 缓存。
4. **Caddy 上传体积联动**：如后续通过 Folio 上传大于 20MB 的视频，同步将源站 `Caddyfile` 中 `blog.example.com` 的 `request_body { max_size 20MB }` 调大至 `100MB`（与 Cloudflare Free 单次请求体 100MB 上限对齐）。

---

## 4. 安全与防滥用要点

| 风险点 | 防护措施 |
| :--- | :--- |
| **同源 XSS**（攻击者或历史文件里有 `.html` / `.svg` 挂在主站 `/m/*` 下导致窃取 `folio_session` Cookie） | 代理 Worker 对非白名单安全媒体类型（图片/视频/音频/字体/ico）强制加 `Content-Security-Policy: default-src 'none'; sandbox` 与 `X-Content-Type-Options: nosniff`，对 `.html`/`.svg` 强制 `Content-Disposition: attachment`；且 Folio 管理员 Cookie 保持 `HttpOnly; SameSite=Lax`。 |
| **图床管理后台暴露** | Worker 仅映射 `/m/<key>` -> `/file/<key>` 且仅允许 `GET`/`HEAD`，不转发 `/upload`、`/api/*`、`/admin`、`/`。 |
| **盗链消耗流量** | 代理 Worker 可选开启 `Referer` 校验（允许空 Referer、本站域名及常见 RSS/搜索引擎），并开启 Cloudflare 边缘缓存（`Cache-Control` + Cache Rule）。 |
| **原图床域名被直接访问或扫描** | 迁移稳定后，可在 Cloudflare 为 `img.example.com` 加 Custom WAF Rule：非源站出口 IP（或无自定义 Header）访问 `/file/*` 返回 403/404，彻底收口公网暴露面。 |

---

## 5. 待确认事项

确认以下 3 点后即可开始执行：
1. **代理架构**：是否确认采用 **方案 A（Cloudflare 边缘 Worker + Service Binding）**？
2. **统一路径前缀**：使用 `/m/<path>`（短且干净）还是 `/media/<path>` / `/file/<path>`？
3. **旧域名 `img.example.com` 收口策略**：
   - 阶段 1：先上线代理并全量切换站内链接，`img.example.com` 保持可访问作为平滑过渡；
   - 阶段 2（可选）：验证无误后，是否要给 `img.example.com` 加 WAF 规则禁止外部直连 `/file/*`（仅允许源站服务器上传/管理）？
