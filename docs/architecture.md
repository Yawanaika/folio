# Folio 个人站点与数字花园架构设计（v2.0 现行版）

> **项目定位**：`folio` — 极简、快速的全栈个人站点与数字花园（Personal Site & Digital Garden）。
> **技术基调**：全栈 TypeScript、Next.js 16 App Router 单进程模块化单体、SQLite 3（WAL + FTS5）单文件持久化、自建 CloudFlare-ImgBed 图床与 `/m/*` 同域媒体代理。
> **视觉隔离**：前台「纸感书房」（`src/app/(site)/site.css`）与后台「纸质编辑台」（`src/app/(admin)/admin.css`）两套样式彻底隔离、无 UI 组件库，服务端逻辑与表现层解耦。

---

## 1. 架构边界与核心决策

| 决策项 | 现行方案 | 说明 |
| :--- | :--- | :--- |
| **全栈框架** | **Next.js 16 (App Router) + React 19 单进程单体** | 单一 Node.js 进程承载公开前台、管理后台、REST API、`/m/*` 媒体代理、`/go/*` 短链、RSS/JSON Feed/OG 图/Sitemap |
| **数据与搜索** | **SQLite 3（WAL）+ `better-sqlite3` + Drizzle ORM** | 无外部 DB 进程；17 份不可变 SQL 迁移（`0000`–`0016`）带 SHA-256 防篡改校验；FTS5 `trigram` 外部内容索引（`post_search` / `bookmark_search`，联动书单与专栏检索） |
| **运行时缓存** | **进程级 `DbRuntimeCache`（`PRAGMA data_version` 驱动）** | 按领域分片缓存读结果，外部 CLI 脚本写入 SQLite 后自动通过 `data_version` 感知并失效缓存 |
| **短链与重定向** | **Next.js 16 `src/proxy.ts` + `/go/[...slug]`** | Node.js Proxy 内存 O(1) 缓存拦截 301/302 重定向与 `/go/*` 短链，自动统计命中并记录 404 死链日志 |
| **认证与权限** | **分级管理员鉴权 + 多源 OAuth + 暗号锁** | 管理员支持密码 + **TOTP 2FA**（恢复码/锁定）+ **WebAuthn Passkey** + 第三方管理员绑定；高敏接口强制 Cookie 会话隔离 Bot Token；访客评论支持 GitHub/Google/X/Telegram/LINUX DO/Steam；文章/笔记/动态/相册均支持 `visibility='password'` 暗号锁 |
| **媒体与图床** | **自建 CloudFlare-ImgBed + `/m/*` 同域代理 + 模糊保护** | 服务端代理上传（`sharp` 魔数/像素上限/隐私安全 EXIF 提取与剥离/可选 WebP·AVIF 转码，视频 ≤50MB）、AES-256-GCM 加密 Token、DNS Pinning SSRF 防护、`/m/*` 沙箱 CSP 与模糊图防原图直链泄露 |
| **发信与通知** | **零依赖原生 SMTP + Resend / Telegram Bot** | 原生 `node:net`/`node:tls` SMTP（STARTTLS/SSL）与 Resend 通道，支撑评论回复通知（可退订）、友链自助申请通知与 Newsletter 期刊/月报群发 |
| **备份与运维** | **WAL 在线热备 + R2 异地热备 + 后台健康运维** | `better-sqlite3` `.backup()` 在线热备 + SHA-256 校验 + R2 异地加密归档 + 后台系统健康面板、在线对账、脱敏全站 JSON/Markdown 归档导出与 SSRF 安全外链死链巡检 |

---

## 2. 总体架构与请求流

