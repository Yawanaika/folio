import fs from "node:fs";
import path from "node:path";
import { openDatabase } from "../src/server/db/open";

function main() {
  const dbPath = path.resolve(process.env.DATABASE_PATH || "./data/folio.db");
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found: ${dbPath}`);
  }

  const db = openDatabase(dbPath);
  try {
    const reconcile = db.transaction(() => {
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
              AND "post"."kind" IN ('post', 'note')
          )
          WHERE "post_count" != (
            SELECT count(*)
            FROM "post_tag"
            INNER JOIN "post" ON "post"."id" = "post_tag"."post_id"
            WHERE "post_tag"."tag_id" = "tag"."id"
              AND "post"."status" = 'published'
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
          )
          WHERE "comment_count" != (
            SELECT count(*)
            FROM "comment"
            WHERE "comment"."target_type" = 'memo'
              AND "comment"."target_id" = "memo"."id"
              AND "comment"."status" = 'approved'
          )
          `,
        )
        .run();

      // Reconcile site_metric.total_visitors from distinct visitor_key in site_visit
      let visitorsFixed = 0;
      const hasSiteVisit = db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'site_visit'",
        )
        .get();
      if (hasSiteVisit) {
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
          ).run(actualVisitors, Date.now());
          visitorsFixed = 1;
        }
      }

      // Rebuild post_link backlinks from current post content & slugs
      const allPosts = db
        .prepare('SELECT "id", "slug", "content" FROM "post"')
        .all() as Array<{ id: number; slug: string; content: string }>;
      const idBySlug = new Map(allPosts.map((p) => [p.slug, p.id]));
      const wikiPattern = /\[\[([a-z0-9][a-z0-9-]*)(\|[^\]]+)?\]\]/gi;
      db.prepare('DELETE FROM "post_link"').run();
      const insertLink = db.prepare(
        'INSERT OR IGNORE INTO "post_link" ("source_post_id", "target_post_id") VALUES (?, ?)',
      );
      let linksRebuilt = 0;
      for (const p of allPosts) {
        const stripped = p.content.replace(/```[\s\S]*?```|`[^`\n]+`/g, "");
        let match: RegExpExecArray | null;
        wikiPattern.lastIndex = 0;
        while ((match = wikiPattern.exec(stripped)) !== null) {
          const targetSlug = match[1]!.toLowerCase();
          const targetId = idBySlug.get(targetSlug);
          if (targetId && targetId !== p.id) {
            const res = insertLink.run(p.id, targetId);
            linksRebuilt += res.changes;
          }
        }
      }

      db.exec(`INSERT INTO "post_search" ("post_search") VALUES ('rebuild');`);
      db.exec(`INSERT INTO "bookmark_search" ("bookmark_search") VALUES ('rebuild');`);

      return {
        categoriesFixed: catResult.changes,
        tagsFixed: tagResult.changes,
        postLikesFixed: likesResult.changes,
        albumsFixed: albumsResult.changes,
        memoLikesFixed: memoLikesResult.changes,
        memoCommentsFixed: memoCommentsResult.changes,
        visitorsFixed,
        linksRebuilt,
      };
    });

    const summary = reconcile.immediate();
    db.pragma("incremental_vacuum(500)");
    db.pragma("optimize");
    console.log(`reconciled: ${dbPath}`);
    console.log(`categories updated: ${summary.categoriesFixed}`);
    console.log(`tags updated: ${summary.tagsFixed}`);
    console.log(`post likes updated: ${summary.postLikesFixed}`);
    console.log(`albums updated: ${summary.albumsFixed}`);
    console.log(`memo likes updated: ${summary.memoLikesFixed}`);
    console.log(`memo comments updated: ${summary.memoCommentsFixed}`);
    console.log(`site_metric.total_visitors updated: ${summary.visitorsFixed}`);
    console.log(`post_link edges rebuilt: ${summary.linksRebuilt}`);
    console.log("post_search & bookmark_search FTS5 indexes rebuilt + vacuum/optimize: ok");
  } finally {
    db.close();
  }
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
