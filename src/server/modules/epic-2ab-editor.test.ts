import { describe, expect, it } from "vitest";
import { computeLineDiff } from "@/lib/text-diff";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createPostInput } from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";
import { createRedirectsService } from "@/server/modules/redirects/service";
import { createSeriesService } from "@/server/modules/series/service";

describe("Epic 2A/2B editor, redirect, diff, and series order workbench", () => {
  it("auto-creates 301 redirect when changing a published post slug, and skips drafts", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const posts = createPostsService(db);
      const redirects = createRedirectsService(db);

      const pub = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "旧标题",
          slug: "old-slug-path",
          content: "正文",
          status: "published",
        }),
      );
      posts.update(pub.id, { slug: "new-slug-path" });

      const rule = redirects.resolve("/posts/old-slug-path");
      expect(rule).not.toBeNull();
      expect(rule?.targetUrl).toBe("/posts/new-slug-path");
      expect(rule?.statusCode).toBe(301);

      // Rename back should remove stale redirect on the new canonical path to avoid loops
      posts.update(pub.id, { slug: "old-slug-path" });
      expect(redirects.resolve("/posts/old-slug-path")).toBeNull();
      expect(redirects.resolve("/posts/new-slug-path")?.targetUrl).toBe(
        "/posts/old-slug-path",
      );

      // Draft rename should NOT pollute redirects
      const draft = posts.create(
        createPostInput.parse({
          kind: "note",
          title: "草稿",
          slug: "draft-old",
          content: "草稿内容",
          status: "draft",
        }),
      );
      posts.update(draft.id, { slug: "draft-new" });
      expect(redirects.resolve("/notes/draft-old")).toBeNull();
    } finally {
      sqlite.close();
    }
  });

  it("reorders chapters in a series atomically", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const seriesSvc = createSeriesService(db);
      const posts = createPostsService(db);
      const s = seriesSvc.create({
        title: "系列",
        slug: "my-series",
        description: "",
        cover: "",
        sortOrder: 0,
        isVisible: true,
      });

      const p1 = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "第一章",
          slug: "ch-1",
          content: "A",
          status: "published",
          seriesId: s.id,
          seriesOrder: 1,
        }),
      );
      const p2 = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "第二章",
          slug: "ch-2",
          content: "B",
          status: "published",
          seriesId: s.id,
          seriesOrder: 2,
        }),
      );
      const p3 = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "第三章",
          slug: "ch-3",
          content: "C",
          status: "draft",
          seriesId: s.id,
          seriesOrder: 3,
        }),
      );

      const reordered = seriesSvc.reorderChapters(s.id, [p3.id, p1.id, p2.id]);
      expect(reordered.map((c) => c.id)).toEqual([p3.id, p1.id, p2.id]);
      expect(reordered.map((c) => c.seriesOrder)).toEqual([1, 2, 3]);
    } finally {
      sqlite.close();
    }
  });

  it("computes accurate line diffs for revisions", () => {
    const res = computeLineDiff("line1\nline2\nline3", "line1\nline2-mod\nline3\nline4");
    expect(res.added).toBe(2);
    expect(res.removed).toBe(1);
    expect(res.lines.some((l) => l.type === "del" && l.text === "line2")).toBe(true);
    expect(res.lines.some((l) => l.type === "add" && l.text === "line4")).toBe(true);
  });
});
