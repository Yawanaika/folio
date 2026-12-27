<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

---

# Folio 开发约定

Folio 是个人站点 + 数字花园：Next.js 16 App Router 单进程单体，SQLite（WAL + FTS5）持久化，自建 CloudFlare-ImgBed 图床。
先读 [`README.md`](./README.md) 了解功能，[`docs/architecture.md`](./docs/architecture.md) 了解分层与数据库模型。

## 1. 动手前先自检

```bash
pnpm typecheck   # tsc --noEmit（strict + noUncheckedIndexedAccess）
pnpm lint        # ESLint flat config
pnpm test        # Vitest，内存 SQLite 跑真实迁移
pnpm build       # 生产构建（CI 也会跑）
```

四条必须全绿才算完成。测试环境变量已由 `vitest.config.mts` 注入（`AUTH_SECRET` / `VISITOR_SALT` / `NODE_ENV=test`），`server-only` 由 `tests/server-only-stub.ts` 替身。

新增领域逻辑时，先跑 `ls src/server/modules` 看有没有可复用的模块（当前共 28 个领域模块），别新开一套。

## 2. 分层与目录

```text
src/app/(site)     公开前台，Server Components 直接调用领域服务（零内部 HTTP）
src/app/(admin)    管理后台，独立 layout 与 admin.css；交互组件用 "use client"
src/app/api        写操作与公开 REST，全部经 handle() 包装
src/app/m          同域媒体代理路由（/m/[...path]，含模糊保护与 CSP 沙箱）
src/app/go         短链跳转兜底路由（正常由 src/proxy.ts O(1) 缓存拦截重定向）
src/proxy.ts       Next.js 16 Node.js Proxy，拦截 301/302 重定向与 /go/* 短链
src/server/**      仅服务端，应用模块首行 import "server-only"（storage 中供 CLI 复用的纯工具除外）
src/server/cache   进程级 DbRuntimeCache（基于 PRAGMA data_version 自动感知跨进程写入）
src/server/modules 领域模块：contracts.ts + service.ts + index.ts (+ service.test.ts)
src/lib            前后端共享的纯工具 / DTO（不得依赖 server-only，尽量避免引入 Zod）
src/components     跨端纯展示组件（SVG 图标、签名引擎）
```

- **读走 Service，写走 Route Handler**。页面里不要 fetch 自己的 `/api/*`。
- **模块工厂模式**：`service.ts` 导出 `createXxxService(db)`；`index.ts` 里 `getXxxService()` 注入 `getDb()`；单测直接注入 `:memory:` 实例。
- **契约集中在 `contracts.ts`**：Zod schema + 推导类型 + DTO，路由和页面都从这里取类型；给客户端轻组件复用的纯函数放 `src/lib/`（如 `src/lib/nav-tabs.ts`、`src/lib/media-blur.ts`）。
- `better-sqlite3` 与 `sharp` 是 `serverExternalPackages`，绝不能出现在客户端组件或 `src/lib` 的 import 链里。

## 3. 数据库铁律

- **已应用的迁移文件不可修改**：`runMigrations` 会校验 `__migrations.sha256`，改一个字节就整体中止。要改结构就新增 `src/server/db/migrations/0016_xxx.sql`（当前已至 `0015`，编号递增、文件名描述性）。
- 命名：**表名/列名 `snake_case`，TS 属性与 API JSON `camelCase`**。
- 类型：时间戳一律 `INTEGER` UTC epoch 毫秒；布尔一律 `INTEGER` 0/1；JSON 存 `text` 并过 Zod 解析。
- 改 schema 时三件套同步：`src/server/db/schema/*.ts` → 新迁移 SQL → 需要时补 `pnpm db:reconcile` 的对账/清理逻辑（冗余计数、FTS5 索引、`post_link` 重建、`not_found_log` / 过期未确认订阅 / 友链聚合裁剪）。
- `post_search` 与 `bookmark_search` 是 FTS5 外部内容表（`tokenize='trigram'`），由触发器（带 `AFTER UPDATE OF ... WHEN ...` 避免写放大）同步；不要手写 insert 进它。
- 多步写事务统一使用 `db.transaction(..., { behavior: "immediate" })`，避免 WAL 模式下读升级写触发 `SQLITE_BUSY_SNAPSHOT`。
- **严禁 `cp` 正在使用的 `.db`**（会丢 WAL）。备份只用 `pnpm db:backup`（或 `pnpm db:backup:r2` 异地加密热备），恢复用 `pnpm db:restore` / `pnpm db:restore:r2`（默认强制校验 `.sha256`）。

