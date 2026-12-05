import fs from "node:fs";
import path from "node:path";
import { runMigrations } from "../src/server/db/migrate";
import { openDatabase } from "../src/server/db/open";

function main() {
  const dbPath = path.resolve(process.env.DATABASE_PATH || "./data/folio.db");
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = openDatabase(dbPath);
  try {
    const result = runMigrations(db);
    const fkViolations = db.prepare("PRAGMA foreign_key_check").all();

    console.log(`database: ${dbPath}`);
    console.log(
      `applied (${result.applied.length}): ${result.applied.join(", ") || "none"}`,
    );
    console.log(
      `already applied (${result.alreadyApplied.length}): ${result.alreadyApplied.join(", ") || "none"}`,
    );

    if (fkViolations.length > 0) {
      throw new Error(
        `foreign_key_check failed with ${fkViolations.length} violation(s)`,
      );
    }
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
