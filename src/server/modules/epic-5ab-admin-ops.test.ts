import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import {
  getLastDeadLinkReport,
  runDeadLinkScan,
} from "@/server/modules/bookmarks/dead-links";
import { createBookmarksService } from "@/server/modules/bookmarks/service";
import { createPostInput } from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";
import { createSeriesService } from "@/server/modules/series/service";
import { createTaxonomyService } from "@/server/modules/taxonomy/service";
import {
  extractExternalUrlsFromMarkdown,
  probeExternalLink,
} from "@/server/storage/link-probe";

describe("Epic 5A/5B batch operations and SSRF-safe dead-link scanner", () => {
  it("supports batch publish, draft, category, series, and delete for posts with count sync", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const taxonomy = createTaxonomyService(db);
      const cat = taxonomy.createCategory({
        name: "架构",
        slug: "arch",
        description: "",
        sortOrder: 0,
      });
      const seriesSvc = createSeriesService(db);
      const ser = seriesSvc.create({
        title: "系统专栏",
        slug: "sys-series",
        description: "",
        cover: "",
        sortOrder: 0,
        isVisible: true,
      });

      const posts = createPostsService(db);
      const p1 = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "草稿一",
          slug: "batch-1",
          content: "A",
          status: "draft",
        }),
      );
      const p2 = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "草稿二",
          slug: "batch-2",
          content: "B",
          status: "draft",
        }),
      );

      posts.batchUpdate({ ids: [p1.id, p2.id], action: "publish" });
      posts.batchUpdate({
        ids: [p1.id, p2.id],
        action: "setCategory",
        categoryId: cat.id,
      });
      posts.batchUpdate({
        ids: [p1.id, p2.id],
        action: "setSeries",
        seriesId: ser.id,
      });

      expect(taxonomy.listCategories()[0]?.postCount).toBe(2);
      expect(seriesSvc.listAdmin()[0]?.postCount).toBe(2);

      posts.batchUpdate({ ids: [p1.id], action: "archive" });
      expect(taxonomy.listCategories()[0]?.postCount).toBe(1);
      expect(
        posts.listAdmin({ page: 1, size: 10, status: "archived" }).total,
      ).toBe(1);

      posts.batchUpdate({ ids: [p1.id, p2.id], action: "delete" });
      expect(posts.listAdmin({ page: 1, size: 10 }).total).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("supports bookmark batch operations and SSRF-safe dead-link scanning", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const bookmarks = createBookmarksService(db);
      const b1 = bookmarks.create({
        title: "正常站点",
        url: "https://ok.example.com/guide",
        description: "",
        category: "工具",
        icon: "",
        tags: "",
        isFeatured: false,
        sortOrder: 0,
        isVisible: true,
      });
      const b2 = bookmarks.create({
        title: "失效站点",
        url: "https://dead.example.com/missing",
        description: "",
        category: "工具",
        icon: "",
        tags: "",
        isFeatured: false,
        sortOrder: 0,
        isVisible: true,
      });

      bookmarks.batchUpdate({
        ids: [b1.id, b2.id],
        action: "setCategory",
        category: "精选导航",
      });
      expect(bookmarks.listAdmin().every((b) => b.category === "精选导航")).toBe(
        true,
      );

      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "外链测试文章",
          slug: "link-post",
          content:
            "访问 [正常](https://ok.example.com/guide) 和 https://gone.example.com/404\n```txt\nhttps://ignored-in-code.example.com\n```",
          status: "published",
        }),
      );

      expect(
        extractExternalUrlsFromMarkdown(
          "see https://a.example.com and `https://code.example.com`",
        ),
      ).toEqual(["https://a.example.com/"]);

      // SSRF guard must block private/loopback URLs even with injected fetcher
      const ssrf = await probeExternalLink("http://127.0.0.1/secret", {
        fetcher: async () => new Response("ok", { status: 200 }),
      });
      expect(ssrf.ok).toBe(false);

      const report = await runDeadLinkScan(db, {
        scope: "all",
        fetcher: async (input) => {
          const u = String(input);
          if (u.includes("ok.example.com")) {
            return new Response(null, { status: 200 });
          }
          return new Response(null, { status: 404 });
        },
      });
      expect(report.totalScanned).toBe(3);
      expect(report.okCount).toBe(1);
      expect(report.brokenCount).toBe(2);

      const persisted = getLastDeadLinkReport(db);
      expect(persisted?.brokenCount).toBe(2);
    } finally {
      sqlite.close();
    }
  });
});
