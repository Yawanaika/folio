# Folio

极简、快速的个人站点与数字花园：博客长文、演化笔记、专栏与知识图谱、边注排版、书单书架、碎碎念动态、暗号锁、书签导航、项目展示、照片墙、书房音乐、动漫与游戏档案、Now 近况、评论留言、友链聚合与邮件订阅，全部跑在一个 Node 进程里。

采用 **全栈 TypeScript + Next.js App Router 单进程单体 + SQLite 3 (WAL / FTS5) + 自建 CloudFlare-ImgBed 图床**。
前台是「杂志排版 / 纸感书房」视觉，管理后台是独立的「纸质编辑台」设计系统，两套样式（`site.css` / `admin.css`）完全隔离。

架构设计见 [`docs/architecture.md`](./docs/architecture.md)，部署与镜像发布见 [`docs/deployment.md`](./docs/deployment.md)。

## 核心特性

**内容与写作**

- **博客 + 数字花园**：统一管理长文（`post`）、演化笔记（`note`，萌芽 / 成长 / 常青三态）与独立页（`page`）；支持 `[[slug]]` 双向链接（编辑器实时补全）、悬浮预览卡片、反向链接（Backlinks）、数字花园健康体检（悬空死链 / 孤儿笔记 / 长期萌芽）与交互式知识图谱（`/graph`）。
- **专栏、公式与图表**：支持长文/笔记归档为连载专栏（`/series`、`/series/[slug]`，后台拖拽/按钮章节排序）；GFM 脚注自动渲染为 Tufte 边注；内置真 LaTeX→MathML 数学公式编译器与零依赖服务端 Mermaid SVG 渲染；提供 `/llms.txt` 与纯 Markdown 端点（`/api/posts/[slug]?format=md`）。
- **暗号锁（访问控制）**：长文、笔记、独立页、碎碎念与相册（`/photos/[slug]`）均支持 `password` 暗号保护（`scrypt` 校验 + `HttpOnly` 签名 Cookie 解锁），RSS / JSON Feed / Sitemap / 搜索、评论与公开标签均自动隔离防泄密。
- **完整写作台与导入导出**：服务端 `unified + rehype-sanitize` 安全渲染、中文友好锚点 TOC、自动暂存草稿、版本历史可视化行级 Diff 与回滚、发布态改 slug 自动创建 301 重定向、定时发布、Callout/边注/表格快捷插入、全局媒体选择器与图片/视频直传、实时预览、快捷收集（`/admin/capture`）以及 Markdown / 书签 / 全站脱敏归档导入导出。
- **阅读器体验与全文搜索**：文章阅读器支持字号与衬线/无衬线偏好、长文阅读进度记忆与续读提示、Canvas 金句分享卡片（PNG）；SQLite FTS5 `trigram` 检索覆盖文章、笔记、书签、书单与专栏。

**站点模块**

- **碎碎念动态**：`/memos` 与 `/memos/[id]` 永久链接短想法流，支持 Markdown 渲染、图文附件、内联 `#标签` 筛选、置顶、点赞与暗号锁。
- **书单书架**：`/books` 阅读记录与书评书摘（在读 / 已读 / 想读状态、评分、进度、关联站内读书笔记并在书评页反向展示对应书籍卡片）。
- **书签收藏**：`/bookmarks` 网址收藏夹，后台支持自动抓取元数据与图标、分类筛选、批量操作、外链死链巡检、全文检索与导入导出。
- **项目展示**：`/projects` 作品集，支持封面、技术栈、仓库/演示地址、精选置顶、显隐与排序。
- **照片墙与媒体保护**：`/photos` 与 `/photos/[slug]` 相册独立页，上传时自动提取隐私安全 EXIF（相机/镜头/焦距/光圈/快门/ISO，不落 GPS）并支持可选 WebP/AVIF 转码；全站媒体支持 `/m/*` 同域代理、图床存量同步、引用反查与模糊保护。
- **书房音乐**：`/music` 背景唱片机，后台可解析网易云歌单（`@meting/core` + TTL 缓存 + 备用 API），也可手工录入曲目；播放器跨页面持续播放。
- **动漫藏馆 / 游戏档案 / Now**：`/anime`（支持 Bangumi 同步与番剧/剧场版/漫画等多媒体类型）、`/games`（Steam 游戏库与游玩统计）、`/now`（当下近况页，联动近期在看番剧与近期在玩游戏）。
- **友链、自助申请与 OPML**：`/friends` 展示友链、自助申请入口（Turnstile / 蜜罐防刷 + 后台审核队列）、友链 RSS/Atom/JSON Feed 聚合时间轴与 `/friends/opml` 导出导入；导航栏可配置「外链」分组下拉。
- **Newsletter 期刊工具与零依赖 SMTP**：支持双重确认（Double Opt-in）邮件订阅、一键退订、后台单篇推送 / 自定义期刊 / 月报一键生成 / HTML 预览 / 测试发信与防公式注入 CSV 导出；发信通道内置零依赖原生 SMTP（STARTTLS / SSL）与 Resend。
- **短链重定向与 404 统计**：Next.js 16 `proxy.ts` 内存 O(1) 缓存拦截全站 301/302 重定向与 `/go/*` 短链跳转，并自动记录 404 死链日志辅助配置跳转。
- **首页个人名片**：全屏 Hero + 动态艺术签名（SVG 引擎驱动，后台可调配色/笔触），社交入口支持二维码，滚动后收起为导航栏签名。
- **动态导航与主题**：导航标签（图标、路径、显隐）全部后台可配；暗色 / 亮色主题按 `localStorage` + `prefers-color-scheme` 初始化，无闪烁。

