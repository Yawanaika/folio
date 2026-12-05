import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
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
    } finally {
      sqlite.close();
    }
  });
});
