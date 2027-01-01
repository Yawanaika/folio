# 部署与镜像发布

CI 只负责"提交 → 校验 → 打镜像"，不碰服务器。部署是服务器上的一条人工命令（或安装一次自动更新定时器）。

## 1. CI 产出什么

推送到 `main`（或打 `v*` 标签）后，[release.yml](../.github/workflows/release.yml) 依次执行：

1. `Verify`：跑 `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build`（复用 [verify.yml](../.github/workflows/verify.yml)）。
2. `Build and push image`：构建 `linux/amd64,linux/arm64` 双架构镜像，推到 GHCR。

镜像标签：

| 标签 | 含义 |
| --- | --- |
| `ghcr.io/yawanaika/folio:latest` | 默认分支最新一次成功构建 |
| `ghcr.io/yawanaika/folio:sha-<7位>` | 对应提交，用于回滚 |
| `v1.2.3` | 打了 `v*` 标签时额外生成 |

每个标签都带 `org.opencontainers.image.revision` 标签，`docker inspect` 能查到构建自哪个提交。包需要设为 **Public**，服务器才能匿名拉取。

## 2. 服务器首次部署

服务器目录约定：`/home/ubuntu/services/folio`，只放运行所需文件——`compose.yaml`、`.env`、`data/`、`backups/`（如需内置 Caddy 再放 `compose.caddy.yaml` 和 `Caddyfile`）。不是 git 检出，也不需要 Dockerfile。

```bash
mkdir -p ~/services/folio && cd ~/services/folio

# 1) 放 compose.yaml（从本仓库根目录 scp 过去）
scp compose.yaml ubuntu@<服务器>:/home/ubuntu/services/folio/

# 2) 准备配置
scp .env.example ubuntu@<服务器>:/home/ubuntu/services/folio/.env
chmod 600 .env
# 生成至少 32 字符的 AUTH_SECRET：openssl rand -base64 48
vi .env
# 至少设置：
#   AUTH_SECRET=<openssl rand -base64 48 输出>
#   FRONTEND_ORIGIN=https://blog.example.com
#   SITE_URL=https://blog.example.com

# 3) 数据与备份目录：镜像以 node (uid 1000, gid 1000) 运行，属主不对容器写不进去
mkdir -p data backups
sudo chown -R 1000:1000 data backups

# 4) 拉取并启动（容器启动时会自动执行 pnpm db:migrate）
docker compose pull
docker compose up -d
docker ps --filter name=folio
docker logs --tail=50 folio
curl -fsS http://127.0.0.1:3000/api/health

# 5) 首次初始化管理员账号（密码至少 12 位，不需要写进 .env）
docker compose exec \
  -e ADMIN_USERNAME=admin \
  -e ADMIN_PASSWORD='your-strong-password-12+' \
  folio pnpm db:seed-admin
```

`./data` 会 bind mount 到容器 `/data`（对应 `DATABASE_PATH=/data/folio.db`），`./backups` 挂载到 `/backups`（对应 `BACKUP_DIR=/backups`）。

### 反向代理与 HTTPS

默认 `compose.yaml` 仅监听宿主 `127.0.0.1:3000`，提供两种反代方式：

- **方式 A（推荐，宿主机已有反代）**：直接让宿主 Caddy / Nginx 反代到 `http://127.0.0.1:3000`；若反代运行在外部 Docker `web` 网络中，取消 `compose.yaml` 底部 `networks: web` 的注释，再反代到 `http://folio:3000`。
- **方式 B（内置 Caddy 自动 HTTPS）**：把 `compose.caddy.yaml` 与 `Caddyfile` 一并放到 `/home/ubuntu/services/folio`，在 `.env` 中设置 `SITE_DOMAIN=blog.example.com`，然后：

```bash
docker compose -f compose.yaml -f compose.caddy.yaml pull
docker compose -f compose.yaml -f compose.caddy.yaml up -d
```

## 3. 更新

### 3.1 手动更新

CI 出新镜像后，在服务器上：

```bash
cd ~/services/folio
docker compose pull
docker compose up -d
```

`compose.yaml` 里 `image` 默认跟随 `latest`，`pull` 拿到新镜像后 `up -d` 只会重建变化的容器，新容器启动时会自动跑未应用的 SQLite 迁移。拉取失败时 `up -d` 不会动正在跑的旧容器。

