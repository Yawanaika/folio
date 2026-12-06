import "server-only";
import { and, count, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import {
  likeRecord,
  post,
  postView,
  siteMetric,
  siteVisit,
} from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import type {
  LikeResult,
  SiteViewRecordResult,
  SiteViewsStats,
  ViewResult,
} from "./contracts";

const TOTAL_VIEWS_METRIC_KEY = "total_views";

function normalizeVisitPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/")) return "/";
  const clean = trimmed.split("?")[0]?.split("#")[0] || "/";
  return clean.slice(0, 200);
}

function utcDayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function createReactionsService(db: AppDatabase) {
  function findPublishedPostBySlug(slug: string) {
    const row = db
      .select({ id: post.id, views: post.views, likes: post.likes })
      .from(post)
      .where(and(eq(post.slug, slug), eq(post.status, "published")))
      .get();
    if (!row) throw errors.notFound("文章不存在");
    return row;
  }

  return {
    /**
     * Records at most one view per (post, visitorKey, UTC day).
     */
    recordPostView(slug: string, visitorKey: string, now = new Date()): ViewResult {
      const target = findPublishedPostBySlug(slug);
      const day = utcDayKey(now);

      return db.transaction((tx) => {
        const inserted = tx
          .insert(postView)
          .values({
            postId: target.id,
            visitorKey,
            day,
          })
          .onConflictDoNothing()
          .run();

        if (inserted.changes > 0) {
          const updated = tx
            .update(post)
            .set({ views: sql`${post.views} + 1` })
            .where(eq(post.id, target.id))
            .returning({ views: post.views })
            .get();
          return { views: updated?.views ?? target.views + 1, counted: true };
        }

        const current = tx
          .select({ views: post.views })
          .from(post)
          .where(eq(post.id, target.id))
          .get();
        return { views: current?.views ?? target.views, counted: false };
      });
    },

    getPostLikeStatus(slug: string, visitorKey: string): LikeResult {
      const target = findPublishedPostBySlug(slug);
      const existing = db
        .select({ id: likeRecord.id })
        .from(likeRecord)
        .where(
          and(
            eq(likeRecord.targetType, "post"),
            eq(likeRecord.targetId, target.id),
            eq(likeRecord.visitorKey, visitorKey),
          ),
        )
        .get();
      return { likes: target.likes, liked: Boolean(existing) };
    },

    likePost(slug: string, visitorKey: string): LikeResult {
      const target = findPublishedPostBySlug(slug);

      return db.transaction((tx) => {
        const inserted = tx
          .insert(likeRecord)
          .values({
            targetType: "post",
            targetId: target.id,
            visitorKey,
          })
          .onConflictDoNothing()
          .run();

        if (inserted.changes > 0) {
          const updated = tx
            .update(post)
            .set({ likes: sql`${post.likes} + 1` })
            .where(eq(post.id, target.id))
            .returning({ likes: post.likes })
            .get();
          return { likes: updated?.likes ?? target.likes + 1, liked: true };
        }

        const current = tx
          .select({ likes: post.likes })
          .from(post)
          .where(eq(post.id, target.id))
          .get();
        return { likes: current?.likes ?? target.likes, liked: true };
      });
    },

    unlikePost(slug: string, visitorKey: string): LikeResult {
      const target = findPublishedPostBySlug(slug);

      return db.transaction((tx) => {
        const deleted = tx
          .delete(likeRecord)
          .where(
            and(
              eq(likeRecord.targetType, "post"),
              eq(likeRecord.targetId, target.id),
              eq(likeRecord.visitorKey, visitorKey),
            ),
          )
          .run();

        if (deleted.changes > 0) {
          const updated = tx
            .update(post)
            .set({ likes: sql`MAX(0, ${post.likes} - 1)` })
            .where(eq(post.id, target.id))
            .returning({ likes: post.likes })
            .get();
          return {
            likes: updated?.likes ?? Math.max(0, target.likes - 1),
            liked: false,
          };
        }

        const current = tx
          .select({ likes: post.likes })
          .from(post)
          .where(eq(post.id, target.id))
          .get();
        return { likes: current?.likes ?? target.likes, liked: false };
      });
    },

    getSiteViewStats(now = new Date()): SiteViewsStats {
      const day = utcDayKey(now);
      const metric = db
        .select({ value: siteMetric.value })
        .from(siteMetric)
        .where(eq(siteMetric.key, TOTAL_VIEWS_METRIC_KEY))
        .get();
      const todayRow = db
        .select({ total: count() })
        .from(siteVisit)
        .where(eq(siteVisit.day, day))
        .get();

      return {
        totalViews: metric?.value ?? 0,
        todayViews: todayRow?.total ?? 0,
      };
    },

    /**
     * Records at most one site pageview per (path, visitorKey, UTC day)
     * and atomically increments the site-wide total_views counter.
     */
    recordSiteView(
      rawPath: string,
      visitorKey: string,
      now = new Date(),
    ): SiteViewRecordResult {
      const path = normalizeVisitPath(rawPath);
      const day = utcDayKey(now);

      return db.transaction((tx) => {
        const inserted = tx
          .insert(siteVisit)
          .values({
            path,
            visitorKey,
            day,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run();

        let totalViews: number = 0;
        if (inserted.changes > 0) {
          const updated = tx
            .insert(siteMetric)
            .values({
              key: TOTAL_VIEWS_METRIC_KEY,
              value: 1,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: siteMetric.key,
              set: {
                value: sql`${siteMetric.value} + 1`,
                updatedAt: now,
              },
            })
            .returning({ value: siteMetric.value })
            .get();
          totalViews = updated?.value ?? 1;
        } else {
          const existing = tx
            .select({ value: siteMetric.value })
            .from(siteMetric)
            .where(eq(siteMetric.key, TOTAL_VIEWS_METRIC_KEY))
            .get();
          totalViews = existing?.value ?? 0;
        }

        const todayRow = tx
          .select({ total: count() })
          .from(siteVisit)
          .where(eq(siteVisit.day, day))
          .get();

        return {
          totalViews,
          todayViews: todayRow?.total ?? 0,
          counted: inserted.changes > 0,
        };
      });
    },
  };
}
