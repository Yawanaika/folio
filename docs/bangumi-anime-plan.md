# Bangumi 同步动漫展示方案（定稿 v1.0）

> **目标**：在 Folio「藏馆」下新增 `/anime`（番剧/动漫）展示页与 `/admin/anime` 管理后台，后端直连 Bangumi API v0 同步个人动画收藏并落库到独立 SQLite 表，同时自动把「在看」的前几部联动展示到 `/now` 页面。
>
> **状态**：已实施归档（对应迁移 `0009`–`0010` 与模块 `src/server/modules/anime/`；现行架构见 [`docs/architecture.md`](./architecture.md)）。

---

## 1. 已确认设计决策

| 决策项 | 定稿方案 | 说明 |
| :--- | :--- | :--- |
| **持久化存储** | **方案 B：独立 SQLite 表（`0009_anime_bangumi.sql`）** | 新增 `anime_item`（按 `subject_id` 主键落库，支持状态/评分/更新时间索引）与 `anime_sync_state`（同步元信息与用户档案缓存）；页面配置存 `site_setting["site.anime"]`，加密 Token 存 `site_setting["private.animeBangumiSecret"]` |
| **同步条目范围** | **动画（`2`）+ 漫画/轻小说书籍（`1`）+ 三次元（`6`）** | 后台可勾选要同步的分类，前台 `/anime` 同页切换；三类共用 Bangumi `/v0/users/{user}/collections` 接口，Token **仅需 `read:collection` 权限** |
| **封面图策略** | **直连 `lain.bgm.tv` + `no-referrer` + 纸感铭牌降级** | 零服务器转发带宽开销；支持管理员在后台为单个条目覆写自定义封面（走现有站内图床重写规则 `createPublicMediaRewriter`） |
| **`/now` 联动** | **自动挂入「正在追番」前几部** | 当配置启用且存在「在看（`watching`）」条目时，`/now` 页面自动展示最近更新的前 `nowWatchingLimit`（默认 4）部动画及当前进度，并提供直达 `/anime` 的入口 |
| **导航与 Sitemap** | **归入「藏馆」分组，老默认配置无感升级** | `DEFAULT_NAV_TABS` 与 `COLLECTION_NAV_HREFS` 新增 `/anime`，同步扩展 `isLegacyDefaultNavTabs` 与 `sitemap.ts` |

---

## 2. 总体架构与数据流

```mermaid
flowchart TB
    Browser["浏览器访问 /anime 或 /now"] -->|"SSR 直出 HTML (零外部 API 请求)"| SitePages["app/(site)/anime/page.tsx<br/>app/(site)/now/page.tsx"]
    SitePages -->|"Server Component 直接调用"| AnimeSvc["server/modules/anime/service.ts"]
    AnimeSvc -->|"读取本地表 (毫秒级)"| SQLite[("SQLite<br/>anime_item + anime_sync_state + site_setting")]

    subgraph ServerOnly["仅服务端执行 (前端不可见 Token / 上游调用)"]
        AdminUI["后台 /admin/anime"] -->|"GET/PUT /api/admin/anime<br/>POST /api/admin/anime/sync"| AnimeSvc
        AnimeSvc -->|"SWR + inFlight 单飞锁<br/>User-Agent + 可选 Bearer Token"| BgmAPI["Bangumi API v0<br/>https://api.bgm.tv/v0/users/{user}"]
    end
```

### 核心隔离原则
1. **前端零直连上游 API**：前台 `/anime` 与 `/now` 均为 Next.js Server Component，直接读 SQLite 数据渲染，绝不暴露 Token 或在浏览器端请求 `api.bgm.tv`。
2. **SWR + 单飞锁零阻塞**：
   - 缓存未过期（默认 `360` 分钟 / 6 小时，后台可配 30–10080 分钟）：直接返回本地表数据；
   - 缓存过期但已有数据：立即返回旧快照，服务端后台异步触发一次单飞同步；
   - 首次无数据：同步拉取一次；上游异常保留旧数据，记录 `last_error` 并错误退避 5 分钟，防止高频打爆 Bangumi。
