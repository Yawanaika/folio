# Now 页面游戏资料后端聚合方案（Warframe / FGO / 碧蓝航线）

> **目标**：在 `/now` 页面新增游戏动态/档案展示区，覆盖 **Warframe（星际战甲）**、**FGO（Fate/Grand Order）**、**碧蓝航线（Azur Lane）** 三款游戏。所有外部数据源请求均在 **Folio 服务端**完成，并配合本地 SQLite 持久化缓存 + 内存 TTL，**绝不向前端暴露任何上游接口地址、凭证、账号内部 ID 或直连请求**。
>
> **状态**：已实施归档（对应 `/now` 与 `/games` 聚合模块 `src/server/modules/now/`、`src/server/modules/games/`；现行架构见 [`docs/architecture.md`](./architecture.md)）。

---

## 1. 三款游戏数据生态调研结论（关键现实约束）

在动手前，必须明确三款游戏各自**能自动拉取什么**、**哪些官方并未开放公开 API**：

| 游戏 | 公开世界/活动/资料库 API | 个人玩家档案 API | 现状与风险评估 |
| :--- | :--- | :--- | :--- |
| **Warframe** | **非常完善**：<br>1. `https://api.warframestat.us/pc/`（世界状态：平原昼夜、突击、警报、虚空裂缝、执刑官猎杀、虚空商人倒计时、活动等，支持 `?language=zh`）<br>2. 官方 WorldState：`https://content.warframe.com/dynamic/worldState.php` | **半公开（高风控）**：<br>- `api.warframe.com/cdn/getProfileViewingData.php?playerId=<hex_id>` 可返回段位（MR）、装备进度、星图完成度、总游戏时长等；**但 DE 限流极严，高频自动化调用会被封 IP**。<br>- 若走 Steam 游玩，**Steam Web API**（`IPlayerService/GetOwnedGames` + `ISteamUserStats/GetPlayerAchievements`）可稳定安全拉取总时长、近两周时长、成就进度。 | 非常适合**后端定时/长缓存拉取**：世界状态可 10–15 分钟缓存；个人档案若用 `getProfileViewingData.php` 必须严格限频（如每 12–24 小时最多拉 1 次，或后台手动点「立即同步」刷新快照），叠加 Steam API 零风控。 |
| **FGO** | **非常完善**：<br>1. **Atlas Academy API**（`https://api.atlasacademy.io`）：官方解包级 REST API，免鉴权，覆盖 **JP / NA / CN（B服）/ TW** 数据，支持精确查询从者（Servant）、立绘/头像、职阶、宝具、礼装、当期活动（`/export/JP/nice_event.json` 等）。<br>2. **Mooncell / BWiki**（MediaWiki API）：中文活动公告、卡池与从者资料。 | **无官方公开个人 API**：<br>Lasengle / Bilibili 均未开放按 UID 查询个人御主等级、助战栏或持有从者的公开 Web API（客户端流量全程加密）。 | **推荐混合模式（后端静态个人配置 + Atlas Academy 实时资料补全）**：你在后台填好自己的区服、御主名、UID（展示用）、推/满绊/满配从者 ID 列表、当前主线进度；后端自动从 Atlas Academy 拉取这些从者的高清头像/卡面、中文/日文名、职阶、星级，并同步当期活动倒计时，持久化到本地 SQLite。 |
| **碧蓝航线** | **社区生态完善**：<br>1. **BWiki（碧蓝航线维基）MediaWiki API**（`https://wiki.biligame.com/blhx/api.php`）：中文国服最新活动、舰船资料、头像/立绘、维护公告。<br>2. **Azur Lane EN Wiki**（`https://azurlane.koumakan.jp/w/api.php`）或 GitHub 数据仓库（如 `AzurAPI` / `Fernando2603/AzurLane` JSON）。 | **无官方公开个人 API**：<br>蛮啾/B站/Yostar 均未开放按 UID 查询指挥官等级、收藏率、誓约/秘书舰的公开接口。 | **推荐混合模式（后端个人档案 + Wiki API 自动补全舰船与活动）**：后台填写指挥官名、港区/服务器、收藏率、等级、誓约/常驻秘书舰名称（或从本地导出的 JSON 如 Maa/AzurLaneWorkbook 导入）；后端调用 BWiki / Wiki API 自动补全舰船立绘、稀有度、阵营、舰种以及当前版本活动资讯，缓存在 SQLite。 |

---

## 2. 总体架构设计（前端零暴露原则）