### 3.2 自动更新（装一次，之后不用管）

脚本是 [deploy/auto-update.sh](../deploy/auto-update.sh)，和 `compose.yaml` 放同一目录：

```bash
# 本机，仓库根目录
scp deploy/auto-update.sh ubuntu@<服务器>:/home/ubuntu/services/folio/

# 服务器上
cd ~/services/folio
chmod 755 auto-update.sh
sudo ./auto-update.sh install
```

如果启用了内置 Caddy，安装时传入 `COMPOSE_FILE`：

```bash
sudo COMPOSE_FILE=compose.yaml:compose.caddy.yaml ./auto-update.sh install
```

`install` 会写两个 systemd 单元并立刻跑一轮检查：

- `folio-update.timer`：开机 2 分钟后开始，之后每 **5 分钟** 触发一次；
- `folio-update.service`：`Type=oneshot`，执行 `auto-update.sh run`。

每一轮做三件事：`docker compose pull folio` → 比对镜像 ID → **变了才** `up -d`。没变就只留一行 `no update` 日志，不碰容器。更新后会轮询容器内 `/api/health` 确认服务与 SQLite 正常；未通过健康检查就把最后 30 行容器日志写进日志文件并以非零码退出，`systemctl status folio-update.service` 会显示 failed。

常用命令（都在服务器、compose 目录里、不需要 sudo，除了 install/uninstall）：

```bash
./auto-update.sh run              # 手动跑一轮，立即检查
./auto-update.sh status           # 定时器状态 + 镜像 ID + 最近日志
./auto-update.sh logs             # 跟踪 journalctl -u folio-update.service
sudo ./auto-update.sh uninstall   # 卸载定时器

sudo INTERVAL=10 ./auto-update.sh install   # 改成每 10 分钟
```

日志默认写 `./auto-update.log`（可用 `LOG_FILE` 覆盖），systemd 那边同时可在 `journalctl -u folio-update` 看到。

没有 systemd 的场景（容器里、非 systemd 发行版）可以常驻：

```bash
./auto-update.sh daemon     # setsid 后台循环，pid 写 auto-update.pid
./auto-update.sh stop
```

回滚须知：自动更新跟随 `latest`，所以在 `.env` 里固定 `FOLIO_IMAGE=...:sha-xxx` 之后，脚本拉取的是那个固定标签——只要 CI 不再推同名标签，它就一直停在旧版本。回滚完想恢复自动跟随，把 `FOLIO_IMAGE` 删掉或改回 `:latest` 即可。

## 4. 回滚

`.env` 里把镜像固定到某个提交：

```dotenv
FOLIO_IMAGE=ghcr.io/yawanaika/folio:sha-1a2b3c4
```

然后 `docker compose pull && docker compose up -d`。`data/` 不受影响；如果新版本包含数据库迁移，建议回滚前先执行一次在线热备。

## 5. 数据、热备与日常维护

| 容器内路径 | 宿主路径 | 内容 |
| --- | --- | --- |
| `/data/folio.db` | `data/folio.db` | SQLite 主库（WAL 模式） |
| `/backups` | `backups/` | WAL 安全在线热备与 SHA-256 元数据 |

### 在线热备、对账与友链聚合同步（推荐每日定时）

严禁在运行中直接 `cp` 拷贝 WAL 模式下的 `folio.db`。使用内置运维脚本（调用 `better-sqlite3` `.backup()` 在线热备 + 完整性校验 + 滚动保留 + 计数/FTS5/过期数据清理对账 + 友链 RSS 聚合同步）：

```bash
cd ~/services/folio
docker compose exec -T folio ./scripts/maintenance.sh
```

> 如需在每日维护中跳过友链抓取，可设置 `SKIP_FRIEND_FEED_SYNC=1`；若希望更高频更新友链动态，也可单独挂一条定时任务执行 `pnpm friends:sync-feeds`（带 DNS Pinning SSRF 防护，只读模式下自动跳过，传 `--strict` 时有单条失败即返回非零退出码）。

可加入宿主机 `crontab -e`（每天凌晨 03:30 执行全量维护，可选每 6 小时增量同步友链 RSS）：