## 4. HTTP 与安全约定

每个 Route Handler 必须是这个形状：

```ts
export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);                          // Cookie 鉴权写接口必加
      assertWritable();                                   // 只读维护模式拦截
      enforceRateLimit(request, rateLimits.like);         // 按接口选规则
      const input = bodySchema.parse(await request.json()); // Zod，失败自动 422
      return getXxxService().doSomething(input);
    },
    { request },
  );
}
```

- 后台鉴权分两级：常规管理接口用 `await requireAdmin()`（允许 Cookie 会话或 Bot Bearer Token）；高敏安全/配置与批量数据接口（改密、TOTP 2FA、Passkey 注册/管理、系统设置、OAuth/Bot/图床/邮件通道/R2 备份配置与测试、Newsletter 订阅者列表与邮件群发、文章/书签导入导出、审计日志、网易云 Cookie 等）必须用 `await requireAdminSession()`（仅 Cookie 会话，拒绝 Bot Token）。
- 管理员会话 JWT 携带 `ver`（对应 `user.token_version`），修改密码或登出时会递增吊销旧会话；密码登录与第三方管理员登录均强制接入 TOTP 两步验证与失败锁定校验，另支持 WebAuthn Passkey 无密码登录。WebAuthn 的 `allowedOrigins` 与 `rpId` 必须经 `collectAllowedOrigins(request)`（`src/server/http/origin.ts`）从服务端可信配置与请求 `host` 派生，严禁直接信任未校验的 `Origin` 请求头。
- 只读维护模式（`SITE_READ_ONLY=1`）：写接口须经 `assertWritable()` 拦截；公开 GET 写入口（评论退订、Newsletter 确认/退订）须拦截只读模式返回 `503`、接入限流并设置 `Cache-Control: no-store`；管理员登录（密码/Passkey）、登出与重定向 `recordHit()` 须跳过数据库写入以保证只读窗口下后台可访问、短链可正常跳转。
- 暗号锁内容（`visibility = 'password'`）的访问授权存于 `HttpOnly` 签名 Cookie（`folio_unlock`）；所有公开出口（RSS `/rss.xml` 含 `?kind=memo`、JSON Feed `/feed.json`、Sitemap、搜索、知识图谱、公开动态标签统计与原始 Markdown 接口）均必须过滤或脱敏，严禁明文泄露。
- URL 与重定向校验：重定向目标与外链字段须拒绝 `//`、`/\`（反斜杠开放重定向）、控制字符 `[\r\n\0]` 及非 `http(s)://` 协议；外部探测与导出类管理接口（如 ISBN 查询、友链测活、数据导出）统一接入 `rateLimits.adminTest` 限流。
- 错误统一抛 `errors.xxx()`（`badRequest / unauthorized / forbidden / notFound / conflict / payloadTooLarge / validation / rateLimited / internal / upstream / readOnly`），不要手搓 `Response.json({error})`；`handle()` 自动映射 `SQLITE_BUSY*` / `SQLITE_LOCKED*` 为 `503`。
- 客户端 IP 仅按 `TRUSTED_PROXY_HEADER`（默认 `x-real-ip`，Cloudflare 代理/Tunnel 设为 `cf-connecting-ip`）提取，禁止在业务层直接信任任意 `X-Forwarded-For` / `CF-Connecting-IP`。
- `site_setting` 中 `private.*` 键仅限服务端内部读写，严禁暴露给通用 `settings` 列表/批量更新接口。
- 审计日志由 `runWithAuditContext` / `handle()` 自动落库，写操作不要自己插 `audit_log`。
- 图床 Token 只能在服务端解密使用；浏览器永远拿不到明文，上传一律走 `POST /api/admin/media/upload`（图片 `sharp` 限制像素上限，视频限 50MB）。
- 公开侧输出的站内媒体 URL 需经 `createSiteMediaRewriter()`（原始 Markdown 接口另过 `redactBlurredUrlsInText()`），避免模糊保护资源的原图直链泄露。
- 新的出站请求（第三方 API、友链 RSS 抓取、原生 SMTP 发信）要复用 `src/server/storage/public-ip.ts` / `src/server/http` 的超时、大小上限、禁重定向与 DNS Pinning SSRF 校验，不要裸 `fetch` 无超时。
- 发信通道支持零依赖原生 SMTP（STARTTLS / SSL）与 Resend / Webhook 降级，用于评论回复通知与 Newsletter 双重确认/文章推送。