```mermaid
flowchart TB
    Browser["浏览器访问 /now"] -->|"SSR 直出 HTML (零外部 API 请求)"| NowPage["app/(site)/now/page.tsx"]
    NowPage -->|"Server Component 直接调用"| GameSvc["server/modules/now-games/service.ts"]
    GameSvc -->|"仅读本地快照 (毫秒级)"| SQLite[("SQLite: game_profile + game_snapshot")]

    subgraph ServerOnly["仅服务端执行 (前端完全不可见)"]
        AdminUI["后台 /admin/now 游戏配置面板"] -->|"POST /api/admin/now/games/sync"| SyncSvc["同步编排器 (限流 + 超时 + SSRF 校验)"]
        SyncSvc -->|"Adapter 1 (Warframe)"| WF["WarframeStat / Steam / DE Profile (长缓存)"]
        SyncSvc -->|"Adapter 2 (FGO)"| FGO["Atlas Academy API (从者/活动)"]
        SyncSvc -->|"Adapter 3 (碧蓝航线)"| AL["BWiki / AzurAPI (舰船/活动)"]
        SyncSvc -->|"图片可选转存图床 / 本站 /m/* 代理"| ImgProxy["站内媒体代理"]
        SyncSvc -->|"写入结构化快照"| SQLite
    end
```

### 核心隔离保障（杜绝暴露后端请求）
1. **SSR 直出，零客户端外部 fetch**：`/now` 页面本身就是 Next.js Server Component（见 `src/app/(site)/now/page.tsx`），直接从服务端 `NowGamesService` 读取 **SQLite 中已缓存的快照数据**渲染成 HTML；浏览器 Network 面板里看不到任何第三方游戏域名请求。
2. **绝不下发敏感配置**：
   - Warframe 的 `playerId`（十六进制内部 ID）、Steam API Key、任何 Cookie/Token 均加密或仅存放在服务端 `site_setting` / `game_profile` 私有列；
   - 输出给前台的 DTO（`PublicGameCardDto`）严格经过 Zod 白名单裁剪，只包含展示字段（游戏名、区服、公开昵称、段位/等级、精选角色/战甲、当前状态/活动、最后同步时间）。
3. **资源防外链泄露（可选联动方案 5）**：外部拉取的从者/舰船头像或封面图，同步时可通过服务端下载转存到图床并走 `/m/*` 同域代理（或在服务端做短期缓存代理），确保浏览器连第三方图床/Wiki 图片域名都不会直接请求。
4. **故障隔离与零阻塞渲染**：
   - `/now` 页面**绝不在页面请求链路里同步等待外部游戏 API**（防止上游超时拖慢首页/Now 页）；
   - 采用 **SWR（Stale-While-Revalidate）+ 后台手动同步 + 定时轻量刷新** 策略：
     - 前台永远立即返回 SQLite 快照；
     - 超过 TTL 时由服务端异步后台刷新（带单飞锁 `inFlight` 防并发打爆上游）；
     - 上游报错/超时时保留上次有效快照，后台记录 `lastError` 供管理员排查，前台完全无感。

---

## 3. 三款游戏建议展示卡片设计

### 3.1 Warframe（星际战甲）卡片
- **个人档案区**：
  - 平台与区服（如 PC / 国际服）、游戏内昵称（可选隐藏）、段位（MR / 传奇段位）、总游戏时长（来自 Steam API 或手动/同步快照）、常用战甲/武器展示、星图/钢铁之路进度。
- **实时世界状态摘要（可选开关，15 分钟 TTL）**：
  - 地球夜灵平野 / 金星奥布山谷 / 火卫二魔胎之境 昼夜倒计时；
  - 虚空商人（Baro Ki'Teer）状态 / 当日突击与执刑官猎杀简报。

### 3.2 FGO（Fate/Grand Order）卡片
- **御主档案区**：
  - 区服（日服 JP / 国服 B服 / 美服 NA）、御主名、好友代码（可选展示，方便访客加好友）、御主等级、主线进度（如「奏章 III」）。
- **本命 / 助战展示区（后端自动拉取 Atlas Academy 资料）**：
  - 你只需在后台输入几个从者编号（如 `collectionNo` 或 ID，例如摩根、阿尔托莉雅·卡斯特、奥伯龙），后端自动从 Atlas Academy 拉取并缓存其**官方立绘头像、职阶图标、稀有度、全名**，叠加你标注的练度（如 `Lv.120 · 5宝 · 绊15`）。
- **当期活动栏（可选开关，6 小时 TTL）**：
  - 后端从 Atlas Academy 拉取对应区服当前进行中的活动名称与结束倒计时。

