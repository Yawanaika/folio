# Folio

极简、快速的个人博客与数字花园（Personal Blog & Digital Garden）。
采用 **全栈 TypeScript + Next.js App Router 单进程单体 + SQLite 3 (WAL / FTS5) + 自建 CloudFlare-ImgBed 图床** 架构，前台采用「杂志排版 / 纸感书房」视觉设计，与管理后台样式完全隔离。

架构设计文档见 [`docs/architecture.md`](./docs/architecture.md)。

## 核心特性

- **单进程零外部依赖**：一个 Node 进程承载公开前台、管理后台、REST API、RSS 与 Sitemap，单文件 SQLite（WAL）持久化。
- **博客 + 数字花园**：统一管理长文（`post`）、演化笔记（`note`，支持萌芽/成长/常青状态）与独立页（`page`），原生支持 `[[slug]]` 双向链接与反向链接（Backlinks）。
- **中文友好全文搜索**：SQLite FTS5 `trigram` 倒排索引 + `bm25()` 排序 + 安全 `<mark>` 高亮摘录，短于 3 字符自动降级 `LIKE`。
- **完整写作台**：服务端 `unified + rehype-sanitize` 安全渲染与中文锚点 TOC、自动暂存草稿、版本历史回滚、定时发布、粘贴/拖拽图片直传自建图床。
- **自建 CloudFlare-ImgBed 图床**：服务端代理上传、`sharp` 格式校验与 EXIF 剥离、AES-256-GCM 密钥加密存库、DNS Pinning SSRF 防护、本地媒体库台账与可选远端同步删除。

## 快速开始（本地开发）

```bash
# 1. 安装依赖
pnpm install

# 2. 配置环境变量（填写至少 32 字符的 AUTH_SECRET）
cp .env.example .env.local

# 3. 初始化数据库与管理员账号
pnpm db:migrate
ADMIN_USERNAME=admin ADMIN_PASSWORD='your-strong-password-12+' pnpm db:seed-admin

# 4. （可选）写入中文纸感书房示范文章与数字花园笔记
pnpm db:seed-demo

# 5. 启动开发服务
pnpm dev
```

- 前台书房：`http://localhost:3000`
- 管理后台：`http://localhost:3000/admin`（登录后在「站点与图床」页面配置你的 CloudFlare-ImgBed 地址与 Token 并测试连接）
- 健康探针：`http://localhost:3000/api/health`
- RSS 订阅：`http://localhost:3000/rss.xml`

## 常用脚本

```bash
pnpm typecheck          # TypeScript 类型检查
pnpm lint               # ESLint 检查
pnpm test               # Vitest 内存 SQLite 集成与单元测试
pnpm build              # Next.js 生产构建
pnpm db:migrate         # 执行未应用的不可变 SQL 迁移（含 SHA-256 校验）
pnpm db:backup --prune  # SQLite WAL 在线热备 + 完整性校验 + 滚动保留
pnpm db:restore <file>  # 校验 SHA-256 与外键完整性后安全恢复（停服执行）
pnpm db:reconcile       # 对账修复分类/标签/点赞计数并重建 FTS5 索引
```

## Docker Compose 与 CI/CD 部署

### 本地 Docker 验证

```bash
./deploy.sh init     # 从 .env.example 生成 .env（需填写至少 32 字符的 AUTH_SECRET）
./deploy.sh up       # 校验配置、构建镜像并后台启动
./deploy.sh logs     # 查看并跟踪日志
./deploy.sh status   # 查看容器状态
./deploy.sh down     # 停止并移除容器
```

### 生产部署（GHCR + Docker Compose）

`main` 上的每次提交由 GitHub Actions 自动执行 `typecheck / lint / test / build`，并将双架构镜像（`ghcr.io/yawanaika/folio`，标签 `latest` / `sha-<7位>`）推送到 GHCR。CI 不接触服务器，服务器只需拉取镜像：

```bash
# 服务器上，服务目录（~/services/folio）里
docker compose pull && docker compose up -d
```

服务器目录只放 `compose.yaml`（本地与服务器共用）、`.env`、`data/`、`backups/`；如需内置 Caddy 自动签发 HTTPS，可叠加 `compose.caddy.yaml` 与 `Caddyfile`。回滚只需在 `.env` 里固定 `FOLIO_IMAGE=ghcr.io/yawanaika/folio:sha-<7位提交>` 后重新 `pull && up -d`。

想在服务器上装一次、之后自动跟随 `latest`，使用 [`deploy/auto-update.sh`](./deploy/auto-update.sh)：`sudo ./auto-update.sh install` 会安装每 5 分钟检查一次的 systemd timer，镜像 ID 变化时自动更新并校验 `/api/health`。

完整的首次部署、管理员初始化、在线热备与每日维护（[`scripts/maintenance.sh`](./scripts/maintenance.sh)）、回滚及排障见 [`docs/deployment.md`](./docs/deployment.md)。
