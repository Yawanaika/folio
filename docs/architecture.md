# Folio 博客系统架构设计（定稿 v1.0）

> **项目定位**：`folio` — 极简、快速的个人博客与数字花园（Personal Blog & Digital Garden）。
> **技术基调**：TypeScript 全栈、Next.js App Router 单进程模块化单体、SQLite 3（WAL 单文件数据库）、自建 CloudFlare-ImgBed 图床。
> **设计原则**：服务端架构与前端视觉彻底解耦，本文档不预设任何前台视觉风格、CSS 框架或组件库，为后续独立的前端设计保留 100% 自由度。

---

## 1. 已确认的架构边界与决策

| 决策项 | 定稿方案 | 说明 |
| :--- | :--- | :--- |
| **全栈框架** | **Next.js 16 (App Router) 单进程单体** | 单一 Node.js 进程承载 SSR 前台、管理后台、`/api/*` Route Handlers、RSS/Sitemap |
| **数据库** | **SQLite 3（WAL 模式）+ `better-sqlite3` + Drizzle ORM** | 单文件无外部 DB 进程；原生 Drizzle 迁移 + SHA-256 防篡改校验；内置 FTS5 中文全文搜索 |
| **首期 MVP 范围** | **博客 + 数字花园核心** | 文章/笔记/独立页、成熟度标记、双向链接、分类与标签、FTS5 全文搜索、草稿与版本历史、阅读量与点赞去重、站点配置、媒体库、审计日志、RSS/Sitemap |
| **评论体系** | **首期暂缓** | 首期不建 `comment` / `oauth_user` 表与访客 OAuth，鉴权简化为纯单博主管理员；预留模块与路由扩展位，二期可无缝接入自建评论或 Giscus |
| **图片存储** | **自建 CloudFlare-ImgBed 图床**（`https://cfbed.sanyue.de/api/`） | 服务端代理上传（Bearer Token 鉴权、AES-256-GCM 加密存库、DNS Pinning SSRF 防护、`sharp` 安全校验）+ 本地 `media` 元数据台账 + 可选远端同步删除 |
| **前端风格** | **另行独立设计** | 服务端只交付领域数据、安全渲染后的 HTML、TOC 与 Backlinks；前台路由组 `app/(site)/` 保持表现层自由 |

---

## 2. 技术栈选型

| 层级 | 选型 | 职责与考量 |
| :--- | :--- | :--- |
| **运行时与工具链** | Node.js 22 LTS + pnpm + TypeScript 5.x (`strict: true`) | 全仓库统一类型系统，覆盖页面、API、数据库、CLI 脚本与测试 |
| **Web 框架** | Next.js 16 (App Router) + React 19 | 公开读页面走 Server Components 直连领域服务（零内部 HTTP）；写操作走 Route Handlers |
| **数据库与 ORM** | `better-sqlite3` + `Drizzle ORM` + `drizzle-kit` | 同步驱动极低延迟，提供 `.backup()` 在线热备；Drizzle 贴近 SQL 且易于结合 FTS5 虚拟表 |
| **数据校验** | `Zod` | API 入参、环境变量 `server/env.ts`、站点设置、文章快照、图床配置的单一契约来源 |
| **Markdown 引擎** | `unified` + `remark-parse` + `remark-gfm` + `remark-rehype` + `rehype-sanitize` + 代码高亮（`shiki` 或 `rehype-highlight`） | 100% 服务端渲染与白名单清洗，单次遍历产出安全 HTML 与中文友好锚点 TOC |
| **安全与鉴权** | `jose` (HS256 JWT) + `node:crypto` (`scrypt` + `aes-256-gcm`) | `HttpOnly` Cookie 单管理员会话；`scrypt` 密码哈希；`aes-256-gcm` 加密图床 API Token |
| **图片校验与处理** | `sharp` | 文件头 Magic Bytes 校验、宽高/格式识别、可选剥离 EXIF 隐私信息与尺寸压缩 |
| **测试框架** | `Vitest` | 结合 SQLite `:memory:` 内存库直跑真实迁移与 Service 集成测试 |
| **部署运维** | Docker 单容器 + Caddy + systemd/cron 定时热备 | CI 构建镜像推送 GHCR，服务器仅 `docker compose pull && up -d` |

---

## 3. 总体架构与请求流

