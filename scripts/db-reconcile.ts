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

      db.exec(`INSERT INTO "post_search" ("post_search") VALUES ('rebuild');`);
      db.exec(`INSERT INTO "bookmark_search" ("bookmark_search") VALUES ('rebuild');`);

      return {
        categoriesFixed: catResult.changes,
        tagsFixed: tagResult.changes,
        postLikesFixed: likesResult.changes,
        albumsFixed: albumsResult.changes,
        memoLikesFixed: memoLikesResult.changes,
        memoCommentsFixed: memoCommentsResult.changes,
      };
    });

    const summary = reconcile.immediate();
    console.log(`reconciled: ${dbPath}`);
    console.log(`categories updated: ${summary.categoriesFixed}`);
    console.log(`tags updated: ${summary.tagsFixed}`);
    console.log(`post likes updated: ${summary.postLikesFixed}`);
    console.log(`albums updated: ${summary.albumsFixed}`);
    console.log(`memo likes updated: ${summary.memoLikesFixed}`);
    console.log(`memo comments updated: ${summary.memoCommentsFixed}`);
    console.log("post_search & bookmark_search FTS5 indexes rebuilt: ok");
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
