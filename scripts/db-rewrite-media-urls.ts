import fs from "node:fs";
import path from "node:path";
import { openDatabase } from "../src/server/db/open";

function parseArgs(argv: string[]) {
  let dbPath = process.env.DATABASE_PATH || "./data/folio.db";
  let sourceOrigin = "";
  let targetPrefix = "/m";
  let dryRun = false;
  let setPublicBase = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--set-public-base") {
      setPublicBase = true;
    } else if (arg === "--db" && argv[i + 1]) {
      dbPath = argv[++i]!;
    } else if (arg === "--source" && argv[i + 1]) {
      sourceOrigin = argv[++i]!.replace(/\/+$/, "");
    } else if (arg === "--target" && argv[i + 1]) {
      targetPrefix = argv[++i]!.replace(/\/+$/, "");
    }
  }

  return { dbPath, sourceOrigin, targetPrefix, dryRun, setPublicBase };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const TARGET_COLUMNS: Array<{ table: string; pk: string; columns: string[] }> = [
  { table: "site_setting", pk: "key", columns: ["value_json"] },
  { table: "media", pk: "id", columns: ["url"] },
  { table: "post", pk: "id", columns: ["cover", "content"] },
  { table: "post_draft", pk: "post_id", columns: ["snapshot_json"] },
  { table: "post_revision", pk: "id", columns: ["snapshot_json"] },
  { table: "memo", pk: "id", columns: ["content", "images_json"] },
  { table: "album", pk: "id", columns: ["cover"] },
  { table: "photo", pk: "id", columns: ["url"] },
  { table: "project", pk: "id", columns: ["cover"] },
  { table: "bookmark", pk: "id", columns: ["icon"] },
  { table: "friend_link", pk: "id", columns: ["avatar"] },
  { table: "music_playlist", pk: "id", columns: ["cover"] },
  { table: "music_track", pk: "id", columns: ["cover", "audio_url"] },
];

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.sourceOrigin) {
    throw new Error(
      "Usage: tsx scripts/db-rewrite-media-urls.ts --source https://img.example.com [--target /m] [--db ./data/folio.db] [--dry-run] [--set-public-base]",
    );
  }
  const resolvedDbPath = path.resolve(opts.dbPath);
  if (!fs.existsSync(resolvedDbPath)) {
    throw new Error(`Database not found: ${resolvedDbPath}`);
  }

  const pattern = new RegExp(
    `${escapeRegExp(opts.sourceOrigin)}/file/`,
    "gi",
  );
  const replacement = `${opts.targetPrefix}/`;

  const db = openDatabase(resolvedDbPath, { fileMustExist: true });
  try {

    const changes: Array<{
      table: string;
      column: string;
      rowId: string | number;
    }> = [];

    const run = db.transaction(() => {
      for (const spec of TARGET_COLUMNS) {
        const tableExists = db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
          )
          .get(spec.table);
        if (!tableExists) continue;

        const rows = db
          .prepare(
            `SELECT ${spec.pk} AS _pk, ${spec.columns.join(", ")} FROM ${spec.table}`,
          )
          .all() as Array<Record<string, unknown>>;

        for (const row of rows) {
          const pkVal = row._pk as string | number;
          for (const col of spec.columns) {
            const val = row[col];
            if (typeof val !== "string") continue;
            if (!pattern.test(val)) {
              pattern.lastIndex = 0;
              continue;
            }
            pattern.lastIndex = 0;
            const nextVal = val.replace(pattern, replacement);
            if (nextVal !== val) {
              changes.push({ table: spec.table, column: col, rowId: pkVal });
              if (!opts.dryRun) {
                db.prepare(
                  `UPDATE ${spec.table} SET ${col} = ? WHERE ${spec.pk} = ?`,
                ).run(nextVal, pkVal);
              }
            }
          }
        }
      }

      if (opts.setPublicBase && !opts.dryRun) {
        const hasCol = db
          .prepare("PRAGMA table_info(imagebed_setting)")
          .all() as Array<{ name: string }>;
        if (hasCol.some((c) => c.name === "public_base_url")) {
          db.prepare(
            "UPDATE imagebed_setting SET public_base_url = ? WHERE id = 1",
          ).run(opts.targetPrefix);
        }
      }
    });

    run();

    console.log(
      JSON.stringify(
        {
          dryRun: opts.dryRun,
          dbPath: opts.dbPath,
          source: `${opts.sourceOrigin}/file/`,
          target: replacement,
          setPublicBase: opts.setPublicBase,
          updatedFields: changes.length,
          details: changes,
        },
        null,
        2,
      ),
    );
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
