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

三条必须全绿才算完成。测试环境变量已由 `vitest.config.mts` 注入（`AUTH_SECRET` / `VISITOR_SALT` / `NODE_ENV=test`），`server-only` 由 `tests/server-only-stub.ts` 替身。

新增领域逻辑时，先跑 `ls src/server/modules` 看有没有可复用的模块，别新开一套。

## 2. 分层与目录

```text
src/app/(site)     公开前台，Server Components 直接调用领域服务（零内部 HTTP）
src/app/(admin)    管理后台，独立 layout 与 admin.css；交互组件用 "use client"
src/app/api        写操作与公开 REST，全部经 handle() 包装
src/server/**      仅服务端，每个文件首行 import "server-only"
src/server/modules 领域模块：contracts.ts + service.ts + index.ts (+ service.test.ts)
src/lib            前后端共享的纯工具 / DTO（不得依赖 server-only）
src/components     跨端纯展示组件（SVG 图标、签名引擎）
```

- **读走 Service，写走 Route Handler**。页面里不要 fetch 自己的 `/api/*`。
- **模块工厂模式**：`service.ts` 导出 `createXxxService(db)`；`index.ts` 里 `getXxxService()` 注入 `getDb()`；单测直接注入 `:memory:` 实例。
- **契约集中在 `contracts.ts`**：Zod schema + 推导类型 + DTO，路由和页面都从这里取类型。
- `better-sqlite3` 与 `sharp` 是 `serverExternalPackages`，绝不能出现在客户端组件或 `src/lib` 的 import 链里。

## 3. 数据库铁律

- **已应用的迁移文件不可修改**：`runMigrations` 会校验 `__migrations.sha256`，改一个字节就整体中止。要改结构就新增 `src/server/db/migrations/0005_xxx.sql`（编号递增、文件名描述性）。
- 命名：**表名/列名 `snake_case`，TS 属性与 API JSON `camelCase`**。
- 类型：时间戳一律 `INTEGER` UTC epoch 毫秒；布尔一律 `INTEGER` 0/1；JSON 存 `text` 并过 Zod 解析。
- 改 schema 时三件套同步：`src/server/db/schema/*.ts` → 新迁移 SQL → 需要时补 `pnpm db:reconcile` 的对账逻辑（冗余计数、FTS5 索引）。
- `post_search` 是 FTS5 外部内容表（`tokenize='trigram'`），由触发器与 `post` 同步；不要手写 insert 进它。
- **严禁 `cp` 正在使用的 `.db`**（会丢 WAL）。备份只用 `pnpm db:backup`。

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

- 后台接口再加 `await requireAdmin()`；错误抛 `errors.xxx()`（`badRequest / unauthorized / forbidden / notFound / conflict / payloadTooLarge / validation / rateLimited / internal / upstream / readOnly`），不要手搓 `Response.json({error})`。
- 审计日志由 `runWithAuditContext` / `handle()` 自动落库，写操作不要自己插 `audit_log`。
- 图床 Token 只能在服务端解密使用；浏览器永远拿不到明文，上传一律走 `POST /api/admin/media/upload`。
- 新的出站请求（第三方 API）要复用 `src/server/http` 的超时/大小限制思路，不要裸 `fetch` 无超时。

## 5. 前端约定

- **两套样式彻底隔离**：`src/app/(site)/site.css` 与 `src/app/(admin)/admin.css` 各自被对应 layout import，不要跨组引用。
- 主题用 CSS 变量 + `document.documentElement.dataset.theme = "light" | "dark"`（键 `folio-theme`）；根布局有防闪烁内联脚本，别改成只在客户端 useEffect 里设置。
- 没有 UI 组件库，样式手写；沿用现有 kebab-case 类名与 `site-*` / `admin-*` 前缀。
- **导航不要硬编码**：标签来自 `settings.navTabs`（见 `src/server/modules/settings/contracts.ts` 的 `DEFAULT_NAV_TABS` 与 `splitSiteNavTabs`），默认 Tab 变更要同时改默认值、后台说明与测试。
- 后台页面形态：`page.tsx` 服务端取数 + `*Client.tsx` 客户端交互，请求统一走 `src/lib/admin-api.ts`。
- 面向用户的中文文案写清楚，不要暴露内部错误码。

## 6. 测试

- Service / 路由的测试文件与被测文件同目录：`src/server/modules/xxx/service.test.ts`；Vitest include 覆盖 `src/**`、`tests/**`、`scripts/**`。
- 优先用 `:memory:` + `runMigrations` 建库，跑真 SQL 而不是 mock Drizzle。
- 改动 HTTP 包装、迁移器、鉴权、搜索、图床时，必须补/改对应测试。

## 7. 提交、CI 与部署

- 提交信息沿用现有风格：`type(scope): 中文描述`，如 `feat(admin): 管理后台品牌标识替换为艺术签名 SVG`；类型用 `feat / fix / refactor / style / chore / docs`。
- PR 与 `main` 推送都会跑 `verify.yml`（typecheck → lint → test → build）；`main` 推送额外由 `release.yml` 构建 amd64/arm64 镜像推 GHCR。**CI 不碰服务器**，部署是服务器上 `docker compose pull && up -d`。
- 不要提交：`.env`、`.env*.local`、`data/`、`backups/`、`.next/`、`*.tsbuildinfo`、`.idea/`、`.codegraph/`。
- 架构或部署方式有变化时，同步更新 `docs/architecture.md` / `docs/deployment.md` 与 README 对应小节。

## 8. 已知坑

- `next build` 会无持久化卷执行：DB 客户端必须保持 `getDb()` 的延迟初始化，不要在模块顶层 `openDatabase()`。
- 迁移目录是运行时路径：Dockerfile 专门 `COPY src/server/db` 与 `scripts`，新增运行时依赖这些目录的文件要确认镜像里有。
- 运维脚本不加载 `.env.local`；非默认库路径必须显式 `DATABASE_PATH=...`。
- 前台详情页 SSR **不**自增阅读量（会被 prefetch 刷），计数由客户端延迟打点；别在 Server Component 里加写入。