## 5. 前端约定

- **两套样式彻底隔离**：`src/app/(site)/site.css` 与 `src/app/(admin)/admin.css` 各自被对应 layout import，不要跨组引用。
- 主题用 CSS 变量 + `document.documentElement.dataset.theme = "light" | "dark"`（键 `folio-theme`）；根布局有防闪烁内联脚本，别改成只在客户端 useEffect 里设置。
- 没有 UI 组件库，样式手写；沿用现有 kebab-case 类名与 `site-*` / `admin-*` 前缀。
- **导航不要硬编码**：默认值在 `src/server/modules/settings/contracts.ts`（`DEFAULT_NAV_TABS`），前端分组切分在 `src/lib/nav-tabs.ts`（`splitSiteNavTabs`）；默认 Tab 变更要同时改默认值、后台说明与测试。
- **水合与跨页状态卫生**：日期与数字格式化统一固定 `Asia/Shanghai` + `zh-CN`（避免 `toLocaleString()` 无参数导致 SSR/CSR 水合不一致）；动态路由下复用有状态的客户端组件（编辑器、相册、阅读互动区等）必须传 `key={id}`。
- 后台页面形态：`page.tsx` 服务端取数 + `*Client.tsx` 客户端交互，请求统一走 `src/lib/admin-api.ts`。
- 面向用户的中文文案写清楚，不要暴露内部错误码。

## 6. 测试

- Service / 路由的测试文件与被测文件同目录：`src/server/modules/xxx/service.test.ts` 或 `route.test.ts`；Vitest include 覆盖 `src/**`、`tests/**`、`scripts/**`。
- 优先用 `:memory:` + `runMigrations` 建库，跑真 SQL 而不是 mock Drizzle。
- 改动 HTTP 包装、迁移器、鉴权/2FA/Passkey、OAuth、只读模式、重定向校验、暗号锁/RSS/Sitemap、搜索、媒体代理/模糊保护、发信通道、图床或运维脚本时，必须补/改对应测试。

## 7. 提交、CI 与部署

- 提交信息沿用现有风格：`type(scope): 中文描述`，如 `feat(admin): 管理后台品牌标识替换为艺术签名 SVG`；类型用 `feat / fix / refactor / style / chore / docs`。
- PR 与 `main` 推送都会跑 `verify.yml`（typecheck → lint → test → build）；`main` 推送额外由 `release.yml` 构建 amd64/arm64 镜像推 GHCR。**CI 不碰服务器**，部署是服务器上 `docker compose pull && up -d`（或由 `deploy/auto-update.sh` 定时更新，更新前自动热备、健康检查失败自动回滚）。
- 不要提交：`.env`、`.env*.local`、`data/`、`backups/`、`.next/`、`*.tsbuildinfo`、`.idea/`、`.codegraph/`，以及含真实基础设施/个人隐私信息的草稿文档。
- 架构或部署方式有变化时，同步更新 `docs/architecture.md` / `docs/deployment.md` 与 README 对应小节。

## 8. 已知坑

- `next build` 会无持久化卷执行：DB 客户端必须保持 `getDb()` 的延迟初始化，不要在模块顶层 `openDatabase()`；`src/app/robots.ts` 须保持 `export const dynamic = "force-dynamic"`，避免构建期把 `SITE_URL` 固化为 `localhost`。
- 迁移目录与运维依赖是运行时路径：Dockerfile 专门 `COPY src/server/db`、`src/server/storage`、`src/server/auth/password.ts` 与 `scripts`；新增供容器内 CLI 脚本（如 `maintenance.sh`、`friends:sync-feeds`）复用的纯工具应放在 `src/server/storage/`（不引入 `server-only` 与 `@/` 别名），并确认镜像里有。
- 运维脚本不加载 `.env.local`；非默认库路径必须显式 `DATABASE_PATH=...`。
- 前台详情页 SSR **不**自增阅读量（会被 prefetch 刷），计数由客户端延迟打点；别在 Server Component 里加写入。
- 不要在 `package.json` 添加 `packageManager` 字段，避免离线/沙箱环境中 Corepack 触发外网拉取导致构建失败。