**互动与统计**

- **评论闭环与多源登录**：文章 / 笔记 / 动态 / 照片评论与 `/guestbook` 留言板，支持匿名评论、评论回复邮件通知（含退订）与统一 OAuth 第三方登录（GitHub / Google / X / Telegram / LINUX DO / Steam，兼容访客登录与管理员显式绑定登录），可选 Telegram Bot 评论通知联动。
- **阅读与访客统计**：阅读量按「文章 + 访客 + 日」去重，点赞防刷；全站浏览量在 `site_visit` 去重累计，后台 `/admin/analytics` 提供活跃热力图、来源分析、404 死链与短链命中统计。
- 访客标识为 `HMAC-SHA256(VISITOR_SALT, ip + UA + acceptLanguage)`，库中不落明文 IP。

**安全与运维**

- **单进程零外部依赖**：公开前台、管理后台、REST API、RSS（`/rss.xml`）、JSON Feed（`/feed.json`）、动态 OG 图（`/api/og`）与 Sitemap 共用一个 Node 进程，单文件 SQLite（WAL）持久化，基于 `PRAGMA data_version` 自动失效运行时缓存，支持 `SIGTERM` / `SIGINT` 优雅落盘关闭。
- **统一 API 包装**：`handle()` 统一 `x-request-id`、结构化日志、Zod `422`、`AppError`、`SQLITE_BUSY* → 503`、`429 + Retry-After`，并基于 `AsyncLocalStorage` 自动写审计日志。
- **多层鉴权与写保护**：管理员会话 JWT 绑定 `token_version`（改密/登出即时吊销）；支持 **TOTP 两步验证（2FA）**（密码与第三方管理员登录均强制接入）+ 恢复码 + 登录失败锁定 + **WebAuthn Passkey** 无密码登录；高敏配置接口强制 Cookie 会话（隔离 Bot Token）；内置同源校验、`TRUSTED_PROXY_HEADER` 防伪造、滑动窗口限流与 `SITE_READ_ONLY=1` 一键只读维护。
- **自建图床与同域代理**：服务端代理上传，`sharp` 魔数校验（禁 SVG、限制像素防炸弹）与 EXIF 剥离，支持 ≤50MB 视频；API Token 用 AES-256-GCM 加密存库，DNS Pinning 防 SSRF；`/m/*` 代理附带 `CSP: default-src 'none'; sandbox` 防同源 XSS。
- **数据库运维与异地热备**：迁移带 SHA-256 防篡改校验；`db.backup()` 在线热备 + **Cloudflare R2 异地加密热备（Gzip + AES-256-GCM）** + 失败告警；强制校验哈希与外键完整性后原子恢复；`db:reconcile` 覆盖计数、FTS5、双链与过期数据清理。

## 技术栈

