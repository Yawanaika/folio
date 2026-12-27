# 多源第三方登录方案设计（Google / X / Telegram / LINUX DO / GitHub）

> **目标**：将 Folio 现有的单源 GitHub 评论登录升级为**统一多源第三方身份认证体系**，同时支持 **Google、X（Twitter）、Telegram、LINUX DO、GitHub** 五种登录方式；兼容**游客登录**与**管理员登录**；采集昵称、头像、邮箱、平台唯一 ID 与个人主页链接；并在评论/留言区提供一键打开访客 X / Telegram / LINUX DO / GitHub 个人主页的能力。
>
> **状态**：已实施归档（对应迁移 `0008` 与模块 `src/server/modules/oauth/`，并已扩展支持 Steam；现行架构见 [`docs/architecture.md`](./architecture.md)）。

---

## 1. 现状分析

当前仓库已具备 GitHub OAuth 评论基础（提交 `5fb362e`）：
- 数据表：`github_user`（专属于 GitHub）、`comment.github_user_id`、`user`（单管理员本地账密表）。
- 鉴权：管理员使用 `folio_session`（`HttpOnly` HS256 JWT），访客使用 `folio_github_session`；配置加密存放在 `site_setting`（`private.githubOauth`，AES-256-GCM 加密 Secret）。
- 局限：模型强绑定 GitHub，无法平滑扩展 Google / X / Telegram / LINUX DO，也不支持第三方账号绑定管理员登录。

---

## 2. 五大平台协议与字段矩阵

| 平台 | 认证协议 | 核心端点 / 机制 | 必需 Scope / 参数 | 可获取字段 | 个人主页 URL 规则 | 特别注意事项 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **GitHub** | OAuth 2.0 | `github.com/login/oauth/authorize`<br>`github.com/login/oauth/access_token`<br>`api.github.com/user` + `/user/emails` | `read:user user:email` | `id`, `login`, `name`, `avatar_url`, `email`（需调 `/user/emails` 补全私密邮箱）, `html_url`, `bio` | `https://github.com/{login}` | 现有已接入，补充 `user:email` scope 获取邮箱 |
| **Google** | OAuth 2.0 / OIDC | `accounts.google.com/o/oauth2/v2/auth`<br>`oauth2.googleapis.com/token`<br>`openidconnect.googleapis.com/v1/userinfo` | `openid email profile` | `sub`（唯一稳定 ID）, `name`, `picture`, `email`, `email_verified` | 无公开个人主页（评论区展示 Google 徽标，不显示外链主页） | 建议启用 PKCE；`sub` 为稳定主键，不可用 email 当主键 |
| **X (Twitter)** | OAuth 2.0 + **PKCE (S256 强制)** | `x.com/i/oauth2/authorize`<br>`api.x.com/2/oauth2/token`<br>`api.x.com/2/users/me?user.fields=profile_image_url,description,username,name,confirmed_email` | `users.read tweet.read`（以及 `users.email` 若应用已开启） | `id`, `username`, `name`, `profile_image_url`, `description`, `confirmed_email`（可选） | `https://x.com/{username}` | **强制 PKCE (`code_verifier` / `code_challenge`)**；Token 交换使用 Basic Auth（Confidential Client）；邮箱需在 X Developer Portal 显式开启且用户未必提供，需允许为空 |
| **Telegram** | **Telegram Login Widget**（HMAC-SHA256 签名校验） | 前端挂载官方 `telegram-widget.js`（或弹框 OAuth `oauth.telegram.org/auth`）回调 `/api/auth/oauth/telegram/callback` | BotFather `/setdomain` 绑定 `blog.example.com` | `id`（数字）, `username`（可选）, `first_name`, `last_name`, `photo_url`, `auth_date`, `hash` | 若有 `username`：`https://t.me/{username}`；无 username 则仅显示 Telegram 徽标（不暴露假链接） | **无邮箱字段**；后端必须用 `SHA256(bot_token)` 作密钥验证 `data_check_string` 的 HMAC-SHA256，并校验 `auth_date` 防重放（如 <= 5 分钟）；Telegram 头像链接可能过期，建议按需缓存或代理 |
| **LINUX DO** | OAuth 2.0（Connect） | `connect.linux.do/oauth2/authorize`<br>`connect.linux.do/oauth2/token`<br>`connect.linux.do/api/user`（备选 `connect.linuxdo.org`） | 默认授权（无需额外 scope） | `id`, `username`, `name`, `email`, `avatar_url` / `avatar_template`, `trust_level`, `active`, `silenced` | `https://linux.do/u/{username}` | Token 接口使用 Basic Auth（`base64(clientId:clientSecret)`）；若返回 `avatar_template` 需将 `{size}` 替换为 `240` 并补全 `https://linux.do` 域名；建议拒绝 `active === false` 或 `silenced === true` 的异常账号 |

