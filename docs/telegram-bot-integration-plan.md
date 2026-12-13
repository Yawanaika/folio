# Folio × doro-bot × folio-status 联动设计与接口规范

> **状态**：方案已确认（采用**路径 A** 独立探活域名、`BOT_DISPLAY_URL` 留空仅显示纯文本 `Telegram Bot`），进入三端代码实施阶段
> **涉及仓库**：
> - `folio`：`/Users/yawanaika/Space/CodeSpace/folio`（Next.js 16 + SQLite + CloudFlare-ImgBed）
> - `doro-bot`：`/Users/yawanaika/Space/CodeSpace/doro-bot`（Python 3.13 + `python-telegram-bot`）
> - `folio-status`：`/Users/yawanaika/Space/CodeSpace/folio-status`（Cloudflare Workers + D1，`status.yawanaika.com`）

---

## 1. 目标与能力清单

在同机部署（`yika` 服务器 Docker `web` 网络）的前提下，打通以下 4 块能力：

1. **Bot 指令发布内容（支持图片与视频）**
   - `/memo`：发送动态（碎碎念），支持纯文本、单图/单视频、Telegram 多图/多视频相册（Media Group，上限 9 个）、`#标签` 与心情提取。
   - `/post`、`/note`：发送文章或数字花园笔记，支持「草稿收集模式」（连续发送多段文字、Markdown、图片、视频或 `.md` 文件，自动上传图床转 Markdown），点击按钮发布或存为草稿。
   - `/bm`：发送书签，仅传 URL 即可复用 Folio 自动抓取标题与 Favicon 能力。
   - `/friend`：添加友链，支持单行参数或附图自动上传为头像，也支持缺参时引导补全。
   - `/photo`：上传单张/多张照片或视频到指定相册（复用 Folio 照片墙图片/视频双支持）。
2. **留言 / 评论实时推送（内网 Webhook 方案）**
   - 访客在 **文章/笔记（`post`）、动态（`memo`）、相册图片（`photo`）、留言板（`guestbook`）** 下提交评论后，Folio 异步推送事件给 `doro-bot`，由 `doro-bot` 实时推送给管理员。
   - 推送消息明确包含：**评论所在位置（类型 + 标题/摘要 + 直达链接）**、访客身份（含 OAuth 来源）、楼中楼被回复父评论摘要、评论状态（已发布 / 待审核）与评论正文。
   - 自动忽略蜜罐垃圾评论（`status="spam"`）和博主自身发表的评论（`isAdmin=true`）。
3. **Telegram 内直接审核与回复评论**
   - 推送消息附带内联操作按钮：`[✅ 通过]`、`[🚫 标为垃圾]`、`[🗑 删除]`（带二次确认）、`[🔗 打开页面]`。
   - 支持在 Telegram 中直接**引用回复**该推送消息（或使用 `/reply <评论ID> <内容>`），以博主身份回复对应访客评论；回复待审评论时自动审核通过。
4. **`folio-status` 纳入 `doro-bot` 运行监控**
   - 在 `status.yawanaika.com` 增加 `bot`（`机器人 · doro-bot`）监控项，覆盖 90 天可用率条、24h 响应延迟趋势、自动故障事件与恢复通知、RSS 与 `/badge/bot.svg` 徽章。

---

## 2. 总体架构与网络拓扑

`folio` 与 `doro-bot` 部署在同一台服务器（`yika`），接入同一个外部 Docker 网络 `web`；`doro-bot` 在进程内启动一个轻量内网 HTTP 服务（默认监听 `0.0.0.0:8090`，**不向宿主机暴露公网端口**），同时承接评论 Webhook 与健康探活。

```mermaid
flowchart TB
    Admin["博主 (Telegram 私聊)"] <--> TG["Telegram / 本地 telegram-bot-api"]
    TG <-->|"Polling (getUpdates / sendMessage)"| Bot["doro-bot 容器\n(Docker web 网络)"]

    subgraph Server ["yika 服务器 (外部 Docker 网络: web)"]
        Bot -->|"HTTP + Bearer BOT_API_TOKEN\nhttp://folio:3000/api/admin/*"| Folio["folio 容器\n(Next.js 16 :3000)"]
        Folio -->|"异步 Webhook + HMAC-SHA256\nPOST http://doro-bot:8090/internal/webhooks/comment"| Bot
        Caddy["caddy 容器"] -->|"反代主站"| Folio
        Caddy -.->|"可选方案 1: 仅放行 /internal/health"| Bot
        Folio -.->|"可选方案 2: /api/bot/health 代理"| Bot
        BotDB[("data/folio/state.sqlite3\n消息映射 / 幂等 / 草稿")] --- Bot
        FolioDB[("data/folio.db\nSQLite WAL")] --- Folio
    end

    Folio -->|"HTTPS 上传/删除媒体"| ImgBed["CloudFlare-ImgBed\n(img.yawanaika.com)"]

    subgraph CF ["Cloudflare Edge"]
        Status["folio-status Worker\n(status.yawanaika.com, 每 2 分钟 Cron)"]
        StatusDB[("Cloudflare D1")] --- Status
    end

    Status -->|"GET /api/health"| Caddy
    Status -->|"GET 探活 bot 健康接口"| Caddy
    Status -->|"故障/恢复告警\nhttps://api.telegram.org"| TG
```