3. **私密条目默认硬过滤**：即使配置了 Personal Access Token，默认仍严格丢弃 `private === true` 的条目（需后台显式开启 `includePrivate` 才会同步）。

---

## 3. Bangumi API v0 协议规范

- **用户资料**：`GET https://api.bgm.tv/v0/users/{username}`
  - 提取 `id`、`username`、`nickname`、`sign`、`avatar.large / medium / small`。
- **收藏列表**：`GET https://api.bgm.tv/v0/users/{username}/collections?subject_type={1|2|6}&type={1..5}&limit=50&offset={offset}`
  - 条目分类映射：`2` → `anime`（动画）、`1` → `book`（漫画 / 轻小说 · 书籍，含 `vol_status` / `volumes` 卷进度）、`6` → `real`（三次元）。
  - 权限要求：三类条目均走同一只读收藏接口，公开收藏免 Token；配置 Personal Access Token 时**仍只需勾选 `read:collection`（获取用户收藏）**，无需任何额外权限。
  - 五态映射：
    - `3` → `watching`（在看）
    - `2` → `watched`（看过）
    - `1` → `wish`（想看）
    - `4` → `on_hold`（搁置）
    - `5` → `dropped`（抛弃）
  - 分页规则：`limit=50`，按已启用的状态顺序分页拉取，单状态设置最大条目上限（默认 250，最高 500），单次请求超时 `10s`。
- **请求头**：
  - 必带规范 `User-Agent`：`folio-blog/1.0 (https://<site-host>)`（或后台自定义值）；
  - 可选 `Authorization: Bearer <Personal Access Token>`（AES-256-GCM 加密存库，复用 `createSecretBox`）。

---

## 4. SQLite 数据库设计（迁移 `0009_anime_bangumi.sql`）

遵循 Folio 约定：表名/列名 `snake_case`，TS 属性与 API JSON `camelCase`，时间戳 `INTEGER` UTC epoch 毫秒，布尔 `INTEGER` 0/1。

### 4.1 `anime_item`（同步条目 + 站内批注覆写）

| 列名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `subject_id` | `INTEGER PRIMARY KEY` | Bangumi 条目 ID |
| `subject_type` | `INTEGER NOT NULL DEFAULT 2` | 条目类型（`2` = 动画，预留未来扩展） |
| `status` | `TEXT NOT NULL` | `watching \| watched \| wish \| on_hold \| dropped` |
| `name` | `TEXT NOT NULL` | 原版标题（多为日文名） |
| `name_cn` | `TEXT NOT NULL DEFAULT ''` | 中文译名 |
| `short_summary` | `TEXT NOT NULL DEFAULT ''` | 截短条目简介 |
| `air_date` | `TEXT NOT NULL DEFAULT ''` | 首播日期（`YYYY-MM-DD`） |
| `air_year` | `INTEGER` | 首播年份（便于排序与统计） |
| `eps` | `INTEGER NOT NULL DEFAULT 0` | 总话数（未完结/未知为 0） |
| `ep_status` | `INTEGER NOT NULL DEFAULT 0` | 用户已看话数 |
| `user_rate` | `INTEGER NOT NULL DEFAULT 0` | 用户个人评分（0–10） |
| `bgm_score` | `REAL NOT NULL DEFAULT 0` | Bangumi 全站评分 |
| `bgm_rank` | `INTEGER NOT NULL DEFAULT 0` | Bangumi 全站排名（0 表示无排名） |
| `user_comment` | `TEXT NOT NULL DEFAULT ''` | Bangumi 同步来的个人短评/吐槽 |
| `user_tags_json` | `TEXT NOT NULL DEFAULT '[]'` | 用户个人标签 JSON 数组 |
| `subject_tags_json` | `TEXT NOT NULL DEFAULT '[]'` | 条目热门标签 JSON 数组（最多前 6 个） |
| `cover_large` | `TEXT NOT NULL DEFAULT ''` | `lain.bgm.tv` 大图 URL |
| `cover_common` | `TEXT NOT NULL DEFAULT ''` | `lain.bgm.tv` 常规图 URL |
| `cover_medium` | `TEXT NOT NULL DEFAULT ''` | `lain.bgm.tv` 中图 URL |
| `is_private` | `INTEGER NOT NULL DEFAULT 0` | 是否为 Bangumi 私密收藏 |
| `bgm_updated_at` | `INTEGER NOT NULL` | Bangumi 侧收藏更新时间（epoch ms） |
| `custom_note` | `TEXT NOT NULL DEFAULT ''` | 站内自定义短评/安利（同步时保留，不覆盖） |
| `custom_cover_url` | `TEXT NOT NULL DEFAULT ''` | 站内自定义封面 URL（同步时保留，不覆盖） |
| `badge` | `TEXT NOT NULL DEFAULT ''` | 站内自定义徽标（如「年度十佳」「二刷」） |
| `pinned` | `INTEGER NOT NULL DEFAULT 0` | 是否置顶精选（同步时保留，不覆盖） |
| `hidden` | `INTEGER NOT NULL DEFAULT 0` | 是否在前台隐藏该条目（同步时保留，不覆盖） |
| `synced_at` | `INTEGER NOT NULL` | 最近同步写入时间 |
| `created_at` | `INTEGER NOT NULL` | 首次入库时间 |
| `updated_at` | `INTEGER NOT NULL` | 最近修改时间 |

