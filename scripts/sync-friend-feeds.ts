import fs from "node:fs";
import path from "node:path";
import { openDatabase } from "../src/server/db/open";
import { syncFriendFeedsSqlite } from "../src/server/storage/friend-feed";

async function main() {
  if (process.env.SITE_READ_ONLY === "1" || process.env.SITE_READ_ONLY === "true") {
    console.log("SITE_READ_ONLY is enabled; skipping friend feed sync.");
    return;
  }

  const strict = process.argv.includes("--strict");
  const dbPath = path.resolve(process.env.DATABASE_PATH || "./data/folio.db");
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found: ${dbPath}`);
  }

  const db = openDatabase(dbPath);
  try {
    const summary = await syncFriendFeedsSqlite(db);
    console.log(`friend feeds synced: ${dbPath}`);
    console.log(
      `total=${summary.totalFeeds} succeeded=${summary.succeeded} failed=${summary.failed} upserted=${summary.itemsUpserted}`,
    );
    if (strict && summary.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