```mermaid
flowchart TB
    Client["浏览器 / RSS 阅读器 / 搜索引擎 / Telegram Bot"] --> ReverseProxy["Caddy / Nginx (HTTPS 反代)"]
    ReverseProxy --> NextProxy["src/proxy.ts (Next.js 16 Proxy)<br/>O(1) 短链 & 301/302 重定向"]
    NextProxy --> App

    subgraph App ["Folio Single-Process Monolith (Node.js 22)"]
        direction TB
        Site["app/(site)/*<br/>公开前台 (Server Components)"]
        Admin["app/(admin)/admin/*<br/>管理后台 (Cookie / 2FA / Passkey)"]
        MediaRoute["app/m/[...path]<br/>同域媒体代理 + 模糊保护 + CSP 沙箱"]
        Feeds["app/rss.xml, feed.json, llms.txt, friends/opml, sitemap.ts, robots.ts, api/og"]
        API["app/api/*<br/>Route Handlers (handle() 统一包装)"]

        subgraph Infra ["src/server/ 基础设施"]
            HTTP["http/: errors / origin / rate-limit / write-guard / audit"]
            Auth["auth/: JWT(ver) / scrypt / TOTP / WebAuthn / OAuth / content-unlock"]
            Cache["cache/: DbRuntimeCache (PRAGMA data_version)"]
            MD["markdown/: unified + sanitize + TOC + Tufte 边注 + 真 MathML + Mermaid SVG + 双链"]
            Storage["storage/: image / exif / link-probe / reconcile-core / r2-client / alert / public-ip / friend-feed"]
        end

        Modules["src/server/modules/* (28 个领域模块)"]
        DBLayer["src/server/db/: open / client / migrate / schema"]
    end

    Site -->|"直连 Service (零内部 HTTP)"| Modules
    Feeds -->|"直连 Service"| Modules
    Admin -->|"读直连 / 写走 API"| Modules
    API --> HTTP
    HTTP --> Auth
    HTTP --> Modules
    MediaRoute --> Modules
    Modules --> Cache
    Modules --> MD
    Modules --> Storage
    Modules --> DBLayer

    DBLayer --> SQLite[("data/folio.db<br/>SQLite WAL + FTS5")]
    Storage -->|"HTTPS + DNS Pinning"| ImgBed[("CloudFlare-ImgBed")]
    Storage -->|"S3v4 + AES-256-GCM"| R2[("Cloudflare R2 异地备份")]
    Modules -->|"原生 SMTP / Resend / External API"| External["SMTP / OAuth / Bangumi / Steam / 友链 RSS"]
```

### 核心分层约束

1. **读走 Service，写走 Route Handler**：`app/(site)/*`、`rss.xml`、`feed.json`、`sitemap.ts` 在服务端直连领域服务，禁止 SSR 内部请求 `/api/*`；所有写操作经 `app/api/*` + `handle()` 统一承接。
2. **模块工厂模式**：`src/server/modules/<name>/service.ts` 导出 `createXxxService(db)`，`index.ts` 通过 `getXxxService()` 注入 `getDb()`，单测直接注入 `:memory:` Drizzle 实例跑真 SQL。
3. **契约与编译期隔离**：Zod 契约集中在模块 `contracts.ts`；应用服务端代码首行声明 `import "server-only"`；供 Docker 容器内 CLI 脚本（`scripts/*.ts`）复用的零依赖纯工具放在 `src/server/storage/`（不引入 `server-only` 与 `@/` 别名）；`better-sqlite3` 与 `sharp` 声明在 `serverExternalPackages`，严禁进入客户端或 `src/lib/`。

---

## 3. 目录与 28 个领域模块

```text
folio/
├── src/
│   ├── proxy.ts                   # Next.js 16 Node.js Proxy（全站重定向与 /go/* 短链）
│   ├── app/
│   │   ├── (site)/                # 公开前台（首页、文章、笔记、专栏、知识图谱、书单、动态、书签、项目、照片、音乐、动漫、游戏、Now、留言、友链、归档、搜索、标签/分类、独立页）
│   │   ├── (admin)/admin/         # 管理后台（仪表盘、统计、内容、专栏、书单、快捷收集、动态、评论、订阅、分类标签、书签、项目、相册、音乐、动漫、游戏、Now、友链、外链、短链、媒体、设置、审计）
│   │   ├── api/                   # 公开与后台 REST Route Handlers
│   │   ├── m/[...path]/           # 同域媒体代理与模糊保护
│   │   ├── go/[...slug]/          # 短链兜底路由
│   │   └── rss.xml/、feed.json/、llms.txt/、friends/opml/、sitemap.ts、robots.ts、manifest.ts
│   ├── components/                # 跨端纯展示组件（艺术签名 SVG 引擎、图标等）
│   ├── lib/                       # 前后端共享纯工具（导航分组、模糊图辅助、热力图、行级 Diff、后台 API 客户端等）
│   └── server/
│       ├── db/                    # 连接(open.ts)、延迟单例(client.ts)、不可变迁移(0000–0016)、schema/
│       ├── auth/                  # JWT 会话、scrypt、TOTP 2FA、WebAuthn 校验、暗号锁 Cookie、Bot Token
│       ├── cache/                 # DbRuntimeCache（分域失效 + data_version 跨进程感知）
│       ├── http/                  # handle()、errors、origin、ip、rate-limit、write-guard、audit ALS
│       ├── markdown/              # unified + remark-gfm + rehype-sanitize + MathML + Mermaid SVG + TOC + Tufte 边注 + 双链
│       ├── storage/               # sharp 转码校验、隐私 EXIF 提取、外链探活、在线对账核心、R2 备份、告警、public-ip SSRF、friend-feed
│       └── modules/               # 28 个领域模块（见下表）
├── scripts/                       # CLI 运维脚本（migrate / seed / backup / restore / reconcile / links:check / sync-friend-feeds / maintenance.sh）
├── deploy/                        # 宿主机自动更新脚本（auto-update.sh）
└── docs/                          # 现行文档与历史已归档方案
```