### 安全边界原则

- **指令鉴权**：`doro-bot` 所有 Folio 指令、草稿消息、回复消息、内联按钮回调均强制校验 `effective_chat.type == PRIVATE` 且 `effective_user.id in ADMIN_USER_IDS`。
- **写接口鉴权**：`doro-bot` 调用 `folio` 使用独立的 `BOT_API_TOKEN`（`Authorization: Bearer`），使用 `crypto.timingSafeEqual` 校验，不暴露管理员登录密码或 Cookie。
- **Webhook 鉴权**：`folio` → `doro-bot` 携带 `X-Folio-Timestamp` + `X-Folio-Signature`（HMAC-SHA256），校验签名并检查 5 分钟时间窗口防重放。
- **内网隔离**：`doro-bot` 的 `:8090` 端口仅绑定容器内网络，不映射宿主端口；`/internal/webhooks/comment` 绝不对外暴露。

---

## 3. 接口契约规范

### 3.1 Folio 管理 API 的 Bot 鉴权扩展

#### 管理后台在线配置与环境变量兜底（`folio`）

Folio 管理后台 `/admin/settings` 提供 **「Telegram Bot 联动（doro-bot）」** 配置卡片，配置项使用 AES-256-GCM 加密存入 `site_setting`（键名 `private.bot.integration`，对外隐藏，前端不回显明文）：

- **接口**：
  - `GET /api/admin/bot` / `PUT /api/admin/bot`：读取 / 保存 Bot 联动开关、Bot API Token（支持一键生成/复制/清除）、评论自动推送开关、Webhook 地址与签名密钥；
  - `POST /api/admin/bot/test`：发送带 HMAC-SHA256 签名的 `X-Folio-Event: ping` 请求校验 `doro-bot` 连通性与密钥一致性（不写入评论表，不向 Telegram 发垃圾消息）。
- **生效优先级与默认行为**：
  - 后台已保存配置优先；未在后台保存时可回退以下可选环境变量；
  - **若未启用或未填写 Webhook 地址与签名密钥，默认不推送任何评论通知**。

| 环境变量（可选回退） | 是否必需 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `BOT_API_TOKEN` | 可选（也可后台配置） | 空 | 服务端调用 `/api/admin/*` 的 Bearer Token（≥32 字符） |
| `BOT_WEBHOOK_URL` | 可选（也可后台配置） | 空 | `doro-bot` 接收评论事件的完整 URL，同机推荐 `http://doro-bot:8090/internal/webhooks/comment` |
| `BOT_WEBHOOK_SECRET` | 可选（也可后台配置） | 空 | HMAC-SHA256 签名密钥（≥32 字符） |

#### 鉴权与 CSRF 改造方式（零侵入复用全部现有后台路由）

- **`src/server/auth/guard.ts`**：
  - 现有 `getAdminSession()` 通过 `next/headers` 的 `cookies()` 校验管理员 JWT Cookie。
  - 在 `requireAdmin()` 内保持现有函数签名不变，新增 `getBotAdminSession()`：通过 `next/headers` 的 `headers()` 读取 `Authorization: Bearer <token>`，若与 `env.BOT_API_TOKEN`（长度 ≥32）经 `crypto.timingSafeEqual` 匹配，则从 `user` 表取 `isAdmin = true` 的主管理员记录，并将审计上下文 `setAuditActor({ id: admin.id, username: `${admin.username}(bot)` })`。
  - **优点**：所有现成的 `/api/admin/*` Route Handlers 无需改动签名，自动获得 Bot Bearer 鉴权 + 现有 `handle()` 审计日志记录 + `assertWritable()` 只读维护拦截。
- **`src/server/http/origin.ts`**：
  - 当前 `assertSameOrigin(request)` 在服务端直连（无 `Origin` 和 `Sec-Fetch-Site` 请求头）时已默认放行。为语义清晰，可保留现状并补充单测覆盖「Bearer 无 Origin 放行 / 跨站 Origin 拒绝」。

#### 复用的 Folio 管理接口清单