```mermaid
flowchart TB
    Client["浏览器 / RSS 阅读器 / 搜索引擎"] --> Proxy["Caddy / Nginx (HTTPS 反代)"]
    Proxy --> App["Folio 单进程 Node.js (Next.js App Router)"]

    subgraph App ["Folio Single-Process Monolith"]
        direction TB
        Site["app/(site)/*<br/>公开页面 (Server Components)"]
        Admin["app/(admin)/*<br/>管理后台 (Require Admin)"]
        Feeds["app/rss.xml, sitemap.ts, robots.ts"]
        API["app/api/*<br/>Route Handlers (handle() 统一包装)"]

        subgraph Infra ["server/ 基础设施"]
            HTTP["server/http<br/>errors / csrf / rate-limit / audit / cache"]
            Auth["server/auth<br/>Admin HttpOnly JWT + scrypt"]
            MD["server/markdown<br/>unified + sanitize + TOC + 双链解析"]
            Storage["server/storage<br/>Image Inspector + ImgBed Client"]
        end

        Modules["server/modules/*<br/>posts / taxonomy / search / reactions / media / imagebed / settings / audit"]
        DBLayer["server/db<br/>Drizzle ORM + better-sqlite3 + Migrations"]
    end

    Site -->|"直接调用 (零 HTTP 开销)"| Modules
    Feeds -->|"直接调用"| Modules
    Admin -->|"鉴权 + 读直连 / 写走 API"| Modules
    API --> HTTP
    HTTP --> Auth
    HTTP --> Modules
    Modules --> MD
    Modules --> Storage
    Modules --> DBLayer

    DBLayer --> SQLite[("data/folio.db<br/>SQLite WAL + FTS5")]
    Storage -->|"HTTPS + Bearer Token + DNS Pinning"| ImgBed[("自建 CloudFlare-ImgBed<br/>/upload & /api/manage/delete")]
```

### 核心分层约束

1. **只读页面直连 Service**：`app/(site)/*` 与 `rss.xml`/`sitemap.ts` 在服务端直接调用 `server/modules/*`，避免经由 localhost HTTP 往返，杜绝 N+1。
2. **写操作统一走 Route Handlers**：登录、阅读计数、点赞、媒体上传与后台 CRUD 统一由 `app/api/*` 入口承接，走 `handle()` 统一错误封装、CSRF、限流与审计。
3. **编译期服务端隔离**：`src/server/**` 统一首行声明 `import "server-only"`，防止密钥、数据库驱动或图床 Token 解密逻辑被误打进客户端包。
4. **领域服务可测试化**：`server/modules/<name>/service.ts` 导出工厂函数 `createXxxService(db)`，线上通过 `index.ts` 注入 `getDb()`，单测直接注入 `:memory:` 内存 Drizzle 实例。

---

## 4. 推荐目录结构

