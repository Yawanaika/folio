import fs from "node:fs";
import path from "node:path";
import { createDb } from "../src/server/db/client";
import { runMigrations } from "../src/server/db/migrate";
import { openDatabase } from "../src/server/db/open";
import { createPostsService } from "../src/server/modules/posts/service";
import { createProjectsService } from "../src/server/modules/projects/service";
import { createSettingsService } from "../src/server/modules/settings/service";
import { createTaxonomyService } from "../src/server/modules/taxonomy/service";

function main() {
  const dbPath = path.resolve(process.env.DATABASE_PATH || "./data/folio.db");
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const sqlite = openDatabase(dbPath);
  try {
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const settings = createSettingsService(db);
    const taxonomy = createTaxonomyService(db);
    const posts = createPostsService(db);
    const projects = createProjectsService(db);

    settings.upsertMany({
      settings: {
        "site.title": "Folio",
        "site.subtitle": "一间安静的纸感书房：收录长周期工程笔记、阅读札记与持续生长的数字花园。",
        "site.author": "书房主人",
        "site.language": "zh-CN",
      },
    });

    const ensureCategory = (name: string, slug: string, description: string, sortOrder: number) => {
      const existing = taxonomy.getCategoryBySlug(slug);
      if (existing) return existing;
      return taxonomy.createCategory({ name, slug, description, sortOrder });
    };

    const catEng = ensureCategory("工程札记", "engineering", "软件架构、数据库与系统设计实践", 1);
    const catDesign = ensureCategory("排版与书房", "typography", "出版美学、界面克制感与阅读体验", 2);
    const catReading = ensureCategory("阅读摘录", "reading", "长周期书籍笔记与观念梳理", 3);

    const ensurePost = (input: Parameters<typeof posts.create>[0]) => {
      const existing = posts.getPublicBySlug(input.slug);
      if (existing) return existing;
      return posts.create(input);
    };

    // Garden notes first so essays can link to them cleanly
    ensurePost({
      kind: "note",
      maturity: "evergreen",
      title: "SQLite WAL 模式与单进程并发边界",
      slug: "sqlite-wal-notes",
      summary: "记录在单实例 TypeScript Web 应用中使用 WAL、busy_timeout 与在线热备的关键参数。",
      content: [
        "## 为什么个人站点适合 SQLite WAL",
        "",
        "在单博主、读多写少的场景下，独立数据库进程往往带来额外的内存占用与运维心智。开启 `PRAGMA journal_mode = WAL` 后，读请求不再阻塞写事务，单文件备份也变得清晰可控。",
        "",
        "### 必须坚持的三条底线",
        "",
        "1. 每次打开连接都必须显式执行 `PRAGMA foreign_keys = ON`。",
        "2. 严禁在应用运行时用 `cp` 直接拷贝 `.db` 文件，应通过 `better-sqlite3` 的 `.backup()` API 热备。",
        "3. SQLite 文件必须放在本地 SSD 或持久卷，不能挂在 NFS 上。",
      ].join("\n"),
      cover: "",
      categoryId: catEng.id,
      tags: ["SQLite", "架构"],
      status: "published",
      isPinned: false,
      publishedAt: "2026-11-18T09:00:00.000Z",
    });

    ensurePost({
      kind: "note",
      maturity: "budding",
      title: "中文全文检索为什么选 FTS5 Trigram",
      slug: "fts5-trigram-cjk",
      summary: "相比默认的 unicode61 分词器，trigram 能让中英文混排子串无需外置分词插件即开即用。",
      content: [
        "## 无外置分词器的务实解法",
        "",
        "SQLite 内置的 `unicode61` 依赖空格切词，面对中文段落几乎失效。改用 `tokenize = 'trigram'` 后，任何 3 个字符以上的中文或英文片段都可以直接走倒排索引命中。",
        "",
        "对于 1 到 2 个汉字的短查询，在服务层优雅降级为参数化 `LIKE` 即可，配合 [[sqlite-wal-notes|SQLite WAL]] 能把全站搜索延迟压在毫秒级。",
      ].join("\n"),
      cover: "",
      categoryId: catEng.id,
      tags: ["SQLite", "搜索"],
      status: "published",
      isPinned: false,
      publishedAt: "2026-11-24T14:30:00.000Z",
    });

    ensurePost({
      kind: "note",
      maturity: "seedling",
      title: "克制的纸感版面：留白与 64ch 行宽",
      slug: "paper-typography-measure",
      summary: "屏幕阅读的疲劳感往往来自过宽的行长、纯黑文字和闪烁的卡片装饰。",
      content: [
        "## 把网页当成一页纸来排",
        "",
        "- 正文宽度控制在 `60ch–65ch`，视线折返最轻松。",
        "- 用棉纸暖底 `#F6F3EC` 替代刺眼纯白，用松烟墨 `#1E1C19` 替代纯黑 `#000000`。",
        "- 去掉无意义的边框盒子和重阴影，用细横线、双线和疏朗的段间距建立阅读节奏。",
      ].join("\n"),
      cover: "",
      categoryId: catDesign.id,
      tags: ["排版", "设计"],
      status: "published",
      isPinned: false,
      publishedAt: "2026-12-01T11:20:00.000Z",
    });

    // Essays
    ensurePost({
      kind: "post",
      maturity: null,
      title: "重回单进程：用 TypeScript 与 SQLite 搭建一座个人书房",
      slug: "building-folio-monolith",
      summary: "剥离过度设计的微服务与外部中间件，探讨如何用一个 Node 进程、一份 SQLite 文件和清晰的模块边界，做出既快又易于长期维护的个人博客与数字花园。",
      content: [
        "## 为什么选择做减法",
        "",
        "过去几年，个人博客的复杂度常常被无意间推高：前端一套框架、后端一套语言、数据库独立部署、搜索再挂一层独立引擎。真正用来写作的时间，反倒被花在了升级依赖和排查反代上。",
        "",
        "在构建 Folio 时，我定下了三个朴素的边界：",
        "",
        "- **单语言**：页面、接口、迁移脚本和测试全部使用严格模式 TypeScript。",
        "- **单进程**：Next.js App Router 同时承载公开阅读页、管理后台与 API。",
        "- **单文件数据库**：基于 [[sqlite-wal-notes|SQLite WAL 模式]]，再配合 [[fts5-trigram-cjk|FTS5 Trigram 全文检索]] 覆盖站内搜索。",
        "",
        "## 架构与视觉彻底解耦",
        "",
        "服务端只负责交付干净的领域模型、经过白名单清洗的安全 HTML、目录索引与双向链接；视觉样式完全隔离在各自的路由组里。这意味着今天它是一间 [[paper-typography-measure|纸感书房]]，未来即便想换成另一种版面，数据层与后台都无需返工。",
        "",
        "> 好的个人工具应该像一本装帧结实的笔记本：打开就能写，十年后翻开依然清晰。",
        "",
        "## 代码示例：延迟初始化连接",
        "",
        "```ts",
        "export function getSqlite(): Database.Database {",
        "  if (!sqliteInstance) sqliteInstance = openDatabase(env.DATABASE_PATH);",
        "  return sqliteInstance;",
        "}",
        "```",
      ].join("\n"),
      cover: "",
      categoryId: catEng.id,
      tags: ["TypeScript", "SQLite", "架构"],
      status: "published",
      isPinned: true,
      publishedAt: "2026-12-04T10:00:00.000Z",
    });

    ensurePost({
      kind: "post",
      maturity: null,
      title: "从时间流到知识网：数字花园的写作节奏",
      slug: "from-feed-to-garden",
      summary: "传统博客按时间倒序沉没旧文，而数字花园允许尚未定稿的思考以萌芽、成长、常青的状态持续演进，并通过双向链接彼此呼应。",
      content: [
        "## 两种写作姿态",
        "",
        "并非所有想法都值得等到万事俱备才按下发布键。把「长文」与「笔记」区分开来，可以极大降低表达的心理门槛：",
        "",
        "1. **文章**像是装订好的册子，结构完整、面向读者。",
        "2. **花园笔记**更像书桌上的卡片，随时增补、修订，通过 `[[slug]]` 与其他卡片自然连接。",
        "",
        "当你在两篇不同年份的笔记之间发现意料之外的反向链接时，个人站点才真正开始替你保存思考的复利。关于这套版面的排印取舍，可以参考 [[paper-typography-measure|克制的纸感版面]]。",
      ].join("\n"),
      cover: "",
      categoryId: catReading.id,
      tags: ["数字花园", "写作"],
      status: "published",
      isPinned: false,
      publishedAt: "2026-11-28T16:00:00.000Z",
    });

    ensurePost({
      kind: "post",
      maturity: null,
      title: "杂志排版的克制感：为什么我们去掉了所有装饰胶囊",
      slug: "restraint-in-editorial-design",
      summary: "回顾纸质期刊与书籍装帧的版面语言：如何只凭字号比例、细线分隔与留白建立秩序，让内容自己站到舞台中央。",
      content: [
        "## 纸面上的秩序感",
        "",
        "翻开一本印刷精良的月刊，你几乎看不到被粗边框和阴影层层包裹的「卡片」，也很少见到标题上方堆满彩色小胶囊。杂志依靠的是**清晰的栏格、克制的衬线层级，以及果断的留白**。",
        "",
        "在屏幕端复刻这种气质，最有效的方法往往不是增加动效，而是不断做减法：把正文行宽收紧，让双线与细点线承担起分隔职责，只保留一抹朱砂印红作为视觉锚点。",
      ].join("\n"),
      cover: "",
      categoryId: catDesign.id,
      tags: ["排版", "设计"],
      status: "published",
      isPinned: false,
      publishedAt: "2026-11-20T13:15:00.000Z",
    });

    ensurePost({
      kind: "page",
      maturity: null,
      title: "关于这间书房",
      slug: "about",
      summary: "关于 Folio 与写作本身。",
      content: [
        "欢迎来到这间安静的数字书房。",
        "",
        "这里以极简纸感排版呈现个人写作，左侧「文章」用于刊载完整成篇的思考，右侧「数字花园」用来照料仍在生长的笔记与双向链接。",
        "",
        "整座站点由全栈 TypeScript、Next.js App Router 与单文件 SQLite 驱动，图片托管于自建 CloudFlare-ImgBed 图床。",
      ].join("\n"),
      cover: "",
      categoryId: null,
      tags: [],
      status: "published",
      isPinned: false,
      publishedAt: "2026-11-10T08:00:00.000Z",
    });

    if (projects.listAdmin().length === 0) {
      projects.create({
        title: "Folio 纸感书房",
        slug: "folio-study",
        tagline: "基于 Next.js 与 SQLite 的单进程个人博客与数字花园",
        description:
          "以杂志排版与纸感书房为设计核心，内置 FTS5 中文全文检索、双链笔记、照片墙、书房音乐与自建图床代理。",
        cover: "",
        repoUrl: "https://github.com/example/folio",
        demoUrl: "https://folio.example.com",
        techStack: "TypeScript, Next.js, SQLite, Drizzle ORM",
        status: "active",
        period: "2026",
        isFeatured: true,
        sortOrder: 1,
        isVisible: true,
      });

      projects.create({
        title: "SQLite WAL Snapshot",
        slug: "sqlite-wal-snapshot",
        tagline: "零停机 SQLite 在线热备与 SHA-256 校验小工具",
        description:
          "基于 better-sqlite3 在线备份 API，支持按保留份数自动修剪与恢复前完整性校验。",
        cover: "",
        repoUrl: "https://github.com/example/sqlite-wal-snapshot",
        demoUrl: "",
        techStack: "TypeScript, Node.js, SQLite",
        status: "maintaining",
        period: "2025 — 2026",
        isFeatured: false,
        sortOrder: 2,
        isVisible: true,
      });
    }

    console.log(`Seeded editorial demo content into ${dbPath}`);
  } finally {
    sqlite.close();
  }
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