| 场景 | 接口 | 备注 / 必要微调 |
| :--- | :--- | :--- |
| 上传图片 / 视频 | `POST /api/admin/media/upload` | 现成。`multipart/form-data`，字段 `file`；图片 ≤10MB（PNG/JPEG/WebP/GIF/AVIF，自动去 EXIF），视频 ≤50MB（MP4/WebM/MOV/Ogg）。返回 `MediaDto`（含 `url`、`mime`、`width`、`height`、`sizeBytes`、`remotePath`）。 |
| 发动态（碎碎念） | `POST /api/admin/memos` | 现成。JSON：`{ content, images, tags, mood, isPinned, isPublic }`。`images` 最多 9 项，视频 URL 若不含视频后缀需附 `#video` 标记（遵循 `src/lib/media-type.ts`）。 |
| 发文章 / 笔记 | `POST /api/admin/posts` | **微调**：`createPostInput.slug` 改为可选（空时后端按标题/时间戳自动生成唯一合法 slug，如 `post-20261213-a1b2c3`，冲突自动加随机后缀）。其余字段 `kind` / `title` / `summary` / `content` / `cover` / `categoryId` / `tags` / `status` 全部现成，且 `tags` 自动按名称/slug 复用或新建。 |
| 查分类列表 | `GET /api/admin/categories` | 现成。供 Bot 在 `/post` 模式中按名称匹配或提供按钮选择分类。 |
| 发书签 | `POST /api/admin/bookmarks` | 现成。JSON：`{ url, title?, category?, tags?, description?, icon? }`；不传 `title`/`icon` 时自动抓取目标站点元数据。 |
| 发友链 | `POST /api/admin/friends` | 现成。JSON：`{ name, url, avatar?, description?, category? }`。 |
| 查相册列表 | `GET /api/admin/albums` | 现成。供 `/photo` 指令按 slug/名称匹配目标相册或弹出选择按钮。 |
| 上传照片/视频到相册 | `POST /api/admin/albums/[id]/photos` | 现成。支持 `multipart/form-data`（`file` + `title` / `caption` / `location` / `camera` / `takenAt`）一步完成图床上传 + 相册入库。 |
| 查询评论（补拉兜底） | `GET /api/admin/comments` | **微调**：新增可选查询参数 `afterId`（仅返回 `id > afterId` 的非垃圾、非管理员评论，按 `id ASC` 返回），供 `doro-bot` 启动时补拉停机期间遗漏的评论。 |
| 博主回复评论 | `POST /api/admin/comments` | 现成。JSON：`{ parentId, content }`；若父评论为 `pending`，后端自动将其转为 `approved`。 |
| 审核评论状态 | `PATCH /api/admin/comments/[id]` | 现成。JSON：`{ status: "approved" \| "pending" \| "spam" }`；同步更新动态评论数。 |
| 删除评论 | `DELETE /api/admin/comments/[id]` | 现成。同步更新动态评论数。 |

---

### 3.2 Folio → doro-bot 评论实时推送 Webhook 契约

#### 触发条件

在 `POST /api/comments`（`src/app/api/comments/route.ts`）调用 `commentsService.createPublic()` 落库成功后触发：

- 若 `env.BOT_WEBHOOK_URL` 未配置 → 跳过；
- 若 `result.status === "spam"`（蜜罐命中）→ **跳过，不推送**；
- 若 `result.comment.isAdmin === true`（管理员本人发表）→ **跳过，不推送**；
- 其余（`approved` 或 `pending` 访客评论）→ 组装评论上下文，异步非阻塞推送，**绝不阻塞访客 `201` 响应**。

#### 请求定义

- **Method & URL**：`POST ${BOT_WEBHOOK_URL}`（默认 `http://doro-bot:8090/internal/webhooks/comment`）
- **Headers**：
  - `Content-Type: application/json; charset=utf-8`
  - `X-Folio-Event: comment.created`
  - `X-Folio-Delivery-Id: <uuid-v4>`
  - `X-Folio-Timestamp: <unix-epoch-seconds>`
  - `X-Folio-Signature: sha256=<hex(HMAC-SHA256(BOT_WEBHOOK_SECRET, "${timestamp}.${rawBody}"))>`
- **Body JSON**：

```json
{
  "event": "comment.created",
  "deliveryId": "f9a1c5b6-1234-4abc-9def-0123456789ab",
  "occurredAt": "2026-12-13T03:30:00.000Z",
  "comment": {
    "id": 42,
    "status": "approved",
    "content": "这篇文章太实用了，照着配一次跑通！",
    "createdAt": "2026-12-13T03:30:00.000Z",
    "author": {
      "name": "张三",
      "email": "zhangsan@example.com",
      "url": "https://zhangsan.dev",
      "provider": "github",
      "profileUrl": "https://github.com/zhangsan",
      "isAdmin": false
    },
    "target": {
      "type": "post",
      "id": 15,
      "label": "文章《Next.js 16 折腾笔记》",
      "title": "Next.js 16 折腾笔记",
      "excerpt": "",
      "postKind": "post",
      "albumTitle": "",
      "albumSlug": "",
      "href": "/posts/nextjs-16#comment-42",
      "url": "https://blog.yawanaika.com/posts/nextjs-16#comment-42",
      "thumbnailUrl": ""
    },
    "parent": {
      "id": 38,
      "authorName": "博主",
      "excerpt": "注意 Caddy 里的 request_body 限制…"
    }
  }
}
```

#### 4 类目标的 `target` 精准映射规则

从 `src/server/modules/comments/service.ts` 抽离公共方法 `resolveCommentTarget(targetType, targetId)`，同时服务后台列表与 Webhook 推送：