```text
folio/
├── docs/
│   └── architecture.md                # 架构设计定稿
├── src/
│   ├── app/
│   │   ├── (site)/                    # 前台公开路由组（视觉样式另行独立设计）
│   │   │   ├── page.tsx               # 首页
│   │   │   ├── posts/                 # 长文列表与详情 /posts/[slug]
│   │   │   ├── notes/                 # 数字花园笔记列表与详情 /notes/[slug]
│   │   │   ├── archive/               # 时间归档
│   │   │   ├── tags/[slug]/           # 标签聚合页
│   │   │   ├── categories/[slug]/     # 分类聚合页
│   │   │   ├── search/                # 全文搜索页
│   │   │   └── about/                 # 关于页（由 kind='page' 驱动）
│   │   ├── (admin)/                   # 管理后台路由组（独立布局）
│   │   │   └── admin/
│   │   │       ├── login/
│   │   │       └── (protected)/       # 仪表盘 / 内容管理 / 编辑器 / 分类标签 / 媒体库 / 图床与站点设置 / 审计日志
│   │   ├── api/
│   │   │   ├── health/route.ts        # 健康检查（DB 探活 + 最新迁移版本）
│   │   │   ├── auth/                  # POST login / logout, GET me, POST change-password
│   │   │   ├── posts/                 # 公开列表 / 详情 / POST [slug]/view / POST|DELETE [slug]/like
│   │   │   ├── search/route.ts        # 全文搜索接口
│   │   │   └── admin/                 # 后台管理 API（posts / drafts / revisions / taxonomy / media / imagebed / settings / audit）
│   │   ├── rss.xml/route.ts           # RSS 2.0 Feed
│   │   ├── sitemap.ts                 # 动态 Sitemap
│   │   └── robots.ts
│   ├── server/
│   │   ├── env.ts                     # Zod 强类型环境变量校验
│   │   ├── db/
│   │   │   ├── open.ts                # SQLite 连接与统一 PRAGMA 配置
│   │   │   ├── client.ts              # 延迟初始化单例（不阻断 next build）
│   │   │   ├── migrate.ts             # 带 SHA-256 防篡改校验的迁移执行器
│   │   │   ├── schema/                # Drizzle 表定义（按实体拆分）
│   │   │   └── migrations/            # 不可变编号 SQL 迁移文件
│   │   ├── auth/                      # Admin Session Cookie / JWT / scrypt / requireAdmin
│   │   ├── http/                      # handle() / AppError / assertSameOrigin / rate-limit / audit / ttl-cache / revalidate
│   │   ├── markdown/                  # unified 渲染 / rehype-sanitize / 中文锚点与 TOC / 字数统计 / 双链解析
│   │   ├── storage/                   # sharp 图片校验与清洗 + StorageAdapter 抽象
│   │   └── modules/                   # 领域模块（contracts.ts + service.ts + index.ts + service.test.ts）
│   │       ├── posts/                 # 文章/笔记/页面 + 草稿 + 修订历史 + 双链维护
│   │       ├── taxonomy/              # 分类与标签
│   │       ├── search/                # FTS5 trigram + 短词 LIKE 兜底
│   │       ├── reactions/             # 阅读量按日去重 + 点赞防刷
│   │       ├── imagebed/              # CloudFlare-ImgBed 配置加密 + HTTP 客户端 + SSRF 防护
│   │       ├── media/                 # 媒体上传编排 + 元数据台账 + 删除联动
│   │       ├── settings/              # 站点配置 KV（单一事实来源）
│   │       └── audit/                 # 后台写操作审计日志
│   └── lib/                           # 前后端共享纯工具与 DTO 类型（无 server-only 依赖）
├── scripts/                           # CLI 运维脚本（tsx 执行）
│   ├── db-migrate.ts
│   ├── db-seed-admin.ts
│   ├── db-backup.ts
│   ├── db-restore.ts
│   └── db-reconcile.ts                # 冗余计数对账修复
├── data/                              # 运行时数据目录（gitignore，生产卷挂载）
│   └── folio.db
├── drizzle.config.ts
├── Dockerfile
├── compose.yaml
├── compose.caddy.yaml
├── Caddyfile
├── deploy.sh
└── deploy/
    └── auto-update.sh
```

---

## 5. SQLite 数据库架构（MVP 精简版）

### 5.1 连接策略与 PRAGMA 配置

每次打开连接统一在 `server/db/open.ts` 中应用以下配置：

```sql
PRAGMA busy_timeout = 5000;        -- 写锁冲突等待 5s，避免瞬时 SQLITE_BUSY
PRAGMA foreign_keys = ON;          -- 强制外键级联与引用完整性
PRAGMA journal_mode = WAL;         -- 写前日志，读写并发不互相阻塞（读写连接）
PRAGMA synchronous = NORMAL;       -- WAL 下安全且降低 fsync 开销
PRAGMA cache_size = -20000;        -- 20MB 页缓存
PRAGMA mmap_size = 268435456;      -- 256MB 内存映射加速读
PRAGMA temp_store = MEMORY;        -- 临时排序在内存中执行
```

- 建库首个迁移前执行 `PRAGMA auto_vacuum = INCREMENTAL;`。
- 连接实例在 `server/db/client.ts` 中延迟创建，确保 `next build` 在无持久化卷的 CI 环境中正常执行。
- 命名规范：**数据库表名与列名 `snake_case`，Drizzle TypeScript 属性与 API JSON 全链路 `camelCase`**。
- 类型规范：时间戳一律 `INTEGER` UTC epoch 毫秒；布尔值一律 `INTEGER` 0/1。

### 5.2 核心实体关系图（14 张业务表 + 1 张 FTS5 虚拟表）