| 层 | 选型 |
| :--- | :--- |
| 运行时 | Node.js 22 LTS（`engines >=22`）、pnpm 10（镜像内固定 10.30.3） |
| 框架 | Next.js 16 App Router + React 19（Server Components 直连领域服务，写操作走 Route Handlers） |
| 数据 | `better-sqlite3` + Drizzle ORM 0.45 + `drizzle-kit`，SQLite WAL + FTS5 |
| 校验 | Zod 4（API 入参、环境变量、站点设置、快照、图床配置） |
| Markdown | `unified` + `remark-gfm` + `rehype-sanitize` + `rehype-highlight` |
| 安全 | `jose`（HS256 JWT）+ `node:crypto`（scrypt、AES-256-GCM、TOTP 2FA、WebAuthn Passkey 验签） |
| 发信 / 备份 | 零依赖原生 SMTP（`node:net`/`node:tls` STARTTLS/SSL）+ Resend；Cloudflare R2 S3v4 加密热备 |
| 图片 | `sharp`（魔数校验、宽高读取、EXIF 剥离） |
| 测试 | Vitest 5（`:memory:` 真实迁移 + Service / Route / 运维脚本集成测试） |
| 部署 | Docker 多架构镜像（amd64/arm64）→ GHCR → Compose + Caddy |

## 快速开始（本地开发）

```bash
# 1. 安装依赖（需要 Node 22+ 与 pnpm）
pnpm install

# 2. 配置环境变量（至少填写 32 字符的 AUTH_SECRET）
cp .env.example .env.local
openssl rand -base64 48   # 生成 AUTH_SECRET

# 3. 初始化数据库与管理员账号（密码至少 12 位）
pnpm db:migrate
ADMIN_USERNAME=admin ADMIN_PASSWORD='your-strong-password-12+' pnpm db:seed-admin

# 4. （可选）写入中文纸感书房示范文章、花园笔记与示例项目
pnpm db:seed-demo

# 5. 启动开发服务
pnpm dev
```

- 前台书房：`http://localhost:3000`
- 管理后台：`http://localhost:3000/admin`（登录后在「站点与图床」页面配置 CloudFlare-ImgBed 地址与 Token 并测试连接）
- 健康探针：`http://localhost:3000/api/health`
- 订阅与索引：`/rss.xml`（支持 `?kind=post|note|memo`）、`/feed.json`、`/sitemap.xml`

> 运维脚本（`scripts/*.ts`）默认不加载 `.env.local`；使用非默认数据库路径时请显式传 `DATABASE_PATH`。

## 站点结构

### 前台（`src/app/(site)`）

| 路径 | 说明 |
| :--- | :--- |
| `/` | 首页：全屏个人名片 Hero + 最新内容 |
| `/posts`、`/posts/[slug]` | 长文列表与详情（TOC、Tufte 边注、反向链接、暗号锁、阅读量、点赞、评论） |
| `/notes`、`/notes/[slug]` | 数字花园笔记列表与详情 |
| `/series`、`/series/[slug]` | 连载专栏与章节列表 |
| `/graph` | 双向链接知识图谱 |
| `/books` | 书单书架与读书笔记 |
| `/memos`、`/memos/[id]` | 碎碎念动态流与单条永久链接（Markdown、图文、标签筛选、暗号锁、点赞、评论） |
| `/bookmarks` | 书签收藏与检索 |
| `/projects` | 项目展示 |
| `/photos`、`/photos/[slug]` | 照片墙与相册独立页（EXIF、模糊保护、暗号锁、评论） |
| `/music` | 书房音乐（歌单 + 跨页播放器） |
| `/anime`、`/games`、`/now` | 动漫藏馆、游戏档案与 Now 近况 |
| `/guestbook` | 访客留言板 |
| `/friends` | 友链与友链 RSS 聚合动态 |
| `/archive` | 时间归档 |
| `/tags/[slug]`、`/categories/[slug]` | 标签 / 分类聚合 |
| `/search` | 全文搜索 |
| `/about`、`/[slug]` | 关于页与自定义独立页（由 `kind='page'` 驱动） |

另有 `/m/[...path]`（同域媒体代理）、`/go/[...slug]`（短链跳转）、`/rss.xml`（支持 `?kind=post|note|memo&tag=&category=&series=`）、`/feed.json`（JSON Feed 1.1，筛选参数与 RSS 对齐）、`/llms.txt`（AI 友好站点索引）、`/friends/opml`（友链 OPML 导出）、`/api/og`（动态 OG 图）、`/sitemap.xml`、`/robots.txt` 与 `/api/health`。

### 管理后台（`src/app/(admin)/admin`）

