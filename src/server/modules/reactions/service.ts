import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { likeRecord, post, postView } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import type { LikeResult, ViewResult } from "./contracts";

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
  };
}
