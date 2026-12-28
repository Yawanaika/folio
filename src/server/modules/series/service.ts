import "server-only";
import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { isSqliteUniqueError } from "@/server/db/errors";
import { post, series } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import { createPostsService } from "@/server/modules/posts/service";
import type {
  CreateSeriesInput,
  PostSeriesContextDto,
  SeriesAdminChapterDto,
  SeriesChapterRef,
  SeriesDetailDto,
  SeriesDto,
  UpdateSeriesInput,
} from "./contracts";

function slugifySeriesTitle(title: string): string {
  const ascii = title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
  return ascii.length >= 2
    ? ascii
    : `series-${crypto.randomBytes(3).toString("hex")}`;
}

export function createSeriesService(db: AppDatabase) {
  function getPublishedCountsMap(): Map<number, number> {
    const rows = db
      .select({
        seriesId: post.seriesId,
        total: sql<number>`count(*)`,
      })
      .from(post)
      .where(
        and(
          eq(post.status, "published"),
          inArray(post.kind, ["post", "note"]),
          sql`${post.seriesId} IS NOT NULL`,
        ),
      )
      .groupBy(post.seriesId)
      .all();

    const map = new Map<number, number>();
    for (const r of rows) {
      if (r.seriesId !== null) map.set(r.seriesId, Number(r.total));
    }
    return map;
  }

  function toDto(
    row: typeof series.$inferSelect,
    postCount: number,
    rw: (url: string) => string,
  ): SeriesDto {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      cover: row.cover ? rw(row.cover) : "",
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      postCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function querySeriesChapters(seriesId: number): SeriesChapterRef[] {
    const rows = db
      .select({
        id: post.id,
        kind: post.kind,
        maturity: post.maturity,
        title: post.title,
        slug: post.slug,
        summary: post.summary,
        seriesOrder: post.seriesOrder,
        readingTime: post.readingTime,
        publishedAt: post.publishedAt,
        visibility: post.visibility,
      })
      .from(post)
      .where(
        and(
          eq(post.seriesId, seriesId),
          eq(post.status, "published"),
          inArray(post.kind, ["post", "note"]),
        ),
      )
      .orderBy(asc(post.seriesOrder), asc(post.publishedAt), asc(post.id))
      .all();

    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      maturity: r.maturity ?? null,
      title: r.title,
      slug: r.slug,
      summary: r.visibility === "public" ? r.summary : "",
      seriesOrder: r.seriesOrder,
      readingTime: r.readingTime,
      publishedAt: r.publishedAt?.toISOString() ?? null,
      locked: r.visibility !== "public",
    }));
  }

  return {
    listPublic(): SeriesDto[] {
      createPostsService(db).publishDueScheduledPosts();
      return getDbCache(db).getOrCompute(
        ["series", "posts", "media"],
        "series:public",
        () => {
          const rows = db
            .select()
            .from(series)
            .where(eq(series.isVisible, true))
            .orderBy(asc(series.sortOrder), desc(series.updatedAt), desc(series.id))
            .all();
          const counts = getPublishedCountsMap();
          const rw = createSiteMediaRewriter(db).rewrite;
          return rows.map((r) => toDto(r, counts.get(r.id) ?? 0, rw));
        },
      );
    },

    getPublicBySlug(slug: string): SeriesDetailDto | null {
      const clean = slug.trim().toLowerCase();
      if (!clean) return null;
      createPostsService(db).publishDueScheduledPosts();
      return getDbCache(db).getOrCompute(
        ["series", "posts", "media"],
        `series:public:${clean}`,
        () => {
          const row = db
            .select()
            .from(series)
            .where(and(eq(series.slug, clean), eq(series.isVisible, true)))
            .get();
          if (!row) return null;
          const chapters = querySeriesChapters(row.id);
          const rw = createSiteMediaRewriter(db).rewrite;
          return {
            ...toDto(row, chapters.length, rw),
            posts: chapters,
          };
        },
      );
    },

    getPostSeriesContext(
      seriesId: number | null | undefined,
      postId: number,
    ): PostSeriesContextDto | null {
      if (!seriesId) return null;
      return getDbCache(db).getOrCompute(
        ["series", "posts"],
        `series:ctx:${seriesId}:${postId}`,
        () => {
          const row = db
            .select()
            .from(series)
            .where(and(eq(series.id, seriesId), eq(series.isVisible, true)))
            .get();
          if (!row) return null;
          const items = querySeriesChapters(row.id);
          const idx = items.findIndex((item) => item.id === postId);
          if (idx < 0) return null;
          return {
            series: {
              id: row.id,
              slug: row.slug,
              title: row.title,
              description: row.description,
            },
            index: idx,
            total: items.length,
            items,
            prev: idx > 0 ? (items[idx - 1] ?? null) : null,
            next: idx < items.length - 1 ? (items[idx + 1] ?? null) : null,
          };
        },
      );
    },

    listAdmin(): SeriesDto[] {
      const rows = db
        .select()
        .from(series)
        .orderBy(asc(series.sortOrder), desc(series.updatedAt), desc(series.id))
        .all();
      const counts = getPublishedCountsMap();
      const rw = createPublicMediaRewriter(db);
      return rows.map((r) => toDto(r, counts.get(r.id) ?? 0, rw));
    },

    listAdminChapters(seriesId: number): SeriesAdminChapterDto[] {
      const existing = db
        .select({ id: series.id })
        .from(series)
        .where(eq(series.id, seriesId))
        .get();
      if (!existing) throw errors.notFound("专栏不存在");

      const rows = db
        .select({
          id: post.id,
          kind: post.kind,
          status: post.status,
          title: post.title,
          slug: post.slug,
          seriesOrder: post.seriesOrder,
          publishedAt: post.publishedAt,
        })
        .from(post)
        .where(eq(post.seriesId, seriesId))
        .orderBy(asc(post.seriesOrder), asc(post.publishedAt), asc(post.id))
        .all();

      return rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        status: r.status,
        title: r.title,
        slug: r.slug,
        seriesOrder: r.seriesOrder,
        publishedAt: r.publishedAt?.toISOString() ?? null,
      }));
    },

    reorderChapters(
      seriesId: number,
      orderedPostIds: number[],
    ): SeriesAdminChapterDto[] {
      const existing = db
        .select({ id: series.id })
        .from(series)
        .where(eq(series.id, seriesId))
        .get();
      if (!existing) throw errors.notFound("专栏不存在");

      const uniqueIds = [...new Set(orderedPostIds)];
      const now = new Date();
      db.transaction(
        (tx) => {
          uniqueIds.forEach((postId, idx) => {
            tx.update(post)
              .set({ seriesOrder: idx + 1, updatedAt: now })
              .where(and(eq(post.id, postId), eq(post.seriesId, seriesId)))
              .run();
          });
          tx.update(series)
            .set({ updatedAt: now })
            .where(eq(series.id, seriesId))
            .run();
        },
        { behavior: "immediate" },
      );

      invalidateDbCache(db, ["series", "posts"]);
      return this.listAdminChapters(seriesId);
    },

    create(input: CreateSeriesInput): SeriesDto {
      const now = new Date();
      const resolvedSlug = input.slug?.trim() || slugifySeriesTitle(input.title);
      try {
        const created = db
          .insert(series)
          .values({
            slug: resolvedSlug,
            title: input.title,
            description: input.description,
            cover: input.cover,
            sortOrder: input.sortOrder,
            isVisible: input.isVisible,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
        if (!created) throw errors.internal("创建专栏失败");
        invalidateDbCache(db, ["series", "posts"]);
        return toDto(created, 0, createPublicMediaRewriter(db));
      } catch (err) {
        if (isSqliteUniqueError(err)) {
          throw errors.conflict(`专栏 Slug "${resolvedSlug}" 已被占用`);
        }
        throw err;
      }
    },

    update(id: number, input: UpdateSeriesInput): SeriesDto {
      const existing = db.select().from(series).where(eq(series.id, id)).get();
      if (!existing) throw errors.notFound("专栏不存在");
      try {
        const updated = db
          .update(series)
          .set({
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(input.description !== undefined
              ? { description: input.description }
              : {}),
            ...(input.cover !== undefined ? { cover: input.cover } : {}),
            ...(input.sortOrder !== undefined
              ? { sortOrder: input.sortOrder }
              : {}),
            ...(input.isVisible !== undefined
              ? { isVisible: input.isVisible }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(series.id, id))
          .returning()
          .get();
        if (!updated) throw errors.notFound("专栏不存在");
        invalidateDbCache(db, ["series", "posts"]);
        const counts = getPublishedCountsMap();
        return toDto(
          updated,
          counts.get(updated.id) ?? 0,
          createPublicMediaRewriter(db),
        );
      } catch (err) {
        if (isSqliteUniqueError(err)) {
          throw errors.conflict("专栏 Slug 已被占用");
        }
        throw err;
      }
    },

    delete(id: number): void {
      const res = db.delete(series).where(eq(series.id, id)).run();
      if (res.changes === 0) throw errors.notFound("专栏不存在");
      invalidateDbCache(db, ["series", "posts"]);
    },
  };
}