```cron
30 3 * * * cd /home/ubuntu/services/folio && docker compose exec -T folio ./scripts/maintenance.sh >> /home/ubuntu/services/folio/maintenance.log 2>&1
15 */6 * * * cd /home/ubuntu/services/folio && docker compose exec -T folio pnpm friends:sync-feeds >> /home/ubuntu/services/folio/friends-sync.log 2>&1
```

### Cloudflare R2 异地加密热备与失败告警

在 Cloudflare Dashboard 开启 R2 后，创建一个专用存储桶（例如 `folio-backups`）并签发具备该桶「对象读写」权限的 R2 API Token，将以下环境变量填入 `.env`（或在管理后台 `/admin/settings` 的「数据备份与导入导出」卡片中加密配置）：

```bash
R2_BACKUP_ENABLED=1
R2_ACCOUNT_ID=<你的 32 位 Cloudflare Account ID>
R2_BUCKET=folio-backups
R2_ACCESS_KEY_ID=<R2 Access Key ID>
R2_SECRET_ACCESS_KEY=<R2 Secret Access Key>
R2_PREFIX=folio-backups/
R2_RETENTION_DAYS=30
# 可选：为上传至 R2 的备份启用 AES-256-GCM 静态加密
R2_ENCRYPT_KEY=<任意强口令>

# 可选：备份失败或自动更新回滚告警（Telegram 或自定义 Webhook）
TELEGRAM_ALERT_BOT_TOKEN=
TELEGRAM_ALERT_CHAT_ID=
ALERT_WEBHOOK_URL=
ALERT_WEBHOOK_SECRET=
```

常用异地备份/恢复命令：

```bash
# 本地热备 + Gzip（可选加密）上传至 R2 + 清理超过保留天数的云端旧快照（始终保留最新 3 份）
docker compose exec -T folio pnpm db:backup:r2

# 列出 R2 云端备份快照
docker compose exec -T folio pnpm db:restore:r2 --list

# 拉取最新一份 R2 快照并自动解密/解压/校验 SHA-256 到 /backups
docker compose exec -T folio pnpm db:restore:r2 --latest
```

配置好 R2 后（无论是管理后台加密保存且启用，还是 `.env` 中设置 `R2_BACKUP_ENABLED=1` 与 `R2_*` 变量），每日定时执行的 `./scripts/maintenance.sh` 与 `pnpm db:backup` 会自动完成异地同步（`pnpm db:backup --local-only` 可显式跳过云端上传）；任务失败或 `auto-update.sh` 触发回滚时会立即发送告警通知。使用后台配置执行 `db:backup` / `db:restore:r2` 时，容器/命令行需提供同一 `AUTH_SECRET` 以解密密钥。

### 冷备与恢复

冷备整目录：

```bash
docker compose stop
rsync -a data/ /backup/folio-$(date +%F)/
docker compose start
```

从热备恢复（需先停服，避免并发写入）：

```bash
docker compose stop folio
docker compose run --rm --entrypoint "" folio pnpm db:restore /backups/folio-<timestamp>.db
docker compose start folio
```

`docker compose down`（不带 `-v`）不会删除 `data/` 和 `backups/`。

## 6. 排障

| 现象 | 原因与处理 |
| --- | --- |
| `EACCES` / `SQLITE_READONLY`（`/data` 或 `/backups`） | 宿主目录属主不是 `1000:1000` → `sudo chown -R 1000:1000 data backups` |
| `pull` 报 401 / unauthorized | GHCR 包没设成 Public |
| `compose up` 报错 `AUTH_SECRET must be set` | `.env` 未设置或不足 32 字符 → `openssl rand -base64 48` 生成并填入 |
| 后台登录或保存报 403 / Origin mismatch | `.env` 中 `FRONTEND_ORIGIN` 与浏览器实际访问域名/协议不一致 |
| `/api/health` 返回 503 | SQLite 无法打开或迁移失败 → 看 `docker logs --tail=50 folio` |
| 磁盘被日志撑满 | `compose.yaml` 已限制 json-file `10m×3`，确认没被本地覆盖设置 |

## 7. 本地开发（Docker 验证）

本地不用拉镜像，直接构建验证生产镜像：

```bash
./deploy.sh init   # 生成 .env（填入至少 32 位 AUTH_SECRET）
./deploy.sh up     # build + 后台启动
./deploy.sh logs
./deploy.sh down
```

本地与服务器共用同一份 `compose.yaml`，区别只是本地会 `build`、服务器只 `pull`。
