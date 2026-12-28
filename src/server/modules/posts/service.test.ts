import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createTaxonomyService } from "@/server/modules/taxonomy";
import { createPostsService } from "./service";

function setup() {
  const sqlite = openDatabase(":memory:");
  runMigrations(sqlite);
  const db = createDb(sqlite);
  return {
    sqlite,
    db,
    posts: createPostsService(db),
    taxonomy: createTaxonomyService(db),
  };
}

describe("posts domain service", () => {
  it("manages CRUD, taxonomy counts, backlinks, drafts, and revisions", () => {
    const { sqlite, posts, taxonomy } = setup();
    try {
      const cat = taxonomy.createCategory({
        name: "Architecture",
        slug: "architecture",
        description: "",
        sortOrder: 0,
      });

      const target = posts.create({
        kind: "note",
        maturity: "evergreen",
        title: "SQLite WAL",
        slug: "sqlite-wal",
        summary: "WAL notes",
        content: "SQLite WAL allows concurrent reads.",
        cover: "",
        categoryId: cat.id,
        tags: ["SQLite", "Database"],
        status: "published",
        isPinned: false,
      });

      const source = posts.create({
        kind: "post",
        maturity: null,
        title: "Building Folio",
        slug: "building-folio",
        summary: "How Folio works",
        content: "See [[sqlite-wal|SQLite WAL]] for database details.",
        cover: "",
        categoryId: cat.id,
        tags: ["SQLite"],
        status: "published",
        isPinned: true,
      });

      expect(taxonomy.getCategoryBySlug("architecture")?.postCount).toBe(2);
      expect(taxonomy.getTagBySlug("sqlite")?.postCount).toBe(2);

      // Backlinks & outbound links
      const targetDetail = posts.getPublicBySlug("sqlite-wal");
      expect(targetDetail?.backlinks.map((b) => b.slug)).toEqual([
        "building-folio",
      ]);
      const sourceDetail = posts.getPublicBySlug("building-folio");
      expect(sourceDetail?.outboundLinks.map((b) => b.slug)).toEqual([
        "sqlite-wal",
      ]);

      // Draft autosave
      posts.saveDraft(source.id, {
        kind: "post",
        maturity: null,
        title: "Building Folio (Draft Edit)",
        slug: "building-folio",
        summary: "Draft summary",
        content: "Unpublished edit",
        cover: "",
        categoryId: cat.id,
        tags: ["sqlite"],
        status: "published",
        isPinned: true,
        publishedAt: source.publishedAt,
        scheduledAt: null,
      });
      expect(posts.getDraft(source.id)?.snapshot.title).toBe(
        "Building Folio (Draft Edit)",
      );

      // Update creates revision and clears draft
      posts.update(source.id, { title: "Building Folio v2", content: "Updated v2" });
      expect(posts.getDraft(source.id)).toBeNull();
      const revisions = posts.listRevisions(source.id);
      expect(revisions).toHaveLength(2);

      // Restore initial revision
      const initialRev = revisions[revisions.length - 1]!;
      const restored = posts.restoreRevision(source.id, initialRev.id);
      expect(restored.title).toBe("Building Folio");
      expect(posts.listRevisions(source.id)).toHaveLength(3);

      // Delete updates taxonomy counts
      posts.delete(target.id);
      expect(taxonomy.getCategoryBySlug("architecture")?.postCount).toBe(1);
      expect(taxonomy.getTagBySlug("sqlite")?.postCount).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("promotes due scheduled posts automatically on public read", () => {
    const { sqlite, posts } = setup();
    try {
      const pastIso = new Date(Date.now() - 60_000).toISOString();
      posts.create({
        kind: "post",
        maturity: null,
        title: "Scheduled Release",
        slug: "scheduled-release",
        summary: "",
        content: "Hello future",
        cover: "",
        tags: [],
        status: "scheduled",
        isPinned: false,
        scheduledAt: pastIso,
      });

      const listed = posts.listPublic({ page: 1, size: 10 });
      expect(listed.total).toBe(1);
      expect(listed.items[0]?.slug).toBe("scheduled-release");
      expect(listed.items[0]?.status).toBe("published");
    } finally {
      sqlite.close();
    }
  });

  it("lists only published standalone pages for root /[slug] routing and sitemap", () => {
    const { sqlite, posts } = setup();
    try {
      posts.create({
        kind: "page",
        maturity: null,
        title: "公共隐私权政策",
        slug: "privacypolicy",
        summary: "隐私说明",
        content: "# 隐私权政策",
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
      });
      posts.create({
        kind: "page",
        maturity: null,
        title: "草稿页",
        slug: "draft-page",
        summary: "",
        content: "draft",
        cover: "",
        tags: [],
        status: "draft",
        isPinned: false,
      });
      posts.create({
        kind: "post",
        maturity: null,
        title: "普通文章",
        slug: "normal-post",
        summary: "",
        content: "body",
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
      });

      const pages = posts.listPublishedPages();
      expect(pages.map((p) => p.slug)).toEqual(["privacypolicy"]);
      expect(posts.getPublicBySlug("privacypolicy")?.kind).toBe("page");
      expect(posts.getPublicBySlug("draft-page")).toBeNull();
    } finally {
      sqlite.close();
    }
  });

  it("orders prev/next deterministically when posts share the exact same publishedAt", () => {
    const { sqlite, posts } = setup();
    try {
      const sameIso = "2026-01-10T10:00:00.000Z";
      const first = posts.create({
        kind: "post",
        maturity: null,
        title: "First",
        slug: "same-ts-first",
        summary: "",
        content: "a",
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
        publishedAt: sameIso,
      });
      const second = posts.create({
        kind: "post",
        maturity: null,
        title: "Second",
        slug: "same-ts-second",
        summary: "",
        content: "b",
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
        publishedAt: sameIso,
      });

      const firstDetail = posts.getPublicBySlug(first.slug);
      const secondDetail = posts.getPublicBySlug(second.slug);
      expect(firstDetail?.prev).toBeNull();
      expect(firstDetail?.next?.slug).toBe(second.slug);
      expect(secondDetail?.prev?.slug).toBe(first.slug);
      expect(secondDetail?.next).toBeNull();
    } finally {
      sqlite.close();
    }
  });

  it("rejects clearing scheduledAt on scheduled posts and ignores NULL scheduled_at rows when promoting", async () => {
    const { sqlite, db, posts } = setup();
    try {
      const dueTime = new Date(Date.now() - 60_000).toISOString();
      const futureTime = new Date(Date.now() + 3_600_000).toISOString();

      const duePost = posts.create({
        kind: "post",
        maturity: null,
        title: "Due Scheduled",
        slug: "due-scheduled",
        summary: "",
        content: "due body",
        cover: "",
        tags: [],
        status: "scheduled",
        isPinned: false,
        scheduledAt: futureTime,
      });

      // Clearing scheduledAt while keeping status='scheduled' must be rejected
      expect(() =>
        posts.update(duePost.id, { scheduledAt: null }),
      ).toThrow(/定时发布/);

      // Even if a corrupt NULL scheduled_at row exists in DB, due scheduled posts still promote
      sqlite
        .prepare(
          `INSERT INTO "post" ("kind","title","slug","summary","content","cover","status","scheduled_at","created_at","updated_at")
           VALUES ('post','Corrupt','corrupt-null-sched','','x','','scheduled',NULL,1000,1000)`,
        )
        .run();
      sqlite
        .prepare(`UPDATE "post" SET "scheduled_at" = ? WHERE "id" = ?`)
        .run(new Date(dueTime).getTime(), duePost.id);

      const { getPublicKnowledgeGraph } = await import("./graph");
      const graph = getPublicKnowledgeGraph(db);
      expect(graph.nodes.some((n) => n.slug === "due-scheduled")).toBe(true);
      expect(posts.getAdminById(duePost.id)?.status).toBe("published");
    } finally {
      sqlite.close();
    }
  });

  it("preserves seriesId, seriesOrder, visibility, and accessHint on restoreRevision", async () => {
    const { sqlite, db, posts } = setup();
    try {
      const { createSeriesService } = await import("@/server/modules/series/service");
      const seriesService = createSeriesService(db);
      const createdSeries = seriesService.create({
        title: "SQLite 深入",
        slug: "sqlite-deep-dive",
        description: "",
        cover: "",
        sortOrder: 0,
        isVisible: true,
      });

      const created = posts.create({
        kind: "post",
        maturity: null,
        title: "V1",
        slug: "rev-series-vis",
        summary: "",
        content: "v1 body",
        cover: "",
        seriesId: createdSeries.id,
        seriesOrder: 3,
        visibility: "password",
        accessPassword: "secret-code",
        accessHint: "提示一",
        tags: [],
        status: "published",
        isPinned: false,
      });

      // Update to V2 removing series & changing hint while keeping password hash
      posts.update(created.id, {
        title: "V2",
        content: "v2 body",
        seriesId: null,
        seriesOrder: 0,
        accessHint: "提示二",
      });

      const revisions = posts.listRevisions(created.id);
      const v1Rev = revisions.find((r) => r.snapshot.title === "V1");
      expect(v1Rev).toBeDefined();

      const restored = posts.restoreRevision(created.id, v1Rev!.id);
      expect(restored.title).toBe("V1");
      expect(restored.series?.id).toBe(createdSeries.id);
      expect(restored.seriesOrder).toBe(3);
      expect(restored.visibility).toBe("password");
      expect(restored.accessHint).toBe("提示一");

      // If password was cleared before restoring a password-locked revision, safely fall back to auth
      posts.update(created.id, {
        visibility: "public",
        clearAccessPassword: true,
      });
      const restoredFallback = posts.restoreRevision(created.id, v1Rev!.id);
      expect(restoredFallback.visibility).toBe("auth");
      expect(restoredFallback.series?.id).toBe(createdSeries.id);
    } finally {
      sqlite.close();
    }
  });
});
