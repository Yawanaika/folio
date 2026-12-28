import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createBooksService } from "@/server/modules/books/service";
import { createGamesService } from "@/server/modules/games/service";
import { createMemosService } from "@/server/modules/memos/service";
import { createPortabilityService } from "@/server/modules/portability/service";
import { createPostInput } from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";
import { createSearchService } from "@/server/modules/search/service";
import { createSeriesService } from "@/server/modules/series/service";
import { createTaxonomyService } from "@/server/modules/taxonomy/service";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("Epic 1B cross-module parity", () => {
  it("searches books and series via searchService", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const books = createBooksService(db);
      books.create({
        title: "设计数据密集型应用",
        author: "Martin Kleppmann",
        isbn: "",
        cover: "",
        status: "reading",
        rating: 5,
        progress: "60%",
        category: "计算机",
        review: "分布式存储圣经",
        quote: "",
        noteSlug: "ddia-reading-notes",
        externalUrl: "",
        startedAt: "",
        finishedAt: "",
        isPinned: false,
        isVisible: true,
        sortOrder: 0,
      });

      const seriesSvc = createSeriesService(db);
      seriesSvc.create({
        title: "SQLite 单体架构手记",
        slug: "sqlite-monolith",
        description: "单进程持久化实战专栏",
        cover: "",
        sortOrder: 0,
        isVisible: true,
      });

      const search = createSearchService(sqlite);
      const bookHits = search.search({ q: "数据密集型", kind: "book", limit: 10 });
      expect(bookHits.items).toHaveLength(1);
      expect(bookHits.items[0]?.kind).toBe("book");
      expect(bookHits.items[0]?.url).toBe("/books");

      const seriesHits = search.search({
        q: "单体架构",
        kind: "series",
        limit: 10,
      });
      expect(seriesHits.items).toHaveLength(1);
      expect(seriesHits.items[0]?.kind).toBe("series");
      expect(seriesHits.items[0]?.url).toBe("/series/sqlite-monolith");

      const allHits = search.search({ q: "SQLite", limit: 10 });
      expect(allHits.items.some((h) => h.kind === "series")).toBe(true);

      const linked = books.listPublicByNoteSlug("ddia-reading-notes");
      expect(linked).toHaveLength(1);
      expect(linked[0]?.title).toBe("设计数据密集型应用");
    } finally {
      sqlite.close();
    }
  });

  it("round-trips series, seriesOrder, visibility, and accessHint safely in markdown portability", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const seriesSvc = createSeriesService(db);
      const s = seriesSvc.create({
        title: "分布式系统专栏",
        slug: "distributed-systems",
        description: "",
        cover: "",
        sortOrder: 0,
        isVisible: true,
      });

      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "受限专栏章节",
          slug: "locked-chapter",
          content: "正文内容",
          status: "published",
          seriesId: s.id,
          seriesOrder: 3,
          visibility: "password",
          accessPassword: "top-secret-password",
          accessHint: "测试暗号提示",
        }),
      );

      const portability = createPortabilityService(db);
      const exported = portability.exportMarkdownArchive();
      expect(exported.count).toBe(1);

      // Import into a fresh database: password-locked post must NEVER be imported as public/published
      const sqlite2 = openDatabase(":memory:");
      runMigrations(sqlite2);
      const db2 = createDb(sqlite2);
      try {
        const portability2 = createPortabilityService(db2);
        const imported = portability2.importMarkdown({
          conflictStrategy: "duplicate",
          files: [
            {
              filename: "posts/locked-chapter.md",
              content: [
                "---",
                "title: 受限专栏章节",
                "slug: locked-chapter",
                "kind: post",
                "status: published",
                "series: distributed-systems",
                "seriesOrder: 3",
                "visibility: password",
                "accessHint: 测试暗号提示",
                "---",
                "",
                "正文内容",
              ].join("\n"),
            },
          ],
        });
        expect(imported.created).toBe(1);
        const posts2 = createPostsService(db2);
        const list2 = posts2.listAdmin({ page: 1, size: 10 });
        const item = list2.items[0]!;
        expect(item.series?.slug).toBe("distributed-systems");
        expect(item.seriesOrder).toBe(3);
        expect(item.accessHint).toBe("测试暗号提示");
        // Safety guarantee: never exposed publicly when imported without password
        expect(item.status).toBe("draft");
        expect(item.visibility).toBe("auth");
      } finally {
        sqlite2.close();
      }
    } finally {
      sqlite.close();
    }
  });

  it("aligns feed.json and rss.xml filters (?kind=memo, ?tag, ?category, ?series) with /memos/[id] permalinks", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const taxonomy = createTaxonomyService(db);
      const cat = taxonomy.createCategory({
        name: "工程",
        slug: "engineering",
        description: "",
        sortOrder: 0,
      });
      const seriesSvc = createSeriesService(db);
      const ser = seriesSvc.create({
        title: "内核手记",
        slug: "kernel-notes",
        description: "",
        cover: "",
        sortOrder: 0,
        isVisible: true,
      });
      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "工程专栏第一篇",
          slug: "eng-series-1",
          content: "工程正文",
          status: "published",
          categoryId: cat.id,
          seriesId: ser.id,
          tags: ["sqlite"],
        }),
      );
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "生活随笔",
          slug: "life-essay",
          content: "随笔正文",
          status: "published",
          tags: ["life"],
        }),
      );

      const memos = createMemosService(db);
      const m1 = memos.create({
        content: "今天写了 **Markdown** 碎碎念 #折腾",
        images: [],
        tags: "折腾",
        mood: "",
        isPinned: false,
        isPublic: true,
        visibility: "public",
      });

      vi.resetModules();
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });

      const rssMod = await import("@/app/rss.xml/route");
      const jsonMod = await import("@/app/feed.json/route");

      const rssSeries = await rssMod.GET(
        new Request("https://blog.example.com/rss.xml?series=kernel-notes"),
      );
      const rssSeriesXml = await rssSeries.text();
      expect(rssSeriesXml).toContain("工程专栏第一篇");
      expect(rssSeriesXml).not.toContain("生活随笔");

      const jsonMemo = await jsonMod.GET(
        new Request("https://blog.example.com/feed.json?kind=memo&tag=折腾"),
      );
      const jsonBody = (await jsonMemo.json()) as {
        items: Array<{ url: string; content_html: string }>;
      };
      expect(jsonBody.items).toHaveLength(1);
      expect(jsonBody.items[0]?.url).toContain(`/memos/${m1.id}`);
      expect(jsonBody.items[0]?.content_html).toContain("<strong>Markdown</strong>");

      const games = createGamesService(db);
      games.saveConfig({
        games: [
          {
            id: "wf-1",
            title: "Warframe",
            platformGroup: "pc",
            platformLabel: "PC",
            status: "playing",
            region: "国际服",
            progress: "MR 30",
            hoursPlayed: "1200h",
            badges: ["日常"],
            rating: 5,
            coverUrl: "",
            note: "虚空裂缝日常",
            url: "",
            pinned: true,
            visible: true,
          },
        ],
      });
      const snippet = games.getNowPlayingSnippet(4);
      expect(snippet.items).toHaveLength(1);
      expect(snippet.items[0]?.title).toBe("Warframe");
    } finally {
      sqlite.close();
    }
  });
});