支持全局 `Cmd/Ctrl + K` 命令面板、文章/书签批量操作与仪表盘系统健康运维（SQLite/WAL 状态、一键在线对账、脱敏全站 JSON/Markdown 归档导出）：`/admin/login`、`/admin`（仪表盘）、`/admin/analytics`（访问统计、热力图与 404 日志）、`/admin/posts`（内容管理 + 编辑器 + 导入导出）、`/admin/series`（专栏与章节排序）、`/admin/books`（书单）、`/admin/capture`（快捷收集）、`/admin/memos`（动态）、`/admin/comments`（评论审核）、`/admin/newsletter`（邮件订阅与期刊群发）、`/admin/taxonomy`（分类与标签）、`/admin/bookmarks`（书签与外链死链巡检）、`/admin/projects`、`/admin/albums`、`/admin/music`、`/admin/anime`（动漫）、`/admin/games`（游戏）、`/admin/now`（近况）、`/admin/friends`（友链审核、OPML 与聚合同步）、`/admin/links`（外链）、`/admin/redirects`（短链与 301/302 重定向）、`/admin/media`（媒体库、图床同步与引用反查）、`/admin/settings`（站点 / 导航 / Hero 签名 / 2FA 与 Passkey / 图床与转码 / 邮件发信通道 / R2 异地备份 / 第三方登录 / Bot）、`/admin/audit`（审计日志）。

## 常用脚本

| 命令 | 说明 |
| :--- | :--- |
| `pnpm dev` | 开发服务器（Turbopack） |
| `pnpm build` / `pnpm start` | 生产构建 / 启动 |
| `pnpm typecheck` | `tsc --noEmit`（strict + `noUncheckedIndexedAccess`） |
| `pnpm lint` | ESLint（`eslint-config-next`） |
| `pnpm test` | Vitest 内存 SQLite 集成与单元测试 |
| `pnpm db:generate` | 由 Drizzle schema 生成迁移草稿 |
| `pnpm db:migrate` | 执行未应用的不可变 SQL 迁移（含 SHA-256 校验） |
| `pnpm db:seed-admin` | 初始化 / 重置管理员账号 |
| `pnpm db:seed-demo` | 写入示范文章、花园笔记、独立页与示例项目 |
| `pnpm db:backup --prune` | WAL 在线热备 + 完整性校验 + 滚动保留 |
| `pnpm db:backup:r2` | WAL 在线热备 + Gzip/可选 AES-256-GCM 加密上传 Cloudflare R2 + 远程保留清理 |
| `pnpm db:restore <file>` | 校验 SHA-256 与外键完整性后安全恢复（先停服；旧备份无校验文件需加 `--allow-unverified`） |
| `pnpm db:restore:r2 --list \| --latest` | 列出或拉取解密/校验 R2 异地备份到本地 |
| `pnpm db:reconcile` | 对账修复分类/标签/相册/访客计数、重建 `post_link` 与 FTS5 索引，并清理过期 404/未确认订阅/陈旧友链聚合 |
| `pnpm links:check` | 扫描文章、笔记与书签中的外部链接并报告异常/死链（SSRF 防护，支持 `--scope=all\|posts\|bookmarks`） |
| `pnpm friends:sync-feeds` | 抓取同步全部可见友链的 RSS / Atom / JSON Feed（支持 `--strict`；已接入 `maintenance.sh`） |
| `tsx scripts/db-rewrite-media-urls.ts` | 一次性将库内历史图床直链改写为 `/m/*` 同域代理路径（支持 `--dry-run`） |

## 环境变量

完整清单与注释见 [`.env.example`](./.env.example)。常用项：

| 变量 | 说明 |
| :--- | :--- |
| `AUTH_SECRET` | **必填**，≥32 字符。会话 JWT 签名 + 图床/OAuth/Bot/邮件通道/R2 密钥加密主密钥 |
| `DATABASE_PATH` | SQLite 文件路径，默认 `./data/folio.db` |
| `FRONTEND_ORIGIN` | 同源校验与 WebAuthn Origin 基准，如 `https://blog.example.com` |
| `SITE_URL` | 对外公开地址（RSS / JSON Feed / Sitemap / Robots / Canonical），缺省回退 `FRONTEND_ORIGIN` |
| `TRUSTED_PROXY_HEADER` | 受信任的反代 IP 头：`x-real-ip`（默认）\| `cf-connecting-ip`（Cloudflare 代理/Tunnel）\| `x-forwarded-for` \| `none` |
| `VISITOR_SALT` | 访客去重盐，缺省由 `AUTH_SECRET` 派生 |
| `SITE_READ_ONLY` | `1` = 只读维护模式（拦截所有写操作，保留登录浏览与短链重定向） |
| `IMAGEBED_*` | 图床与同域代理（`IMAGEBED_PUBLIC_BASE_URL`）默认配置；也可在后台配置并加密存库 |
| `BOT_*` | 可选 Telegram Bot 联动配置（`BOT_API_TOKEN` / `BOT_WEBHOOK_URL` / `BOT_WEBHOOK_SECRET`） |
| `R2_*` | 可选 Cloudflare R2 异地加密热备（`R2_BUCKET` / `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_ENCRYPT_KEY` 等）；也可后台加密配置 |
| `TELEGRAM_ALERT_*` / `ALERT_WEBHOOK_*` | 可选维护任务失败或自动更新回滚告警通道 |
| `SKIP_FRIEND_FEED_SYNC` | `1` = `scripts/maintenance.sh` 每日维护时跳过友链 RSS 同步 |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | 仅 `db:seed-admin` 使用的一次性初始化参数 |