索引：
- `idx_anime_item_status_updated (status, bgm_updated_at DESC)`
- `idx_anime_item_pinned_rate (pinned DESC, user_rate DESC, bgm_updated_at DESC)`
- `idx_anime_item_hidden (hidden)`

> **同步合并策略**：在事务中执行同步。对本次从 Bangumi 拉回的条目，使用 `INSERT ... ON CONFLICT(subject_id) DO UPDATE` 仅刷新 Bangumi 源字段，**完整保留**管理员手动维护的 `custom_note`、`custom_cover_url`、`badge`、`pinned`、`hidden`；对于同一账号下已从 Bangumi 移除（或不再在已同步状态集合中）且无本地隐藏/批注孤立残留的旧条目，在全量同步成功时清理，确保本地与 Bangumi 收藏严格一致（若切换了 Bangumi 用户名，则清空旧账号同步条目后再写入新账号数据）。

### 4.2 `anime_sync_state`（单行同步状态与用户档案）

| 列名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `INTEGER PRIMARY KEY CHECK (id = 1)` | 单例行 |
| `target_username` | `TEXT NOT NULL DEFAULT ''` | 上次同步对应的规范化用户名 |
| `status` | `TEXT NOT NULL DEFAULT 'never'` | `never \| ok \| error` |
| `profile_json` | `TEXT` | 缓存的 Bangumi 用户档案 JSON（昵称/头像/签名/主页） |
| `stats_json` | `TEXT` | 各状态数量、总已看话数、个人均分汇总 JSON |
| `last_error` | `TEXT` | 最近一次同步错误信息（仅后台可见） |
| `synced_at` | `INTEGER` | 最近一次成功同步时间戳 |
| `attempted_at` | `INTEGER` | 最近一次尝试同步时间戳 |
| `updated_at` | `INTEGER NOT NULL` | 更新时间 |

### 4.3 增量迁移 `0010_anime_media_types.sql`（多分类与卷进度扩展）
- 为 `anime_item` 新增 `volumes`（总卷数）与 `vol_status`（已读卷数）两列，并建立复合索引 `idx_anime_item_type_status_updated (subject_type, status, bgm_updated_at DESC)`，支持同页按动画/书籍/三次元快速切换与进度展示。

---

## 5. 领域模块与 API 契约

### 5.1 目录结构
```text
src/server/modules/anime/
├── contracts.ts        # Zod Schema、状态常量、公开/后台 DTO、URL 工具
├── secrets.ts          # AES-256-GCM 加密/解密 Personal Access Token
├── bangumi-client.ts   # Bangumi API v0 HTTP 客户端（分页、超时、UA、数据清洗）
├── service.ts          # createAnimeService(db)：配置、加密 Token、单飞同步、查询与批注覆写
├── service.test.ts     # :memory: SQLite + Mock fetch 集成测试
└── index.ts            # getAnimeService() 单例出口
```

