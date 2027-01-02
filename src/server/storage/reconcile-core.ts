import type Database from "better-sqlite3";
import { extractInternalLinks } from "./internal-links";
import { parseMemoTags } from "./memo-tags";

export interface ReconcileSummary {
  categoriesFixed: number;
  tagsFixed: number;
  postLikesFixed: number;
  albumsFixed: number;
  memoLikesFixed: number;
  memoCommentsFixed: number;
  visitorsFixed: number;
  linksRebuilt: number;
  notFoundPruned: number;
  pendingSubscribersPruned: number;
  friendFeedItemsPruned: number;
}

const NOT_FOUND_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const NOT_FOUND_MAX_ROWS = 5_000;
const PENDING_SUBSCRIBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FRIEND_FEED_ITEMS_PER_FRIEND = 8;

function hasTable(db: Database.Database, name: string): boolean {
  return Boolean(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name),
  );
}

function hasColumn(
  db: Database.Database,
  table: string,
  column: string,
): boolean {
  if (!hasTable(db, table)) return false;
  const cols = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{
    name: string;
  }>;
  return cols.some((c) => c.name === column);
}

export function reconcileDatabase(
  db: Database.Database,
  options?: { nowMs?: number; siteUrl?: string },
): ReconcileSummary {
  const nowMs = options?.nowMs ?? Date.now();

  const reconcile = db.transaction((): ReconcileSummary => {
    const catResult = db
      .prepare(
        `
        UPDATE "category"
        SET "post_count" = (
          SELECT count(*)
          FROM "post"
          WHERE "post"."category_id" = "category"."id"
            AND "post"."status" = 'published'
            AND "post"."kind" IN ('post', 'note')
        )
        WHERE "post_count" != (
          SELECT count(*)
          FROM "post"
          WHERE "post"."category_id" = "category"."id"
            AND "post"."status" = 'published'
            AND "post"."kind" IN ('post', 'note')
        )
        `,
      )
      .run();

    const tagResult = db
      .prepare(
        `
        UPDATE "tag"
        SET "post_count" = (
          SELECT count(*)
          FROM "post_tag"
          INNER JOIN "post" ON "post"."id" = "post_tag"."post_id"
          WHERE "post_tag"."tag_id" = "tag"."id"
            AND "post"."status" = 'published'
            AND "post"."visibility" = 'public'
            AND "post"."kind" IN ('post', 'note')
        )
        WHERE "post_count" != (
          SELECT count(*)
          FROM "post_tag"
          INNER JOIN "post" ON "post"."id" = "post_tag"."post_id"
          WHERE "post_tag"."tag_id" = "tag"."id"
            AND "post"."status" = 'published'
            AND "post"."visibility" = 'public'
            AND "post"."kind" IN ('post', 'note')
        )
        `,
      )
      .run();

    const likesResult = db
      .prepare(
        `
        UPDATE "post"
        SET "likes" = (
          SELECT count(*)
          FROM "like_record"
          WHERE "like_record"."target_type" = 'post'
            AND "like_record"."target_id" = "post"."id"
        )
        WHERE "likes" != (
          SELECT count(*)
          FROM "like_record"
          WHERE "like_record"."target_type" = 'post'
            AND "like_record"."target_id" = "post"."id"
        )
        `,
      )
      .run();

    const albumsResult = db
      .prepare(
        `
        UPDATE "album"
        SET "photo_count" = (
          SELECT count(*)
          FROM "photo"
          WHERE "photo"."album_id" = "album"."id"
        )
        WHERE "photo_count" != (
          SELECT count(*)
          FROM "photo"
          WHERE "photo"."album_id" = "album"."id"
        )
        `,
      )
      .run();

    const memoLikesResult = db
      .prepare(
        `
        UPDATE "memo"
        SET "likes" = (
          SELECT count(*)
          FROM "like_record"
          WHERE "like_record"."target_type" = 'memo'
            AND "like_record"."target_id" = "memo"."id"
        )
        WHERE "likes" != (
          SELECT count(*)
          FROM "like_record"
          WHERE "like_record"."target_type" = 'memo'
            AND "like_record"."target_id" = "memo"."id"
        )
        `,
      )
      .run();

    const memoCommentsResult = db
      .prepare(
        `
        UPDATE "memo"
        SET "comment_count" = (
          SELECT count(*)
          FROM "comment"
          WHERE "comment"."target_type" = 'memo'
            AND "comment"."target_id" = "memo"."id"
            AND "comment"."status" = 'approved'
            AND (
              "comment"."parent_id" IS NULL
              OR EXISTS (
                SELECT 1
                FROM "comment" AS p
                WHERE p."id" = "comment"."parent_id"
                  AND p."status" = 'approved'
              )
            )
        )
        WHERE "comment_count" != (
          SELECT count(*)
          FROM "comment"
          WHERE "comment"."target_type" = 'memo'
            AND "comment"."target_id" = "memo"."id"
            AND "comment"."status" = 'approved'
            AND (
              "comment"."parent_id" IS NULL
              OR EXISTS (
                SELECT 1
                FROM "comment" AS p
                WHERE p."id" = "comment"."parent_id"
                  AND p."status" = 'approved'
              )
            )
        )
        `,
      )
      .run();

    // Reconcile site_metric.total_visitors from distinct visitor_key in site_visit
    let visitorsFixed = 0;
    if (hasTable(db, "site_visit")) {
      const distinctRow = db
        .prepare('SELECT count(DISTINCT "visitor_key") AS c FROM "site_visit"')
        .get() as { c: number } | undefined;
      const actualVisitors = Number(distinctRow?.c ?? 0);
      const currentMetric = db
        .prepare('SELECT "value" FROM "site_metric" WHERE "key" = ?')
        .get("total_visitors") as { value: number } | undefined;
      if (!currentMetric || currentMetric.value !== actualVisitors) {
        db.prepare(
          `
          INSERT INTO "site_metric" ("key", "value", "updated_at")
          VALUES ('total_visitors', ?, ?)
          ON CONFLICT("key") DO UPDATE SET "value" = excluded."value", "updated_at" = excluded."updated_at"
          `,
        ).run(actualVisitors, nowMs);
        visitorsFixed = 1;
      }
    }

    // Rebuild post_link_target & post_link backlinks from current post content & slugs
    // (extracts both [[slug]] wiki-links and internal /posts/<slug>, /notes/<slug> links)
    const allPosts = db
      .prepare('SELECT "id", "slug", "content" FROM "post"')
      .all() as Array<{ id: number; slug: string; content: string }>;
    const idBySlug = new Map(allPosts.map((p) => [p.slug, p.id]));
    const hasLinkTargetTable = hasTable(db, "post_link_target");
    const hasLinksIndexedCol = hasColumn(db, "post", "links_indexed");
    if (hasLinkTargetTable) {
      db.prepare('DELETE FROM "post_link_target"').run();
    }
    db.prepare('DELETE FROM "post_link"').run();
    const insertTarget = hasLinkTargetTable
      ? db.prepare(
          'INSERT OR IGNORE INTO "post_link_target" ("source_post_id", "target_slug") VALUES (?, ?)',
        )
      : null;
    const insertLink = db.prepare(
      'INSERT OR IGNORE INTO "post_link" ("source_post_id", "target_post_id") VALUES (?, ?)',
    );
    let linksRebuilt = 0;
    for (const p of allPosts) {
      for (const targetSlug of extractInternalLinks(p.content, {
        siteUrl: options?.siteUrl,
      })) {
        if (insertTarget) {
          insertTarget.run(p.id, targetSlug);
        }
        const targetId = idBySlug.get(targetSlug);
        if (targetId && targetId !== p.id) {
          const res = insertLink.run(p.id, targetId);
          linksRebuilt += res.changes;
        }
      }
    }
    if (hasLinksIndexedCol) {
      db.prepare('UPDATE "post" SET "links_indexed" = 1 WHERE "links_indexed" != 1').run();
    }

    // Rebuild memo_tag index table from current memo tags & content
    if (hasTable(db, "memo_tag")) {
      db.prepare('DELETE FROM "memo_tag"').run();
      const allMemos = db
        .prepare('SELECT "id", "tags", "content" FROM "memo"')
        .all() as Array<{ id: number; tags: string; content: string }>;
      const insertMemoTag = db.prepare(
        'INSERT OR IGNORE INTO "memo_tag" ("tag", "tag_lower", "memo_id") VALUES (?, ?, ?)',
      );
      for (const m of allMemos) {
        for (const tagName of parseMemoTags(m.tags, m.content)) {
          insertMemoTag.run(tagName, tagName.toLowerCase(), m.id);
        }
      }
      if (hasColumn(db, "memo", "tags_indexed")) {
        db.prepare('UPDATE "memo" SET "tags_indexed" = 1 WHERE "tags_indexed" != 1').run();
      }
    }

    // Prune stale low-hit 404 logs (migration 0015) and cap total rows
    let notFoundPruned = 0;
    if (hasTable(db, "not_found_log")) {
      const staleRes = db
        .prepare(
          `
          DELETE FROM "not_found_log"
          WHERE "hit_count" <= 1 AND "last_seen_at" < ?
          `,
        )
        .run(nowMs - NOT_FOUND_RETENTION_MS);
      notFoundPruned += staleRes.changes;

      const capRes = db
        .prepare(
          `
          DELETE FROM "not_found_log"
          WHERE "id" NOT IN (
            SELECT "id" FROM "not_found_log"
            ORDER BY "hit_count" DESC, "last_seen_at" DESC, "id" DESC
            LIMIT ?
          )
          `,
        )
        .run(NOT_FOUND_MAX_ROWS);
      notFoundPruned += capRes.changes;
    }

    // Prune expired unconfirmed newsletter subscriptions (>30 days pending)
    let pendingSubscribersPruned = 0;
    if (hasTable(db, "newsletter_subscriber")) {
      const res = db
        .prepare(
          `
          DELETE FROM "newsletter_subscriber"
          WHERE "status" = 'pending' AND "created_at" < ?
          `,
        )
        .run(nowMs - PENDING_SUBSCRIBER_TTL_MS);
      pendingSubscribersPruned = res.changes;
    }

    // Prune orphaned/hidden friend feed items and enforce per-friend retention cap
    let friendFeedItemsPruned = 0;
    if (hasTable(db, "friend_feed_item") && hasTable(db, "friend_link")) {
      const hasStatusCol = hasColumn(db, "friend_link", "status");
      const orphanRes = db
        .prepare(
          `
          DELETE FROM "friend_feed_item"
          WHERE "friend_id" NOT IN (
            SELECT "id" FROM "friend_link"
            WHERE "is_visible" = 1
              ${hasStatusCol ? `AND "status" = 'approved'` : ""}
              AND trim("rss_url") != ''
          )
          `,
        )
        .run();
      friendFeedItemsPruned += orphanRes.changes;

      const friendIds = db
        .prepare('SELECT DISTINCT "friend_id" AS id FROM "friend_feed_item"')
        .all() as Array<{ id: number }>;
      const prunePerFriend = db.prepare(
        `
        DELETE FROM "friend_feed_item"
        WHERE "friend_id" = ?
          AND "id" NOT IN (
            SELECT "id" FROM "friend_feed_item"
            WHERE "friend_id" = ?
            ORDER BY "published_at" DESC, "id" DESC
            LIMIT ?
          )
        `,
      );
      for (const row of friendIds) {
        const res = prunePerFriend.run(
          row.id,
          row.id,
          MAX_FRIEND_FEED_ITEMS_PER_FRIEND,
        );
        friendFeedItemsPruned += res.changes;
      }
    }

    db.exec(`INSERT INTO "post_search" ("post_search") VALUES ('rebuild');`);
    db.exec(
      `INSERT INTO "bookmark_search" ("bookmark_search") VALUES ('rebuild');`,
    );

    return {
      categoriesFixed: catResult.changes,
      tagsFixed: tagResult.changes,
      postLikesFixed: likesResult.changes,
      albumsFixed: albumsResult.changes,
      memoLikesFixed: memoLikesResult.changes,
      memoCommentsFixed: memoCommentsResult.changes,
      visitorsFixed,
      linksRebuilt,
      notFoundPruned,
      pendingSubscribersPruned,
      friendFeedItemsPruned,
    };
  });

  const summary = reconcile.immediate();
  db.pragma("incremental_vacuum(500)");
  db.pragma("optimize");
  return summary;
}
