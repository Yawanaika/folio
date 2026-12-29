import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../src/server/db/open";
import {
  reconcileDatabase,
  type ReconcileSummary,
} from "../src/server/storage/reconcile-core";

export { reconcileDatabase, type ReconcileSummary };

function main() {
  const dbPath = path.resolve(process.env.DATABASE_PATH || "./data/folio.db");
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found: ${dbPath}`);
  }

  const db = openDatabase(dbPath);
  try {
    const startedAt = Date.now();
    const summary = reconcileDatabase(db);
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    const hasSettingTable = db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'site_setting'",
      )
      .get();
    if (hasSettingTable) {
      const nowMs = Date.now();
      const record = {
        ranAt: new Date(nowMs).toISOString(),
        elapsedMs,
        summary,
      };
      db.prepare(
        `INSERT INTO "site_setting" ("key", "value_json", "updated_at")
         VALUES (?, ?, ?)
         ON CONFLICT("key") DO UPDATE SET "value_json" = excluded."value_json", "updated_at" = excluded."updated_at"`,
      ).run("private.ops.lastReconcile", JSON.stringify(record), nowMs);
    }
    console.log(`reconciled: ${dbPath}`);
    console.log(`categories updated: ${summary.categoriesFixed}`);
    console.log(`tags updated: ${summary.tagsFixed}`);
    console.log(`post likes updated: ${summary.postLikesFixed}`);
    console.log(`albums updated: ${summary.albumsFixed}`);
    console.log(`memo likes updated: ${summary.memoLikesFixed}`);
    console.log(`memo comments updated: ${summary.memoCommentsFixed}`);
    console.log(`site_metric.total_visitors updated: ${summary.visitorsFixed}`);
    console.log(`post_link edges rebuilt: ${summary.linksRebuilt}`);
    console.log(`not_found_log pruned: ${summary.notFoundPruned}`);
    console.log(
      `expired pending newsletter subscribers pruned: ${summary.pendingSubscribersPruned}`,
    );
    console.log(`friend_feed_item pruned: ${summary.friendFeedItemsPruned}`);
    console.log(
      "post_search & bookmark_search FTS5 indexes rebuilt + vacuum/optimize: ok",
    );
  } finally {
    db.close();
  }
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  try {
    main();
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