| 领域分组 | 模块（`src/server/modules/`，共 28 个） |
| :--- | :--- |
| **内容与花园** | `posts`（长文/笔记/独立页、草稿、版本历史、双链、图谱、预览）、`series`（专栏）、`taxonomy`（分类与标签）、`search`（FTS5 全文检索）、`memos`（碎碎念动态）、`portability`（Markdown/书签导入导出） |
| **收藏与展示** | `books`（书单）、`bookmarks`（书签与元数据抓取）、`projects`（项目）、`albums`（相册与照片）、`music`（书房歌单与网易云解析）、`anime`（Bangumi 同步）、`games`（Steam 档案）、`now`（Now 近况） |
| **社区与分发** | `comments`（评论/留言与原生 SMTP/Resend 邮件通知）、`friends`（友链、健康检查与 RSS 聚合）、`external-links`（导航外链）、`newsletter`（双重确认邮件订阅与文章群发）、`reactions`（阅读/点赞/访客与 404/短链分析） |
| **媒体与系统** | `media`（媒体台账、引用检查、模糊图生成）、`imagebed`（CloudFlare-ImgBed 客户端与同域重写）、`redirects`（301/302 重定向与短链）、`settings`（站点/导航/Hero 签名配置）、`backup`（R2 配置与手动触发） |
| **认证与治理** | `auth`（管理员登录、TOTP 2FA、Passkey WebAuthn）、`oauth`（多源第三方登录与绑定）、`bot`（Telegram Bot 令牌与联动）、`audit`（审计日志） |

---

## 4. SQLite 数据库架构（`0000`–`0016`）

### 4.1 连接策略与事务约定

- 延迟初始化单例 `getDb()` / `getSqlite()`，保证 `next build` 在无持久化卷环境下不触碰磁盘。
- 统一在 `src/server/db/open.ts` 配置：`journal_mode = WAL`、`synchronous = NORMAL`、`foreign_keys = ON`、`busy_timeout = 5000`、`temp_store = MEMORY`。
- 多步写事务统一采用 `db.transaction(..., { behavior: "immediate" })`，避免 WAL 读升级写触发 `SQLITE_BUSY_SNAPSHOT`。
- 所有迁移文件不可修改；启动或执行 `pnpm db:migrate` 时逐文件校验 `__migrations.sha256`。

### 4.2 数据表全景（39 张业务表 + 2 张 FTS5 虚拟表 + 1 张迁移账本）