---

## 3. 数据库模型演进方案

新增迁移（例如 `0007_unified_oauth.sql`），以**向后兼容、零数据丢失**的方式把 `github_user` 泛化为统一第三方身份模型：

```mermaid
erDiagram
    oauth_account {
        int id PK
        text provider "google|x|telegram|linuxdo|github"
        text provider_user_id "平台唯一ID(字符串)"
        text username "handle/login"
        text display_name "展示昵称"
        text email "邮箱(允许为空)"
        text avatar "头像URL"
        text profile_url "个人主页URL"
        text raw_meta_json "平台扩展字段(如trust_level/bio)"
        int admin_user_id FK "绑定管理员user.id(可空)"
        int last_login_at
        int created_at
        int updated_at
    }

    user {
        int id PK
        text username UK
        text password_hash
        text display_name
        text avatar
        int is_admin
    }

    comment {
        int id PK
        int oauth_account_id FK "新增：关联oauth_account.id"
        text author_provider "冗余快照: google|x|telegram|linuxdo|github|admin|guest"
        text author_profile_url "冗余快照: 评论当时的主页链接"
        int github_user_id FK "保留兼容旧字段"
        text author_name
        text author_email
        text author_url
        text author_avatar
    }

    user ||--o{ oauth_account : "管理员绑定多个第三方账号"
    oauth_account ||--o{ comment : "游客发表评论"
```

### 关键设计决策
1. **联合唯一键**：`UNIQUE(provider, provider_user_id)`，防止不同平台 ID 撞车，也避免用户在平台修改 username/email 后丢失原账号关联。
2. **存量平滑迁移**：迁移 SQL 自动把 `github_user` 已有记录导入 `oauth_account (provider='github')`，并回填 `comment.oauth_account_id`、`comment.author_provider = 'github'`、`comment.author_profile_url`。
3. **管理员绑定机制（安全优先，禁止按邮箱自动提权）**：
   - **绝不**仅凭第三方返回相同的 email 就自动授予管理员权限（存在部分平台未校验邮箱或被接管风险）。
   - 采用**显式绑定**：管理员先用原账密登录后台，在「设置 -> 账号安全 / 第三方登录」中点击「绑定 GitHub / Google / X / Telegram / LINUX DO」，走一次带 `mode=bind_admin` 签名的 OAuth 回调，把该 `(provider, provider_user_id)` 写入 `oauth_account.admin_user_id = admin.id`。
   - 绑定完成后，在 `/admin/login` 页面点击对应第三方登录按钮，后端查到 `oauth_account.admin_user_id` 存在且对应 `user.is_admin = 1` 时，直接签发标准管理员 `folio_session` Cookie；若未绑定，则拒绝进入后台并提示「该账号未绑定本站管理员」（同时不泄露是否绑定了其他账号）。
   - 同时保留紧急兜底：原账号密码登录始终可用，且可通过 CLI 脚本（如 `pnpm db:seed-admin`）重置密码或解绑。

---

## 4. 统一认证流程与路由设计

### 4.1 统一 Provider Adapter 模式

在 `src/server/modules/oauth/` 下采用适配器模式，避免 5 套重复的 Route Handler：

```text
src/server/modules/oauth/
├── contracts.ts          # Provider 枚举、配置 Schema、公开用户 DTO
├── secrets.ts            # AES-256-GCM 加解密（复用 AUTH_SECRET 派生密钥）
├── providers/
│   ├── types.ts          # OAuthProviderAdapter 接口
│   ├── github.ts
│   ├── google.ts
│   ├── x.ts              # PKCE S256
│   ├── telegram.ts       # HMAC-SHA256 Widget 验签
│   └── linuxdo.ts
├── service.ts            # 统一登录、绑定、解绑、状态查询、配置读写
└── index.ts
```

### 4.2 统一 API 路由