| `target.type` | 展示标签 `target.label` | 补充字段 | 跳转路径 `target.href` |
| :--- | :--- | :--- | :--- |
| `post`（`kind="post"`） | `文章《${post.title}》` | `postKind: "post"`, `title` | `/posts/${slug}#comment-${commentId}` |
| `post`（`kind="note"`） | `笔记《${post.title}》` | `postKind: "note"`, `title` | `/notes/${slug}#comment-${commentId}` |
| `memo` | `动态 #${memo.id}：「${前40字}…」` | `excerpt`（前 80 字） | `/memos#memo-${targetId}` |
| `photo` | `相册《${album.title}》· 照片「${photo.title \|\| '#' + photo.id}」` | `albumTitle`, `albumSlug`, `title`, `thumbnailUrl`（经公共媒体 URL 重写） | `/photos?album=${albumSlug}` |
| `guestbook` | `留言板` | — | `/guestbook#comment-${commentId}` |

#### 可靠性与重试策略

- **Folio 发送端**：新建 `src/server/modules/comments/notify.ts`，单次请求超时 `5000ms`；遇到网络错误或 HTTP 5xx/429 时，最多重试 2 次（间隔 `2s`、`6s`），失败后仅记结构化日志，不影响业务主流程。
- **doro-bot 接收端**：
  - 校验签名与时间戳（允许 ±300 秒偏差），不通过返回 `401`。
  - 以 `comment.id` 为主键写入本地 SQLite 表 `notified_comments` 做幂等去重：若已存在直接返回 `200 { ok: true, deduplicated: true }`，避免重试重复推送。
  - 推送成功后更新 `tg_chat_id`、`tg_message_id` 返回 `200 { ok: true, notified: true }`；若推送 Telegram 失败，删除占位记录并返回 `502` 触发 Folio 退避重试。
- **重启防漏兜底**：`doro-bot` 启动完成进入 polling 后，异步执行一次 `reconcile_missed_comments()`：查询本地最大 `comment_id`（首次启动记为当前线上最新 ID，不把历史旧评论刷屏补推），拉取 `GET /api/admin/comments?afterId=<maxId>` 补推停机窗口内漏掉的评论。

---

### 3.3 doro-bot 健康检查端点与 `folio-status` 监控接入

#### doro-bot 内网健康接口：`GET /internal/health`

由 `doro-bot` 同一内网 `aiohttp` 服务提供（默认 `:8090`），采用**后台缓存探活**（每 60 秒调用一次 `bot.get_me()` 更新内存状态），避免监控请求直接触发 Telegram API 限流。

- **正常响应**（HTTP `200`）：

```json
{
  "ok": true,
  "degraded": false,
  "service": "doro-bot",
  "version": "0.1.0",
  "uptimeSeconds": 86420,
  "polling": true,
  "localMode": true,
  "telegram": {
    "ok": true,
    "botUsername": "doro_bot",
    "lastCheckedAt": "2026-12-13T03:29:15.000Z",
    "consecutiveFailures": 0
  },
  "folio": {
    "enabled": true,
    "webhookListening": true
  }
}
```

- **异常状态判定规则**：
  - `application.updater.running` 为 `false`（polling 已停止）→ 返回 HTTP **`503`**，`ok: false, polling: false` → `folio-status` 判为 **`outage`（服务中断）**。
  - `polling: true`，但 `telegram.consecutiveFailures >= 3`（连续 3 分钟无法连通 Telegram Bot API）→ 返回 HTTP **`200`**，`ok: true, degraded: true, reason: "Telegram API 连续探活失败"` → `folio-status` 判为 **`degraded`（性能降级）**。
  - 进程无响应 / 连接超时 → `folio-status` 判为 **`outage`**。

#### Cloudflare Edge（`folio-status`）→ `yika` 服务器探活路径对比

`folio-status` 代码本身只依赖配置变量 `BOT_HEALTH_URL` 与可选鉴权头，以下两条部署路径**二选一**即可（推荐路径 A）：

| 方案 | 架构路径 | 优点 | 缺点 |
| :--- | :--- | :--- | :--- |
| **路径 A（推荐，独立解耦）** | `folio-status` → CF Tunnel → `yika` Caddy（`bot-health.yawanaika.com`）→ `http://doro-bot:8090/internal/health` | `folio` 容器升级/重启时**不会误报** `doro-bot` 宕机；Caddy 仅白名单放行 `GET/HEAD /internal/health`，其余路径直接 `respond 404`；配合 `Bearer BOT_HEALTH_TOKEN` 或 CF Access Service Token | 需在 CF 增加一条 DNS + Tunnel Ingress 规则和 6 行 Caddyfile |
| **路径 B（零新域名）** | `folio-status` → `https://blog.yawanaika.com/api/bot/health`（Folio 代理）→ `http://doro-bot:8090/internal/health` | 不需要新增 DNS / Tunnel / Caddy 配置 | `folio` 容器重启或故障时会连带导致 `bot` 探测异常 |

