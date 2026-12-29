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

const TARGET_COLUMNS: Array<{
  table: string;
  pk: string;
  columns: Array<{ name: string; json?: boolean }>;
  whereSql?: string;
}> = [
  {
    table: "site_setting",
    pk: "key",
    columns: [{ name: "value_json", json: true }],
    whereSql: `"key" NOT LIKE 'private.%'`,
  },
  { table: "media", pk: "id", columns: [{ name: "url" }] },
  {
    table: "post",
    pk: "id",
    columns: [{ name: "cover" }, { name: "summary" }, { name: "content" }],
  },
  {
    table: "post_draft",
    pk: "post_id",
    columns: [{ name: "snapshot_json", json: true }],
  },
  {
    table: "post_revision",
    pk: "id",
    columns: [{ name: "snapshot_json", json: true }],
  },
  {
    table: "memo",
    pk: "id",
    columns: [{ name: "content" }, { name: "images_json", json: true }],
  },
  { table: "album", pk: "id", columns: [{ name: "cover" }] },
  { table: "photo", pk: "id", columns: [{ name: "url" }] },
  { table: "project", pk: "id", columns: [{ name: "cover" }] },
  { table: "series", pk: "id", columns: [{ name: "cover" }] },
  { table: "book", pk: "id", columns: [{ name: "cover" }] },
  { table: "bookmark", pk: "id", columns: [{ name: "icon" }] },
  { table: "friend_link", pk: "id", columns: [{ name: "avatar" }] },
  { table: "music_playlist", pk: "id", columns: [{ name: "cover" }] },
  {
    table: "music_track",
    pk: "id",
    columns: [{ name: "cover" }, { name: "audio_url" }],
  },
  { table: "comment", pk: "id", columns: [{ name: "author_avatar" }] },
  { table: "anime_item", pk: "subject_id", columns: [{ name: "custom_cover_url" }] },
  { table: "user", pk: "id", columns: [{ name: "avatar" }] },
];

function rewriteStringValue(
  raw: string,
  pattern: RegExp,
  replacement: string,
): string {
  pattern.lastIndex = 0;
  return raw.replace(pattern, () => replacement);
}

function rewriteJsonValue(
  node: unknown,
  pattern: RegExp,
  replacement: string,
): { value: unknown; changed: boolean } {
  if (typeof node === "string") {
    const next = rewriteStringValue(node, pattern, replacement);
    return { value: next, changed: next !== node };
  }
  if (Array.isArray(node)) {
    let changed = false;
    const next = node.map((item) => {
      const res = rewriteJsonValue(item, pattern, replacement);
      if (res.changed) changed = true;
      return res.value;
    });
    return { value: next, changed };
  }
  if (node && typeof node === "object") {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      const res = rewriteJsonValue(v, pattern, replacement);
      if (res.changed) changed = true;
      out[k] = res.value;
    }
    return { value: out, changed };
  }
  return { value: node, changed: false };
}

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

        const colNames = spec.columns.map((c) => c.name).join(", ");
        const whereClause = spec.whereSql ? ` WHERE ${spec.whereSql}` : "";
        const rows = db
          .prepare(`SELECT ${spec.pk} AS _pk, ${colNames} FROM ${spec.table}${whereClause}`)
          .all() as Array<Record<string, unknown>>;

        for (const row of rows) {
          const pkVal = row._pk as string | number;
          for (const col of spec.columns) {
            const val = row[col.name];
            if (typeof val !== "string") continue;

            let nextVal = val;
            if (col.json) {
              try {
                const parsed: unknown = JSON.parse(val);
                const rewritten = rewriteJsonValue(parsed, pattern, replacement);
                if (rewritten.changed) {
                  nextVal = JSON.stringify(rewritten.value);
                }
              } catch {
                // Skip malformed JSON rather than corrupting via raw regex replace.
                continue;
              }
            } else {
              nextVal = rewriteStringValue(val, pattern, replacement);
            }

            if (nextVal !== val) {
              changes.push({ table: spec.table, column: col.name, rowId: pkVal });
              if (!opts.dryRun) {
                const hasUpdatedAt =
                  spec.table === "post" || spec.table === "memo";
                if (hasUpdatedAt) {
                  db.prepare(
                    `UPDATE ${spec.table} SET ${col.name} = ?, updated_at = ? WHERE ${spec.pk} = ?`,
                  ).run(nextVal, Date.now(), pkVal);
                } else {
                  db.prepare(
                    `UPDATE ${spec.table} SET ${col.name} = ? WHERE ${spec.pk} = ?`,
                  ).run(nextVal, pkVal);
                }
              }
            }
          }
        }
      }

      if (opts.setPublicBase && !opts.dryRun) {
        if (!opts.targetPrefix) {
          throw new Error(
            "--set-public-base requires a non-empty --target prefix (e.g. /m or https://cdn.example.com)",
          );
        }
        const hasCol = db
          .prepare("PRAGMA table_info(imagebed_setting)")
          .all() as Array<{ name: string }>;
        if (hasCol.some((c) => c.name === "public_base_url")) {
          db.prepare(
            "UPDATE imagebed_setting SET public_base_url = ?, updated_at = ? WHERE id = 1",
          ).run(opts.targetPrefix, Date.now());
        }
      }
    });

    run.immediate();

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