| 路由 | 方法 | 职责 |
| :--- | :--- | :--- |
| `/api/auth/oauth/status` | `GET` | 返回已启用的 Provider 列表、当前游客登录态、管理员登录态 |
| `/api/auth/oauth/[provider]/login` | `GET` | 发起登录（支持 `?intent=visitor\|admin\|bind_admin&returnTo=/...`）；签发含 `nonce`、`intent`、`returnTo`、`codeVerifier`（PKCE）的短命 `HttpOnly` state Cookie（5 分钟过期） |
| `/api/auth/oauth/[provider]/callback` | `GET` / `POST` | 校验 `state` Cookie（防 CSRF/登录固定）、换 Token、拉取 Profile、upsert `oauth_account`；按 `intent` 签发游客 Cookie（`folio_visitor_session`）或管理员 Cookie（`folio_session`）并跳回 `returnTo`（严格校验同源相对路径防开放重定向） |
| `/api/auth/oauth/logout` | `POST` | 清除游客会话 Cookie（`assertSameOrigin`） |
| `/api/admin/oauth` | `GET` / `PUT` | 后台读写 5 个平台的启用开关、Client ID、Client Secret（加密存库、脱敏返回）、Bot Username / Token、回调地址预览 |
| `/api/admin/oauth/bindings` | `GET` / `DELETE` | 查看/解绑当前管理员已绑定的第三方账号 |

> **兼容旧路径**：`/api/auth/github/*` 保留一层薄转发到新服务，避免已在 GitHub OAuth App 里配置好的回调 URL 立即失效。

### 4.3 隐私与安全边界

- **邮箱隐私保护**：`oauth_account.email` 与 `comment.author_email` **绝不**在公开评论列表 API（`GET /api/comments`）和前台 HTML 中输出，仅在管理员后台评论审核与用户台账可见。
- **Telegram 防重放与防伪造**：强制校验 `hash` 与 `auth_date`（±300s 窗口），且 `botToken` 同样 AES-256-GCM 加密存库。
- **出站请求安全**：所有调用第三方 Token / UserInfo 接口的 `fetch` 统一设定超时（10s）与响应体上限，失败统一映射为友好中文提示。
- **会话与审计**：管理员通过第三方登录成功/失败、绑定/解绑事件全部自动记录进 `audit_log`。

---

## 5. 评论区与前台交互设计

### 5.1 登录入口体验
- **评论区 / 留言板**：只展示后台已启用的平台按钮（图标 + 名称，横向紧凑排列）；若启用 Telegram，则点击弹出 Telegram Login Widget 授权弹窗（避免页面首屏加载第三方脚本拖慢 LCP）。
- **管理后台 `/admin/login`**：上方保留账号密码登录表单，下方展示「使用已绑定的第三方账号登录」快捷按钮区（仅展示启用且允许管理员登录的平台）。

### 5.2 评论者身份徽标与一键打开个人主页
游客评论发表后，单条评论头部展示：
- 头像 + 昵称 + **平台徽标按钮**（如 GitHub / X / Telegram / LINUX DO 专属小图标 + Tooltip）：
  - **X**：点击新标签页直达 `https://x.com/{username}`（`rel="noopener noreferrer nofollow"`）
  - **Telegram**：若有 `username`，点击直达 `https://t.me/{username}`
  - **LINUX DO**：点击直达 `https://linux.do/u/{username}`
  - **GitHub**：点击直达 `https://github.com/{login}`
  - **Google**：展示 Google 认证小徽标（无公开主页链接；若访客额外填写个人站点则昵称链接指向其个人站点）
- 这样既满足「快速打开评论者的 X / TG / LINUX DO / GitHub 主页」，也避免了把用户手动填写的个人博客 URL 与第三方平台主页混淆。

---

## 6. 外部平台应用申请清单（实施前准备）

| 平台 | 申请后台 | 需配置的回调地址（生产） |
| :--- | :--- | :--- |
| **GitHub** | GitHub Developer Settings -> OAuth Apps | `https://blog.example.com/api/auth/oauth/github/callback`（旧地址仍兼容） |
| **Google** | Google Cloud Console -> Credentials -> OAuth 2.0 Client ID | `https://blog.example.com/api/auth/oauth/google/callback` |
| **X (Twitter)** | X Developer Portal -> User authentication settings (OAuth 2.0, Web App) | `https://blog.example.com/api/auth/oauth/x/callback` |
| **Telegram** | `@BotFather` 创建/复用 Bot -> `/setdomain` | `blog.example.com` |
| **LINUX DO** | `connect.linux.do` 创建应用 | `https://blog.example.com/api/auth/oauth/linuxdo/callback` |

---

## 7. 待确认事项

确认以下 3 点后即可排期开发：
1. **管理员登录范围**：5 个平台是否全部允许绑定为管理员登录方式，还是仅限制部分高安全平台（例如 GitHub / Google / LINUX DO）？
2. **评论模式**：登录后的游客评论是默认免审直出，还是沿用现有评论设置（`requireApproval`）？是否继续保留匿名/纯表单游客评论作为可选开关？
3. **头像本地化/代理**：Telegram / X / LINUX DO 头像在国内网络或过期后可能裂图，是否需要结合《站内媒体链接同域代理方案》做头像缓存或服务端拉取转存？