> **Caddyfile 示例（路径 A）**：
> ```caddyfile
> http://bot-health.yawanaika.com {
>     @health {
>         method GET HEAD
>         path /internal/health
>     }
>     handle @health {
>         reverse_proxy doro-bot:8090
>     }
>     respond 404
> }
> ```

#### `folio-status` 侧改动清单

- **D1 数据库**：[migrations/0001_init.sql](file:///Users/yawanaika/Space/CodeSpace/folio-status/migrations/0001_init.sql) 中 `check_logs.service_id` / `daily_stats.service_id` / `incidents.service_id` 均为无 `CHECK` 约束的 `TEXT`，**无需新建 D1 迁移**。
- **`src/types.ts`**：
  - `ServiceId` 扩展为 `"blog" | "imgbed" | "dav" | "bot"`；
  - `ServiceDefinition.kind` 新增 `"bot-health"`；`displayUrl` 允许为空字符串 `""`。
- **`src/config.ts` & `wrangler.jsonc`**：
  - `wrangler.jsonc` 的 `vars` 新增 `BOT_HEALTH_URL`（必填后启用 `bot` 监控项）、`BOT_DISPLAY_URL`（可选，如 `https://t.me/<bot_username>` 或留空）；更新 `SITE_SUBTITLE` 为 `"博客、图床、WebDAV 与 Telegram Bot 实时服务状态监控"`；
  - Secrets（通过 `wrangler secret put` 写入）：`BOT_HEALTH_TOKEN`（可选，携带为 `Authorization: Bearer`），以及可选 `BOT_ACCESS_CLIENT_ID` / `BOT_ACCESS_CLIENT_SECRET`（如使用 CF Access 保护）。
  - 服务定义：
    - `id: "bot"`
    - `name: "机器人 · doro-bot"`
    - `englishName: "Telegram Bot"`
    - `description: "Telegram 内容发布、评论推送与服务健康探针"`
- **`src/probe.ts`**：
  - 新增 `probeBotHealth()`：请求 `service.probeUrl`（带 `Authorization: Bearer ${BOT_HEALTH_TOKEN}` 及可选 CF Access 头），校验 HTTP 200 且 `ok === true && polling === true`；若 `degraded === true` 或延迟超过 `DEGRADED_LATENCY_MS` 返回 `degraded`；否则 `operational`。
- **`src/index.ts`**：
  - `VALID_SERVICE_IDS` 加入 `"bot"`，自动支持手动事件与 `GET /badge/bot.svg`。
- **`src/ui.ts`**：
  - `renderServiceRow()` 当 `service.displayUrl` 为空时渲染纯文本 `<span class="service-host">Telegram Bot</span>`，避免在公开监控页暴露健康检查域名。
- **告警通道提醒**：`folio-status` 的 `TG_API_BASE` 建议保持默认 `https://api.telegram.org`，避免 `yika` 服务器整体宕机时连同告警通道一起失效。

---

## 4. doro-bot 指令、交互流与媒体处理设计

### 4.1 完整命令与触发方式

所有以下命令仅在**管理员私聊**下响应，非管理员或群聊静默/提示拒绝：

| 命令 / 动作 | 用法示例 | 行为与返回 |
| :--- | :--- | :--- |
| **`/memo`** | ① 发图/视频/多图配文：`/memo 今天天气真好 #日常 #摄影`<br>② 纯文本：`/memo 记一条灵感 #想法`<br>③ 回复已有图文/视频消息：`/memo #标签` | 自动提取 `#标签`（最多 12 个）和可选 `@心情`（如 `@开心`），媒体并发上传图床（≤9 个，视频自动带 `#video` 标记），调用 `POST /api/admin/memos`，返回动态链接与 `[🗑 删除]` 按钮（可选）。 |
| **`/bm`** | `/bm https://example.com`<br>`/bm https://example.com 工具 #效率 很好用的小工具` | 第一个参数为 URL；可选第 2 参数若非 `#` 开头且不长于 20 字作分类（默认 `常用`），提取 `#标签`，其余文本作简介；调用 `POST /api/admin/bookmarks` 自动抓标题与图标并回显卡片。 |
| **`/friend`** | `/friend 站点名 https://site.com [分类] [简介]`（可带一张图片作头像）<br>或直接发 `/friend` 触发键值/多行输入引导 | 若附带图片则先上传图床得头像 URL；调用 `POST /api/admin/friends` 并回显结果。 |
| **`/photo`** | ① 发单图/多图/视频配文：`/photo <相册slug> [标题]`<br>② 发图配文：`/photo`（未指定相册时，Bot 暂存媒体并弹出相册列表按钮，点选即传） | 调用 `POST /api/admin/albums/[id]/photos`（`multipart/form-data` 直传），支持批量上传多张图片/视频并汇总返回成功数量与相册链接。 |
| **`/post` / `/note`** | **草稿收集模式**：<br>1. `/post 文章标题`（或 `/note 笔记标题`）开启写作态<br>2. 连续发送：纯文本/Markdown、图片、视频、多图相册、或 `.md` 文件（图片/视频自动上传图床并转 `![](url)` / `![](url#video)` 追加）<br>3. 子指令设置元信息：`/meta slug=xxx category=技术 tags=Next.js,Docker summary=摘要`；发送图片配文 `/cover` 设为封面<br>4. 点击草稿控制栏按钮 `[🚀 立即发布]` / `[📝 存为草稿]` / `[👁 预览元信息]` / `[❌ 放弃]` | 彻底突破 Telegram 单条配文 1024 字限制，适合手机端碎片化拼装图文/视频长文；草稿持久化在本地 SQLite，容器重启不丢失；支持直接发 `.md` 文件一键建文章。 |
| **`/folio`** | `/folio` 或 `/folio help` | 展示 Folio 全部快捷指令速查与当前连接状态（不与 JM `/status` 冲突）。 |
| **评论交互** | 点击推送卡片上的内联按钮，或**直接引用回复**该推送卡片 | 按钮执行审核/标垃圾/删除并原地刷新卡片状态；引用回复直接以博主身份回复该评论并回显成功提示。 |
| **`/reply`** | `/reply 42 感谢留言！` | 显式按评论 ID 以博主身份回复（作为引用回复的备选方式）。 |

### 4.2 Telegram 媒体与 Media Group 聚合处理

1. **支持的消息媒体类型**：
   - `message.photo` → 取 `photo[-1]`（最高分辨率 JPEG）
   - `message.video` → 原视频流（MP4/MOV 等）
   - `message.animation` → 动图（MP4/GIF）
   - `message.document` → 仅当 `mime_type` 属于 `image/*` 或 `video/*`（允许发送未压缩原图/原视频），或文章草稿模式下 `filename.endswith(".md")`
2. **文件大小前置校验**：
   - 依据 `LOCAL_MODE` 决定下载上限：
     - `LOCAL_MODE=true`：图片上限 10 MB，视频上限 50 MB（与 Folio `MAX_IMAGE_BYTES` / `MAX_VIDEO_BYTES` 完全一致）；
     - `LOCAL_MODE=false`（官方 Bot API）：下载上限 20 MB（图片 10 MB / 视频 20 MB），超限时直接回复明确提示（建议压缩或开启本地 Bot API）。
3. **Media Group 防抖聚合器**：
   - 以 `(chat_id, media_group_id)` 为键在内存中缓冲收到的消息列表，收到首条消息时启动 `1.2s` 延迟任务，期间新到的同组消息追加并重置短延迟（最长等待 `3.0s`）。
   - 到期后按 `message_id` 升序排列，提取首条非空 `caption` 作为指令与文本，按并发度 `3` 依次下载并上传到 Folio，收集全部上传结果后统一执行 `/memo`、`/photo` 或追加到 `/post` 草稿。
4. **视频 URL 标识兼容**：
   - 根据 `POST /api/admin/media/upload` 返回的 `{ url, mime }`，若 `mime.startswith("video/")` 且 `url` 路径不以 `.mp4/.webm/.mov/.m4v/.ogv/.ogg` 结尾，则在写入 `memo.images` 或文章 Markdown `![](...)` 时自动附加 `#video`（与 [src/lib/media-type.ts](file:///Users/yawanaika/Space/CodeSpace/folio/src/lib/media-type.ts) 保持 100% 一致）。

### 4.3 评论推送卡片样式与回调编码

#### 推送消息模板（Telegram HTML）

```text
🔔 收到新评论 · 已发布（或 ⏳ 待审核）

📍 位置：📝 文章《Next.js 16 折腾笔记》
👤 访客：张三 (GitHub)
↳ 回复 @博主：「注意 Caddy 里的 request_body 限制…」

💬 内容：
这篇文章太实用了，照着配一次跑通！

🕒 2026-12-13 11:30 · #42
💡 直接回复此消息即可作为博主回复该评论
```

- 内联键盘（按当前评论状态动态渲染）：
  - 若 `status === "pending"`：
    - 第一行：`[✅ 通过]` `[🚫 垃圾]` `[🗑 删除]`
    - 第二行：`[🔗 查看原文]`（URL 按钮）
  - 若 `status === "approved"`：
    - 第一行：`[🚫 标为垃圾]` `[🗑 删除]` `[🔗 查看原文]`
  - 点击 `[🗑 删除]` 后原地切换为二次确认行：`[⚠️ 确认删除 #42]` `[↩️ 取消]`。
  - 每次状态变更后**原地编辑通知卡片**（复用 `jm_handlers.py` 的 `Message is not modified` 防报错风格），顶部状态徽章同步更新为 `✅ 已通过` / `🚫 已标为垃圾` / `🗑 已删除`。

#### 按钮 `callback_data` 规范（严格 ≤ 64 字节）

统一由 `doro_bot/telegram/folio_callbacks.py` 编解码，前缀 `fl:`，不与 JM 的 `jm:` 冲突：

| 动作 | `callback_data` 格式 | 示例 |
| :--- | :--- | :--- |
| 评论审核通过 | `fl:c:ok:<comment_id>` | `fl:c:ok:42` |
| 评论标为垃圾 | `fl:c:sp:<comment_id>` | `fl:c:sp:42` |
| 评论请求删除 | `fl:c:dl:<comment_id>` | `fl:c:dl:42` |
| 评论确认删除 | `fl:c:dlc:<comment_id>` | `fl:c:dlc:42` |
| 评论取消删除 | `fl:c:dlx:<comment_id>` | `fl:c:dlx:42` |
| 相册选择上传 | `fl:ph:al:<batch_id>:<album_id>` | `fl:ph:al:a1b2c3:3` |
| 草稿立即发布 | `fl:dr:pub` | `fl:dr:pub` |
| 草稿存为草稿 | `fl:dr:sav` | `fl:dr:sav` |
| 草稿预览元信息 | `fl:dr:pre` | `fl:dr:pre` |
| 草稿放弃 | `fl:dr:can` | `fl:dr:can` |

### 4.4 doro-bot 本地 SQLite 存储结构

独立文件 `FOLIO_DATABASE_PATH`（默认 `var/folio/state.sqlite3`，容器挂载 `./data:/app/var`，重启持久化）：

```sql
-- 评论通知幂等与 Telegram 消息映射（支撑直接回复评论 + 重启补拉）
CREATE TABLE IF NOT EXISTS notified_comments (
    comment_id    INTEGER PRIMARY KEY,
    delivery_id   TEXT NOT NULL DEFAULT '',
    tg_chat_id    INTEGER NOT NULL,
    tg_message_id INTEGER NOT NULL,
    target_type   TEXT NOT NULL,
    target_id     INTEGER NOT NULL,
    status        TEXT NOT NULL,
    created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notified_comments_msg
    ON notified_comments (tg_chat_id, tg_message_id);

-- 文章/笔记草稿会话态（重启不丢草稿）
CREATE TABLE IF NOT EXISTS post_drafts (
    user_id       INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL DEFAULT 'post',
    title         TEXT NOT NULL,
    slug          TEXT NOT NULL DEFAULT '',
    summary       TEXT NOT NULL DEFAULT '',
    cover         TEXT NOT NULL DEFAULT '',
    category_id   INTEGER,
    tags_json     TEXT NOT NULL DEFAULT '[]',
    blocks_json   TEXT NOT NULL DEFAULT '[]',
    updated_at    INTEGER NOT NULL
);
```

### 4.5 doro-bot 目录规划（严格遵守现有分层依赖规则）

```text
doro_bot/
├── config.py                         # 新增 FolioSettings + InternalServerSettings
├── bootstrap.py                      # 装配 Folio 插件/Handlers + 内网 HTTP 服务生命周期
├── integrations/
│   └── folio/
│       ├── __init__.py
│       ├── client.py                 # 基于 httpx.AsyncClient 的 Folio API 客户端
│       └── models.py                 # 强类型 dataclass DTO 与错误类型
├── features/
│   └── folio/
│       ├── __init__.py
│       ├── parser.py                 # 指令参数 / #标签 / @心情 / /meta 解析纯函数
│       ├── repository.py             # SQLite: notified_comments + post_drafts
│       ├── service.py                # 发布编排 / 评论推送去重 / 启动补拉 / 审核回复
│       └── webhook_server.py         # aiohttp 内网服务 (/internal/webhooks/comment, /internal/health)
└── telegram/
    ├── folio_callbacks.py            # fl:* 回调编解码
    ├── folio_rendering.py            # 评论推送卡片、发布结果、草稿预览 HTML 渲染与按钮构建
    ├── media_group.py                # Media Group 防抖聚合器
    └── folio_handlers.py             # /memo /post /note /bm /friend /photo /reply + 回复监听 + 按钮回调
```

> **新增依赖**：仅在 `doro-bot/pyproject.toml` 新增 `aiohttp>=3.11`（用于内网轻量 HTTP Server）；HTTP 客户端直接复用 `python-telegram-bot` 已包含的 `httpx`。

---

## 5. 部署与配置变更清单

### 5.1 Docker Compose 网络互通

两侧 `compose.yaml` 取消注释外部 `web` 网络：

- `folio/compose.yaml`：接入 `networks: [web]`，环境变量补全 `BOT_API_TOKEN`、`BOT_WEBHOOK_URL`、`BOT_WEBHOOK_SECRET`（及如选路径 B 的 `BOT_HEALTH_URL` / `BOT_HEALTH_TOKEN`）。
- `doro-bot/compose.yaml`：接入 `networks: [web]`，环境变量补全 `FOLIO_*` 与 `INTERNAL_SERVER_*`，并可配置 Docker `healthcheck` 探测 `http://127.0.0.1:8090/internal/health`。

### 5.2 环境变量示例

**`folio/.env` 新增：**

```dotenv
BOT_API_TOKEN=<openssl rand -hex 32>
BOT_WEBHOOK_URL=http://doro-bot:8090/internal/webhooks/comment
BOT_WEBHOOK_SECRET=<openssl rand -hex 32>
```

**`doro-bot/.env` 新增：**

```dotenv
FOLIO_ENABLED=true
FOLIO_BASE_URL=http://folio:3000
FOLIO_API_TOKEN=<与 folio BOT_API_TOKEN 相同>
FOLIO_DATABASE_PATH=/app/var/folio/state.sqlite3

# 内网 Webhook 与健康探活服务（仅监听容器内网，不映射公网端口）
INTERNAL_SERVER_ENABLED=true
INTERNAL_SERVER_HOST=0.0.0.0
INTERNAL_SERVER_PORT=8090
FOLIO_WEBHOOK_SECRET=<与 folio BOT_WEBHOOK_SECRET 相同>
HEALTH_CHECK_TOKEN=<与 folio-status BOT_HEALTH_TOKEN 相同>
```

**`folio-status` 新增：**

- `wrangler.jsonc` `vars`：
  - `BOT_HEALTH_URL`: `"https://bot-health.yawanaika.com/internal/health"`（路径 A）或 `"https://blog.yawanaika.com/api/bot/health"`（路径 B）
  - `BOT_DISPLAY_URL`: `""`（留空不暴露域名，或填 `https://t.me/<你的bot用户名>`）
- Secrets（`wrangler secret put`）：
  - `BOT_HEALTH_TOKEN`（与 `doro-bot` 的 `HEALTH_CHECK_TOKEN` 一致）

---

## 6. 分阶段实施与验证计划

| 阶段 | 仓库 | 核心改动 | 验证标准 |
| :--- | :--- | :--- | :--- |
| **Phase 1** | `folio` | 1. `env.ts` 新增 Bot 配置项<br>2. `guard.ts` 支持 `BOT_API_TOKEN` Bearer 鉴权 + 审计 actor<br>3. `posts` 支持可选 `slug` 自动生成<br>4. `comments` 抽离单条目标解析、`afterId` 查询、新建 `notify.ts` 异步 HMAC Webhook 派发（含超时与退避重试）<br>5. 如选路径 B，新增 `GET /api/bot/health` | 新增 Vitest 集成测试（Bearer 鉴权、伪造 Token 拒绝、slug 自动生成、4 类评论目标解析、spam/admin 跳过推送、HMAC 签名与重试）；`pnpm typecheck && pnpm lint && pnpm test && pnpm build` 全绿 |
| **Phase 2** | `doro-bot` | 1. `pyproject.toml` 加入 `aiohttp`，更新 `uv.lock`<br>2. `config.py` 新增 `FolioSettings` 与 `InternalServerSettings`<br>3. 实现 `integrations/folio/`、`features/folio/`（含内网 Webhook + Health Server、SQLite 持久化、启动补拉）、`telegram/folio_*` + `media_group.py`<br>4. `bootstrap.py` 集成启动与优雅停机（同时保留现有 JM 功能不受影响） | 编写纯假实现 `pytest`（签名校验、幂等去重、健康检查 polling/degraded 状态、指令与 Media Group 聚合、草稿状态机、审核回调与回复映射）；`.venv/bin/python -m pytest -q` 全绿 |
| **Phase 3** | `folio-status` | 1. `types.ts` / `config.ts` / `wrangler.jsonc` 增加 `bot` 服务<br>2. `probe.ts` 新增 `probeBotHealth()`（校验 `ok`、`polling`、`degraded` 与延迟）<br>3. `index.ts` 与 `ui.ts` 支持 `bot` 徽章、手动事件与无 `displayUrl` 渲染<br>4. 更新 README 与单元测试 | `pnpm typecheck && pnpm test` 全绿；`wrangler dev` 下验证 `/`、`/api/status`、`/badge/bot.svg` 与 `__scheduled` 探测 |
| **Phase 4** | 服务器运维 | 1. 两侧 `compose.yaml` 接入 `web` 网络并填入密钥<br>2. 配置探活路由（路径 A 的 CF DNS + Tunnel + Caddy，或路径 B 无需配置）<br>3. `folio-status` 写入 `BOT_HEALTH_TOKEN` Secret 并 `pnpm deploy`<br>4. 端到端实测：发动态/图/视频、发书签、发友链、传相册、草稿发文章、前台留言触发 TG 推送 → 按钮审核 + 引用回复、监控页显示 4 项全绿 | 全部功能端到端验证通过 |

---

## 7. 已确认评审结论

1. **`folio-status` 探活 `doro-bot` 的路径**：采用 **路径 A**（独立探活域名如 `bot-health.yawanaika.com`，Caddy 仅白名单放行 `GET/HEAD /internal/health` + `Authorization: Bearer <BOT_HEALTH_TOKEN>`，与 `folio` 进程解耦；`folio` 侧不新增代理探活端点）。
2. **`folio-status` 页面上 `bot` 的展示链接（`BOT_DISPLAY_URL`）**：留空 `""`，公开状态页仅显示纯文本标签 `Telegram Bot`，不对外暴露探活域名或链接。