```mermaid
erDiagram
    user {
        int id PK
        text username UK
        text password_hash
        text display_name
        text avatar
        int is_admin
        int created_at
        int updated_at
    }

    category {
        int id PK
        text name UK
        text slug UK
        text description
        int sort_order
        int post_count
    }

    tag {
        int id PK
        text name UK
        text slug UK
        int post_count
    }

    post {
        int id PK
        text kind "post | note | page"
        text maturity "seedling | budding | evergreen"
        text title
        text slug UK
        text summary
        text content
        text cover
        int category_id FK
        text status "draft | scheduled | published | archived"
        int is_pinned
        int views
        int likes
        int word_count
        int reading_time
        int published_at
        int scheduled_at
        int created_at
        int updated_at
    }

    post_tag {
        int post_id PK,FK
        int tag_id PK,FK
    }

    post_draft {
        int post_id PK,FK
        text snapshot_json
        int updated_at
    }

    post_revision {
        int id PK
        int post_id FK
        text snapshot_json
        int created_at
    }

    post_link {
        int source_post_id PK,FK
        int target_post_id PK,FK
    }

    like_record {
        int id PK
        text target_type "post"
        int target_id
        text visitor_key
        int created_at
    }

    post_view {
        int id PK
        int post_id FK
        text visitor_key
        text day "YYYY-MM-DD"
    }

    media {
        int id PK
        text storage "imagebed"
        text remote_path UK
        text url
        text upload_channel
        text upload_folder
        text mime
        int width
        int height
        int size_bytes
        int created_at
    }

    imagebed_setting {
        int id PK "single row = 1"
        int enabled
        text base_url
        text auth_mode "token | authCode"
        text api_secret_enc "AES-256-GCM"
        text upload_channel "telegram | cfr2 | s3 | discord | default"
        text channel_name
        text upload_folder
        int updated_at
    }

    site_setting {
        text key PK
        text value_json
        int updated_at
    }

    audit_log {
        int id PK
        int actor_id FK
        text action
        text resource_type
        text resource_id
        text metadata_json
        int created_at
    }

    category ||--o{ post : "categorizes"
    post ||--o{ post_tag : "has"
    tag ||--o{ post_tag : "tagged_in"
    post ||--o| post_draft : "autosaves"
    post ||--o{ post_revision : "snapshots"
    post ||--o{ post_link : "links_to"
    post ||--o{ post_view : "dedup_views"
    user ||--o{ audit_log : "performs"
```

### 5.3 核心机制设计说明

1. **数字花园模型（`post` + `post_link`）**：
   - 统一用 `post` 表通过 `kind` 区分 `post`（长文）、`note`（花园笔记）、`page`（关于页等独立页）；`maturity` 记录笔记演化阶段（`seedling` 萌芽 / `budding` 成长 / `evergreen` 常青）。
   - 保存或发布内容时，由 Markdown 解析器提取文内双链（`[[slug]]`）和站内链接（`/posts/slug`、`/notes/slug`），在事务内刷新 `post_link` 表，前台详情页可直接查询「反向链接（Backlinks）」与「出链」。
2. **中英文全文搜索（`post_search` FTS5）**：
   - 使用 FTS5 External Content 模式（`content='post', content_rowid='id', tokenize='trigram'`），通过 3 个触发器与 `post` 表自动保持同步，不重复存储正文。
   - 查询串长度 `>= 3` 走 FTS5 `MATCH` + `bm25()` 排序 + `snippet()` 摘录；长度 `1–2` 自动降级为参数化 `LIKE`，解决中文短词检索问题。
   - 仅检索 `status = 'published'` 且 `kind IN ('post', 'note')` 的内容。
3. **自动草稿与修订版本（`post_draft` + `post_revision`）**：
   - 写作过程静默自动保存到 `post_draft`，不干扰线上已发布内容；显式保存/发布时生成 `post_revision` 不可变快照，支持后台一键对比与恢复。
4. **阅读量与点赞去重（`post_view` + `like_record`）**：
   - 详情页 SSR 不自增阅读量，避免 Next.js `<Link prefetch>` 误刷；客户端展示后延迟触发 `POST /api/posts/[slug]/view`。
   - `visitor_key = HMAC-SHA256(VISITOR_SALT, ip + userAgent + acceptLanguage)`，数据库不存储明文 IP；借助唯一索引幂等更新 `post.views` / `post.likes`。

---

## 6. 自建图床集成架构（CloudFlare-ImgBed）

围绕 CloudFlare-ImgBed 官方 API（`https://cfbed.sanyue.de/api/`），设计独立、安全、可运维的 `imagebed` + `media` 协同链路。

### 6.1 协议对接规范