| 领域 | 表名 | 关键说明 |
| :--- | :--- | :--- |
| **系统与认证** | `__migrations`, `user`, `webauthn_credential`, `oauth_account`, `github_user`, `site_setting`, `audit_log` | `user` 含 `token_version`、TOTP 密钥/恢复码与失败锁定；`site_setting` 中 `private.*` 仅服务端可读 |
| **博客与花园** | `post`, `post_draft`, `post_revision`, `post_link`, `series`, `category`, `tag`, `post_tag`, `post_search` (FTS5) | `post` 含 `kind` / `maturity` / `series_id` / `visibility` / `access_password_hash`；`post_search` 由 `AFTER UPDATE OF ... WHEN ...` 触发器同步防写放大 |
| **动态与收藏** | `memo`, `book`, `bookmark`, `bookmark_search` (FTS5), `project`, `album`, `photo`, `music_playlist`, `music_track`, `anime_item`, `anime_sync_state` | `memo` 支持暗号锁与内联 `#标签`；`bookmark_search` 为 `trigram` FTS5 外部内容表 |
| **媒体与图床** | `media`, `imagebed_setting` | 图床 Token 以 AES-256-GCM 加密存储；`media` 记录模糊预览与远端路径 |
| **社区与分发** | `comment`, `comment_email_optout`, `friend_link`, `friend_feed_item`, `external_link`, `newsletter_subscriber`, `newsletter_broadcast` | 友链聚合每站最多保留最新 8 条；订阅采用 `pending -> active -> unsubscribed` 双重确认流 |
| **统计与路由** | `post_view`, `like_record`, `site_metric`, `site_visit`, `redirect_rule`, `not_found_log` | 访客标识为 `HMAC-SHA256(VISITOR_SALT, ip + UA + acceptLanguage)`，不落明文 IP |

---

## 5. 安全、媒体与发信基线

- **分层鉴权与会话安全**：`requireAdmin()` 允许 Cookie 或 Bot Token；高敏写/读配置（改密、2FA、Passkey、系统设置、图床、OAuth、Bot、邮件通道、R2 备份、Newsletter 群发、导入导出、审计日志）强制 `requireAdminSession()`。JWT 含 `ver` 与 `user.token_version` 联动，支持即时吊销。
- **同源、限流与只读模式**：所有 Cookie 写接口强制 `assertSameOrigin()` + `assertWritable()` + 分场景滑动窗口 `enforceRateLimit()`；客户端 IP 仅按 `TRUSTED_PROXY_HEADER` 提取。
- **暗号锁隔离**：`visibility='password'` 内容由 `POST /api/content/unlock` 通过 `scrypt` 验证后签发 `HttpOnly` `folio_unlock` Cookie；RSS（含 `?kind=memo`）、JSON Feed、Sitemap、全文搜索、知识图谱、公开动态标签及原始 Markdown 接口均强制过滤或遮罩。
- **媒体安全流水线**：上传经 `sharp` 魔数/尺寸校验（禁 SVG、防像素炸弹、剥离 EXIF）并走 DNS Pinning 传至图床；公开出口经 `createSiteMediaRewriter()` / `redactBlurredUrlsInText()` 替换为同域 `/m/*` 或模糊预览；`/m/*` 响应附带 `CSP: default-src 'none'; sandbox` 防止同源脚本执行。
- **出站与发信防护**：图床、友链 RSS 抓取与元数据探测共用 `src/server/storage/public-ip.ts` 封禁回环/私网/链路本地/非 GUA IPv6 并执行 DNS Pinning；邮件支持零依赖原生 SMTP（STARTTLS/SSL）与 Resend，发信凭证加密落库。

---

## 6. 部署拓扑与运维闭环

- **镜像交付**：`main` 推送经 `.github/workflows/release.yml` 跑完 `typecheck → lint → test → build` 后构建 `amd64/arm64` 镜像推至 GHCR；`Dockerfile` `runner` 阶段显式复制 `src/server/db`、`src/server/storage`、`src/server/auth/password.ts` 与 `scripts/` 以支撑容器内直接执行运维脚本。
- **日常维护（`scripts/maintenance.sh`）**：单次串联 `pnpm db:backup --prune [--r2]`（在线热备 + 可选 Cloudflare R2 加密上传）→ `pnpm db:reconcile`（冗余计数、双链、FTS5 重建、90 天一次性 404 噪音/30 天过期未确认订阅/陈旧友链聚合清理 + `incremental_vacuum` + `optimize`）→ `pnpm friends:sync-feeds`（友链 RSS 聚合同步），失败时发送 Telegram / Webhook 告警。
- **自动更新与回滚**：宿主机可选安装 `deploy/auto-update.sh` systemd timer，检测新镜像后先热备再拉起并校验 `/api/health`，不健康自动回滚并告警。详见 [`docs/deployment.md`](./deployment.md)。