Docker 部署额外使用 `FOLIO_IMAGE`、`FOLIO_BIND_PORT`、`FOLIO_DATA_DIR`、`FOLIO_BACKUP_DIR`、`SITE_DOMAIN`。

## Docker 与 CI/CD

### 本地 Docker 验证

```bash
./deploy.sh init     # 从 .env.example 生成 .env（需填写 ≥32 字符的 AUTH_SECRET）
./deploy.sh up       # 校验配置、构建镜像并后台启动
./deploy.sh logs     # 跟踪日志
./deploy.sh status   # 容器状态
./deploy.sh down     # 停止并移除容器
```

其余命令（`config` / `build` / `restart` / `shell`）见 `./deploy.sh` 的 usage。

### 生产部署（GHCR + Compose）

推送到 `main` 后，[release.yml](./.github/workflows/release.yml) 先跑 `typecheck / lint / test / build`，再构建双架构镜像推到 `ghcr.io/yawanaika/folio`（标签 `latest` / `sha-<7位>` / `v*`）。CI 不接触服务器，服务器只拉镜像：

```bash
# 服务器上，服务目录（~/services/folio）
docker compose pull && docker compose up -d
```

服务器目录只放 `compose.yaml`、`.env`、`data/`、`backups/`；需要内置 Caddy 自动签发 HTTPS 时叠加 `compose.caddy.yaml` 与 `Caddyfile`。回滚只需在 `.env` 固定 `FOLIO_IMAGE=ghcr.io/yawanaika/folio:sha-<7位提交>` 后重新 `pull && up -d`。

想装一次就自动跟随 `latest`，使用 [`deploy/auto-update.sh`](./deploy/auto-update.sh)：`sudo ./auto-update.sh install` 会安装每 5 分钟检查一次的 systemd timer，镜像变化时先热备数据库再更新并校验 `/api/health`，失败自动回滚。

首次部署、管理员初始化、在线热备与每日维护（[`scripts/maintenance.sh`](./scripts/maintenance.sh)）、回滚与排障见 [`docs/deployment.md`](./docs/deployment.md)。

## 目录结构

```text
folio/
├── src/
│   ├── app/
│   │   ├── (site)/            # 公开前台（独立 layout + site.css）
│   │   ├── (admin)/admin/     # 管理后台（独立 layout + admin.css）
│   │   ├── api/               # Route Handlers（统一 handle() 包装）
│   │   ├── m/[...path]/       # 同域媒体代理与模糊保护路由
│   │   ├── go/[...slug]/      # 短链兜底路由（配合 src/proxy.ts O(1) 重定向）
│   │   ├── rss.xml/、feed.json/、sitemap.ts、robots.ts
│   │   └── layout.tsx         # 根布局：站点元信息 + 主题初始化
│   ├── proxy.ts               # Next.js 16 Node.js Proxy（短链与 301/302 重定向）
│   ├── components/            # 跨端纯展示组件（签名 SVG、图标等）
│   ├── lib/                   # 前后端共享工具与 DTO
│   └── server/                # 仅服务端（模块与基础层）
│       ├── db/                # 连接、Drizzle schema、不可变迁移（0000–0016）
│       ├── auth/、cache/、http/、markdown/、storage/
│       └── modules/           # 28 个领域模块：contracts + service + index(+ test)
├── scripts/                   # CLI 运维脚本（tsx）
├── deploy/auto-update.sh
├── docs/                      # architecture.md / deployment.md
├── data/                      # 运行时 SQLite（gitignore，部署时挂载）
└── compose.yaml / Dockerfile / deploy.sh
```

## 文档

- [`docs/architecture.md`](./docs/architecture.md)：架构边界、分层约束、数据库模型、图床流水线与安全基线
- [`docs/deployment.md`](./docs/deployment.md)：CI 产物、首次部署、备份恢复、日常维护与回滚
- [`AGENTS.md`](./AGENTS.md)：给编码 Agent（以及人）的开发约定