| 能力 | CloudFlare-ImgBed 端点与协议 | Folio 侧实现要点 |
| :--- | :--- | :--- |
| **上传图片** | `POST {baseUrl}/upload`<br/>`Content-Type: multipart/form-data`<br/>表单字段：`file`（及可选 `uploadFolder`）<br/>Query：`returnFormat=full&responseFormat=object` + 可选 `uploadChannel`、`channelName`、`uploadFolder` | 默认使用 Header `Authorization: Bearer <API_TOKEN>`；如选择 `authCode` 模式则传 `?authCode=<code>`。解析返回 JSON 中的 `src` / `publicUrl` 并统一规范化为完整 URL 与 `remotePath`（去除 `/file/` 前缀供后续删除用） |
| **删除图片** | `DELETE {baseUrl}/api/manage/delete/{remotePath}`（需要具备 `delete` 权限的 API Token） | 在 Folio 后台媒体库删除记录时，提供「同时删除图床远端文件」选项；调用成功后删除本地 `media` 记录（若远端返回 404 视为已不存在并允许清理本地台账） |
| **连通性检查** | `GET {baseUrl}/api/manage/list?count=1`（或最小探活请求） | 后台保存图床设置时提供「测试连接」按钮，提前验证域名解析、TLS、Token 权限 |

### 6.2 完整上传流水线（服务端代理模式）

**绝不将图床 Token 暴露给浏览器端直传**，所有上传均通过 Folio 管理员鉴权后的 `POST /api/admin/media/upload` 中转：

```mermaid
sequenceDiagram
    participant Admin as 管理后台 (浏览器)
    participant API as POST /api/admin/media/upload
    participant Img as sharp 校验层
    participant Bed as Imagebed Client (SSRF Guard)
    participant CF as 自建 CloudFlare-ImgBed
    participant DB as SQLite (media 表)

    Admin->>API: multipart/form-data (带 folio_admin HttpOnly Cookie)
    API->>API: requireAdmin() + assertSameOrigin() + rateLimit()
    API->>Img: 限制大小(<=10MB) + Magic Bytes 校验(禁 SVG) + 读取宽高 + 可选剥离 EXIF
    Img-->>API: { buffer, mime, ext, width, height, sizeBytes }
    API->>Bed: 读取解密后的图床配置
    Bed->>Bed: DNS 解析 + 阻断内网/保留 IP + Pin 公网 IP
    Bed->>CF: POST /upload (Bearer Token + multipart file)
    CF-->>Bed: 200 JSON { src / publicUrl }
    Bed-->>API: { url, remotePath }
    API->>DB: INSERT INTO media (...)
    DB-->>API: MediaItem
    API-->>Admin: 201 { id, url, width, height, ... }
```

### 6.3 关键安全与可靠性保障

1. **凭据加密落库**：`imagebed_setting.api_secret_enc` 使用由 `AUTH_SECRET` 派生的密钥经 **AES-256-GCM** 加密存储（格式 `enc:v1:<iv>.<tag>.<ciphertext>`）。读取设置接口永远只返回 `secretConfigured: boolean`，绝不回显明文；支持通过 `env` 提供初始默认值或完全在后台配置。
2. **SSRF 与 DNS Rebinding 防护**：
   - 生产环境强制图床 `baseUrl` 必须为 `https://`，禁止包含用户名/密码/查询串/路径后缀 `/upload`。
   - 每次出站请求前解析 DNS，拦截所有私有网段（`10/8`, `172.16/12`, `192.168/16`, `127/8`, `169.254/16`, `100.64/10` 等）及非公网 IPv6，并将校验通过的公网 IP 直接绑定到 `https.request`（同时设置 `servername` SNI 与 `Host` 头），彻底防 DNS Rebinding。
   - 出站请求强制超时（15s）与响应体上限（64KB），防止慢速连接或超大响应拖垮 Node 进程。
3. **文件安全校验**：
   - 忽略浏览器上报的 `Content-Type`，由 `sharp` 检测真实文件头，仅放行 `png`、`jpeg`、`webp`、`gif`、`avif`，**严禁 SVG**。
   - 上传前默认通过 `sharp` 清除图片 EXIF（消除拍摄 GPS 位置与设备信息泄露风险），同时保留原始宽高写入 `media` 表（方便前台渲染 `<img width height>` 消除 CLS 布局抖动）。
4. **本地开发与测试友好**：
   - 保留 `StorageAdapter` 接口，Vitest 单元测试可注入 `MockImagebedClient` 零网络运行；日常本地开发直接配置你的自建图床即可真实联调。

---

## 7. 安全与工程基线

