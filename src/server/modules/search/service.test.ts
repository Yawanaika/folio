import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { siteSetting } from "@/server/db/schema";
import { createPostsService } from "@/server/modules/posts";
import { createSearchService } from "./service";

describe("search service (FTS5 trigram + LIKE fallback)", () => {
  it("searches CJK/Latin via FTS5, falls back to LIKE for <3 chars, and hides drafts", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const posts = createPostsService(createDb(sqlite));
      const search = createSearchService(sqlite);

      posts.create({
        kind: "post",
        maturity: null,
        title: "数字花园架构实践",
        summary: "使用 SQLite FTS5 实现中文全文搜索",
        content: "TypeScript 单体博客的极简方案。",
        cover: "",
        slug: "garden-search-practice",
        tags: [],
        status: "published",
        isPinned: false,
      });

      posts.create({
        kind: "post",
        maturity: null,
        title: "数字花园草稿（未发布）",
        summary: "",
        content: "不应该被公开搜索到。",
        cover: "",
        slug: "garden-draft",
        tags: [],
        status: "draft",
        isPinned: false,
      });

      const ftsHit = search.search({ q: "数字花园", limit: 10 });
      expect(ftsHit.strategy).toBe("fts5");
      expect(ftsHit.total).toBe(1);
      expect(ftsHit.items[0]?.slug).toBe("garden-search-practice");

      const shortHit = search.search({ q: "花园", limit: 10 });
      expect(shortHit.strategy).toBe("like");
      expect(shortHit.total).toBe(1);
      expect(shortHit.items[0]?.slug).toBe("garden-search-practice");

      posts.create({
        kind: "note",
        maturity: "seedling",
        title: "数字花园补充记录",
        summary: "",
        content: "统一归入文章搜索验证。",
        cover: "",
        slug: "garden-note-entry",
        tags: [],
        status: "published",
        isPinned: false,
      });

      const unifiedHit = search.search({
        q: "数字花园",
        kind: "article",
        limit: 10,
      });
      expect(unifiedHit.total).toBe(2);
      expect(unifiedHit.items.map((item) => item.slug).sort()).toEqual([
        "garden-note-entry",
        "garden-search-practice",
      ]);
    } finally {
      sqlite.close();
    }
  });

  it("strips markdown/wikilinks, escapes HTML, and wraps matches in <mark>", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const posts = createPostsService(createDb(sqlite));
      const search = createSearchService(sqlite);

      posts.create({
        kind: "post",
        maturity: null,
        title: "SQLite 摘录清洗测试",
        summary: "",
        content:
          "## 小节标题\n\n参考 [[sqlite-wal-notes|SQLite WAL 模式]] 与 <script>alert(1)</script> 安全说明。",
        cover: "",
        slug: "snippet-clean-test",
        tags: [],
        status: "published",
        isPinned: false,
      });

      const res = search.search({ q: "SQLite", limit: 10 });
      const snippet = res.items[0]?.snippet ?? "";
      expect(snippet).toContain("<mark>SQLite</mark>");
      expect(snippet).not.toContain("[[");
      expect(snippet).not.toContain("sqlite-wal-notes|");
      expect(snippet).not.toContain("##");
      expect(snippet).not.toContain("<script>");
      expect(snippet).toContain("&lt;script&gt;");
    } finally {
      sqlite.close();
    }
  });

  it("handles NUL bytes without 500 and AND-matches multi-word queries with short tokens", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const posts = createPostsService(createDb(sqlite));
      const search = createSearchService(sqlite);

      posts.create({
        kind: "post",
        maturity: null,
        title: "Go 并发实战",
        summary: "",
        content: "这篇 tutorial 介绍了 Go 语言的并发模式。",
        cover: "",
        slug: "go-concurrency-tutorial",
        tags: [],
        status: "published",
        isPinned: false,
      });

      expect(() => search.search({ q: "abc\u0000def", limit: 10 })).not.toThrow();

      const multiWord = search.search({ q: "Go tutorial", limit: 10 });
      expect(multiWord.total).toBe(1);
      expect(multiWord.items[0]?.slug).toBe("go-concurrency-tutorial");
    } finally {
      sqlite.close();
    }
  });

  it("searches Steam cache (private.gamesSteamCache) and custom site.games records", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const search = createSearchService(sqlite);

      db.insert(siteSetting)
        .values([
          {
            key: "private.gamesSteamCache",
            valueJson: {
              snapshot: {
                recentGames: [
                  {
                    appId: 367520,
                    name: "Hollow Knight",
                    playtimeForeverMinutes: 3600,
                  },
                ],
              },
            },
          },
          {
            key: "site.games",
            valueJson: {
              games: [
                {
                  id: "zelda-totk",
                  title: "塞尔达传说：王国之泪",
                  platformLabel: "Nintendo Switch",
                  note: "旷野探索神作",
                  visible: true,
                },
              ],
            },
          },
        ])
        .run();

      const steamHit = search.search({ q: "Hollow", kind: "game", limit: 10 });
      expect(steamHit.total).toBe(1);
      expect(steamHit.items[0]?.title).toBe("Hollow Knight");
      expect(steamHit.items[0]?.summary).toContain("60.0");

      const customHit = search.search({ q: "王国之泪", kind: "game", limit: 10 });
      expect(customHit.total).toBe(1);
      expect(customHit.items[0]?.title).toBe("塞尔达传说：王国之泪");
      expect(customHit.items[0]?.summary).toContain("Nintendo Switch");
    } finally {
      sqlite.close();
    }
  });
});