### 3.3 碧蓝航线（Azur Lane）卡片
- **指挥官档案区**：
  - 服务器（如 B服 · 某某港区 / 日服 / 国际服）、指挥官昵称、指挥官等级、图鉴收藏率（如 `96.4%`）、誓约数量、大舰队/演习备注。
- **秘书舰 / 誓约舰船展示（后端自动拉取 BWiki / Wiki 数据）**：
  - 后台填写 3–6 位常驻秘书舰或本命舰船名称，后端从 BWiki MediaWiki API 自动抓取并缓存其**头像/Q版/立绘、稀有度（UR/SSR）、阵营、舰种**，叠加自定义备注（如 `Lv.125 · 誓约`）。
- **版本/活动速览（可选开关，6 小时 TTL）**：
  - 后端从 BWiki 抓取当前活动标题与时间区间。

---

## 4. 数据库与模块架构设计

### 4.1 数据库表（新迁移 SQL）

沿用 Folio `snake_case` 表结构与 `camelCase` DTO 约定，新增两张表（或挂在 `now_game` 模块下）：

- **`game_profile`**（每款游戏 1 条配置，支持未来平滑扩展 Steam / Genshin / Arknights 等）：
  - `id`, `game_key`（`warframe | fgo | azurlane`，唯一索引）
  - `enabled`（INTEGER 0/1）, `sort_order`
  - `region`（区服标签）, `display_name`（展示名）, `friend_code`（可选公开好友码）
  - `manual_stats_json`（个人手工/导入补充字段：等级、主线进度、推角色练度、备注等）
  - `connector_config_enc`（AES-256-GCM 加密存储敏感对接参数，如 Steam API Key、Warframe 内部 `playerId`）
  - `sync_interval_minutes`（最小同步间隔，Warframe Profile 强制 >= 720 分钟防封）
  - `updated_at`
- **`game_snapshot`**（后端抓取并归一化后的公开只读快照）：
  - `id`, `game_key`（UNIQUE）
  - `payload_json`（经 Zod 校验的标准化展示 JSON，不含任何上游 URL 或密钥）
  - `status`（`ok | stale | error`）, `last_error`（仅后台可见）
  - `synced_at`, `expires_at`

### 4.2 领域模块与接口

```text
src/server/modules/now-games/
├── contracts.ts              # GameKey、各游戏配置与快照 Zod Schema
├── providers/
│   ├── warframe.ts           # WarframeStat API + 可选 Steam API + 限频 Profile
│   ├── fgo.ts                # Atlas Academy API（从者头像/职阶 + 当期活动）
│   └── azurlane.ts           # BWiki MediaWiki API（舰船资料 + 活动）
├── service.ts                # 读快照（前台用）、保存配置、单飞限流同步
├── service.test.ts           # Mock fetch 单元测试 + SQLite 快照持久化测试
└── index.ts
```

- **前台读取**：`src/app/(site)/now/page.tsx` 直接调用 `getNowGamesService().listPublicSnapshots()`（零 HTTP 请求，零暴露上游）。
- **后台管理 API**：
  - `GET /api/admin/now/games`：查看配置与同步健康状态（密钥脱敏）；
  - `PUT /api/admin/now/games/[gameKey]`：更新配置与展示项；
  - `POST /api/admin/now/games/[gameKey]/sync`：管理员手动触发立即同步（带限流保护）。

---

## 5. 待确认事项

确认以下 4 点后即可进入实现阶段：
1. **Warframe 数据源选择**：
   - 你是 **Steam PC** 游玩还是独立启动器/主机？
   - 希望展示哪些信息：「世界状态（平原/裂缝/奸商）」+「个人游戏时长/段位/常用战甲」？个人档案是走 **Steam Web API + 手动补充**（零封号风险），还是启用 **DE `getProfileViewingData.php`（每日仅同步 1 次 / 手动点同步）**？
2. **FGO 区服与展示重点**：
   - 你玩的是 **国服（B服）**、**日服（JP）** 还是 **美服（NA）**？
   - 是否需要「当期活动倒计时 + 本命/助战从者卡片（自动拉立绘与职阶）」？
3. **碧蓝航线区服与展示重点**：
   - 你玩的是 **国服（B服）**、**日服** 还是 **国际服**？
   - 秘书舰/本命舰船展示是否接受「后台填写舰船名/收藏率 + 后端自动从 BWiki 拉取立绘与当期活动」？
4. **图片代理策略**：外部 API 返回的从者/舰船/战甲图片，是否希望统一由服务端拉取转存到图床并走 `/m/*`（与方案 5 一致），实现 100% 站内同域无外链请求？