| 维度 | 实施方案 |
| :--- | :--- |
| **管理员认证** | 单博主 `user` 表 + `node:crypto` `scrypt` 哈希；无默认弱密码，通过 `pnpm db:seed-admin` 初始化（强制 >= 12 字符）；`folio_admin` Cookie 设置 `HttpOnly; SameSite=Lax; Path=/`（生产 `Secure`）；每次 `requireAdmin()` 除验签 JWT 外再查库核验账号仍为管理员 |
| **CSRF 防护** | 所有 Cookie 鉴权的写接口强制 `assertSameOrigin(request)`，校验 `Origin` 与 `Sec-Fetch-Site`；同源单体不开启跨域 CORS |
| **Markdown 安全** | 严格在服务端执行 `remark → rehype → rehype-sanitize → 锚点/TOC → 代码高亮`，白名单过滤后再注入高亮样式，严禁客户端直接解析原始 Markdown |
| **统一 API 包装** | `handle()` 统一生成 `x-request-id`、输出结构化 JSON 日志、映射 `ZodError (422)` / `AppError` / `SQLITE_BUSY (503)` / `429 + Retry-After`，并基于 `AsyncLocalStorage` 自动落盘后台操作 `audit_log` |
| **速率限制** | 进程内滑动窗口限流器保护登录、点赞、阅读计数、搜索与上传接口 |
| **只读维护模式** | 环境变量 `SITE_READ_ONLY=1` 一键切只读，保障维护或数据恢复期间零写入冲突 |
| **备份与恢复** | 严禁 `cp` 热拷 WAL 中的 `.db` 文件；`pnpm db:backup` 调用 `better-sqlite3` 的 `db.backup()` 在线热备 + SHA-256 元数据 + 滚动清理；`pnpm db:restore` 校验哈希、`integrity_check` 和 `foreign_key_check` 后安全替换并保留 `.pre-restore-*` |
| **二期扩展预留** | 评论（`comments` + 可选 `oauth_user`）与个人站模块（`moments` / `projects` / `friends` / `bookmarks`）均按独立 `server/modules/<name>` 目录 + 增量 SQL 迁移文件接入，零破坏现有表结构 |

---

## 8. 部署拓扑与运维

```text
GitHub Actions (pnpm typecheck → pnpm test → pnpm db:migrate(dry) → pnpm build → Docker build & push GHCR)
        │
        ▼
Production VPS (Docker Compose 单容器)
  ├── Caddy (独立或同机反代，自动 TLS，反代至 folio:3000)
  └── folio 容器 (Node 22 + Next.js)
        ├── entrypoint 自动执行 pnpm db:migrate
        ├── 挂载 ./data    → /app/data    (folio.db)
        ├── 挂载 ./backups → /app/backups (在线热备快照)
        └── /api/health 供健康探针与发布失败自动回滚
```

> [!NOTE]
> 由于图片完全托管在自建 CloudFlare-ImgBed，生产服务器宿主机数据卷仅需持久化单个 `folio.db`（及其 `-wal`/`-shm`），磁盘占用极小，迁移服务器只需备份恢复单个 SQLite 文件即可。

---

## 9. 实施路线

| 阶段 | 核心目标 | 交付清单 |
| :--- | :--- | :--- |
| **P0：工程底座** | 初始化仓库、SQLite/Drizzle、测试与 CLI 工具链 | Next.js 16 + TS + Vitest 配置、`server/env.ts`、`server/db/*`（Schema + 首批迁移 + FTS5 触发器）、`db:migrate / seed-admin / backup / restore / reconcile`、`/api/health` |
| **P1：服务端核心域** | 博客、数字花园、图床、安全基础设施全套能力 | `server/http/*`、`server/auth/*`、`server/markdown/*`、`server/storage/*`、`posts / taxonomy / search / reactions / imagebed / media / settings / audit` 模块 + Route Handlers + 全套 Vitest 内存库集成测试 |
| **P2：管理后台** | 高效写作与站点管理闭环 | 管理员登录、仪表盘、Markdown 写作台（自动草稿、版本历史回滚、图片粘贴/拖拽直传图床、实时预览）、分类标签、媒体库、图床配置与连通性测试、站点设置、审计日志 |
| **P3：独立前台设计与上线** | 全新前端美学设计 + 生产部署 | 按你规划的视觉方向打造 `app/(site)/*` 全部公开页面、RSS/Sitemap/OG 卡片、Docker + Caddy 部署与定时热备 |
| **P4：二期按需扩展** | 互动与扩展模块 | 评论体系（自建或 Giscus）、说说/项目/友链/书签等可选模块 |