### 5.2 后台 Route Handlers
- `GET /api/admin/anime`：返回 `AnimeAdminOverview`（配置、Token 是否已配置及脱敏提示、同步健康状态、全量已同步条目列表含批注字段）。
- `PUT /api/admin/anime`：保存页面与同步配置，支持更新或清空加密 Access Token；调用 `revalidateAnime()`（同时刷新 `/anime`、`/now`、`/sitemap.xml`）。
- `POST /api/admin/anime/sync`：手动触发立即同步（`assertSameOrigin` + `assertWritable` + `requireAdmin` + `enforceRateLimit(rateLimits.bangumiSync)`）。
- `PATCH /api/admin/anime/items/[subjectId]`：单独更新某部番剧的站内精选批注（`pinned`、`hidden`、`badge`、`customNote`、`customCoverUrl`），不触发整包覆盖、操作丝滑。

---

## 6. 前台 `/anime` 与 `/now` 联动设计

### 6.1 `/anime` 展示结构（纸感书房风格）
1. **页头 + Bangumi 档案条**：`11 / ANIME ARCHIVE`、标题/副标题、Bangumi 头像/昵称/签名/主页外链、同步时间，以及六项等宽统计（在看 / 看过 / 想看 / 全部 / 累计话数 / 个人均分）。
2. **「精选置顶」或「正在追」焦点条**（当存在置顶条目时优先展示精选，突出进度条与推荐徽标）。
3. **筛选工具栏**：
   - 状态分段 Tab（`在看` / `看过` / `想看` / `搁置` / `抛弃`（可选隐藏）/ `全部`，带数量角标）；
   - 排序下拉（最近更新 / 个人评分 / Bangumi 评分 / 首播年份）、高分筛选（`>= 8 分`）与关键词搜索（匹配中文名、日文原名、个人标签）。
4. **竖版 3:4 海报网格**：
   - 海报右上角个人评分徽标、左下角状态/精选徽标、底部进度条（在看/搁置显示 `EP x / y`）；
   - 中文主标题 + 日文原名副标题、年份 / 全站分 / 排名、标签胶囊、个人短评引文（`customNote` 优先于 Bangumi `userComment`）；
   - 点击卡片打开原生 `<dialog>` / 轻量详情弹窗，展示完整简介、完整短评、标签、进度与 Bangumi 外链；列表前端分批「加载更多」（每批 24 部）。

### 6.2 `/now` 页面「正在追番」自动联动
- 在 [`src/app/(site)/now/page.tsx`](/src/app/\(site\)/now/page.tsx) 服务端直接调用 `getAnimeService().getNowWatchingSnippet()`：
  - 若 `config.enabled && config.showOnNowPage` 且本地存在可见的 `watching` 条目（取前 `nowWatchingLimit` 部，默认 4 部），在 `/now` 的分组网格下方自动渲染一个与 `/now` 卡片风格统一的「正在追番 · Watching」展区（缩略竖版封面 + 中文标题 + 话数进度条 + 短评/评分 + 「查看全部番剧 → `/anime`」链接）。
  - 若尚未配置 Bangumi 或当前没有在看条目，则静默不渲染，对 `/now` 零干扰。

---

## 7. 管理后台 `/admin/anime`（三 Tab）

1. **Bangumi 同步**：启用开关、Bangumi 用户名 / UID、Personal Access Token（留空不变 / 一键清除）、同步状态勾选、排除私密收藏开关、自动同步与缓存 TTL、同步健康面板与「立即同步」。
2. **精选与批注**：搜索/按状态筛选已同步番剧，支持行内快捷切换「置顶 / 隐藏」及打开编辑抽屉修改站内短评、徽标与自定义封面。
3. **页面与联动设置**：页面标题、副标题、默认 Tab、各展示开关（个人评分、Bangumi 评分排名、吐槽、抛弃分组、统计栏）以及 `/now` 联动开关与展示数量。

---

## 8. 验证清单

- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`（覆盖 `anime` 模块迁移建表、Bangumi API v0 分页/私密过滤/Token 加密、SWR 单飞锁与错误保留、批注保留合并、`/now` 联动裁剪，以及导航默认升级测试）
- `pnpm build`
