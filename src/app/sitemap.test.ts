import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createPostInput } from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";
import { createSeriesInput } from "@/server/modules/series/contracts";
import { createSeriesService } from "@/server/modules/series/service";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("sitemap()", () => {
  it("includes new routes and visible series while excluding locked pages/posts and reserved slugs", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);

    try {
      const posts = createPostsService(db);
      const series = createSeriesService(db);

      series.create(
        createSeriesInput.parse({
          title: "深入浅出 SQLite",
          slug: "sqlite-deep-dive",
          description: "专栏说明",
          isVisible: true,
        }),
      );
      series.create(
        createSeriesInput.parse({
          title: "隐藏专栏",
          slug: "hidden-series",
          description: "",
          isVisible: false,
        }),
      );

      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "公开文章",
          slug: "public-post",
          content: "公开内容",
          status: "published",
          visibility: "public",
        }),
      );
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "暗号文章",
          slug: "secret-post",
          content: "加密内容",
          status: "published",
          visibility: "password",
          accessPassword: "pw123",
        }),
      );
      posts.create(
        createPostInput.parse({
          kind: "page",
          title: "公开独立页",
          slug: "colophon",
          content: "站点说明",
          status: "published",
          visibility: "public",
        }),
      );
      posts.create(
        createPostInput.parse({
          kind: "page",
          title: "暗号独立页",
          slug: "secret-page",
          content: "加密页内容",
          status: "published",
          visibility: "password",
          accessPassword: "pw123",
        }),
      );
      // Creating a standalone page with a reserved route slug is rejected at write time,
      // and legacy conflicting rows in SQLite must still be excluded from sitemap output.
      expect(() =>
        posts.create(
          createPostInput.parse({
            kind: "page",
            title: "冲突保留路径独立页",
            slug: "books",
            content: "不应重复输出",
            status: "published",
            visibility: "public",
          }),
        ),
      ).toThrow(/保留|冲突/);
      const legacyTs = Date.now();
      sqlite
        .prepare(
          `INSERT INTO "post" ("kind","title","slug","content","status","visibility","created_at","updated_at","published_at")
           VALUES ('page','冲突保留路径独立页','books','不应重复输出','published','public',?,?,?)`,
        )
        .run(legacyTs, legacyTs, legacyTs);

      vi.resetModules();
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return {
          ...actual,
          getDb: () => db,
          getSqlite: () => sqlite,
        };
      });

      const { default: sitemap } = await import("./sitemap");
      const entries = sitemap();
      const urls = entries.map((e) => e.url);

      expect(urls.some((u) => u.endsWith("/series"))).toBe(true);
      expect(urls.some((u) => u.endsWith("/books"))).toBe(true);
      expect(urls.some((u) => u.endsWith("/graph"))).toBe(true);
      expect(urls.some((u) => u.endsWith("/series/sqlite-deep-dive"))).toBe(
        true,
      );
      expect(urls.some((u) => u.endsWith("/series/hidden-series"))).toBe(false);
      expect(urls.some((u) => u.endsWith("/posts/public-post"))).toBe(true);
      expect(urls.some((u) => u.endsWith("/posts/secret-post"))).toBe(false);
      expect(urls.some((u) => u.endsWith("/colophon"))).toBe(true);
      expect(urls.some((u) => u.endsWith("/secret-page"))).toBe(false);
      expect(urls.filter((u) => u.endsWith("/books"))).toHaveLength(1);
    } finally {
      sqlite.close();
    }
  });
});
