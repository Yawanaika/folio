import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type Database from "better-sqlite3";
import { hashPassword } from "../src/server/auth/password";
import { runMigrations } from "../src/server/db/migrate";
import { openDatabase } from "../src/server/db/open";

export function upsertAdminUser(
  db: Database.Database,
  params: {
    username: string;
    passwordHash: string;
    displayName: string;
    now?: number;
  },
): "updated" | "created" {
  const now = params.now ?? Date.now();
  const existing = db
    .prepare('SELECT "id" FROM "user" WHERE "username" = ?')
    .get(params.username) as { id: number } | undefined;

  if (existing) {
    db.prepare(
      'UPDATE "user" SET "password_hash" = ?, "display_name" = ?, "is_admin" = 1, "token_version" = "token_version" + 1, "failed_login_count" = 0, "locked_until" = NULL, "updated_at" = ? WHERE "id" = ?',
    ).run(params.passwordHash, params.displayName, now, existing.id);
    return "updated";
  }

  db.prepare(
    'INSERT INTO "user" ("username", "password_hash", "display_name", "avatar", "is_admin", "created_at", "updated_at") VALUES (?, ?, ?, ?, 1, ?, ?)',
  ).run(params.username, params.passwordHash, params.displayName, "", now, now);
  return "created";
}

function readAdminFallbackFromEnvLocal(): Record<string, string> {
  const envPath = path.resolve(".env.local");
  if (!fs.existsSync(envPath)) return {};

  const out: Record<string, string> = {};
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key.startsWith("ADMIN_")) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value) out[key] = value;
  }
  return out;
}

async function main() {
  const fallback = readAdminFallbackFromEnvLocal();
  const username = (
    process.env.ADMIN_USERNAME ||
    fallback.ADMIN_USERNAME ||
    ""
  ).trim();
  const password = process.env.ADMIN_PASSWORD || fallback.ADMIN_PASSWORD || "";
  const displayName = (
    process.env.ADMIN_DISPLAY_NAME ||
    fallback.ADMIN_DISPLAY_NAME ||
    "Owner"
  ).trim();

  if (!username) {
    throw new Error(
      "ADMIN_USERNAME is required. Example: ADMIN_USERNAME=admin ADMIN_PASSWORD='...' pnpm db:seed-admin",
    );
  }
  if (!password) {
    throw new Error(
      "ADMIN_PASSWORD is required (at least 12 characters). No default password is shipped.",
    );
  }

  const passwordHash = await hashPassword(password);
  const dbPath = path.resolve(process.env.DATABASE_PATH || "./data/folio.db");
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = openDatabase(dbPath);
  try {
    runMigrations(db);
    const action = upsertAdminUser(db, {
      username,
      passwordHash,
      displayName,
    });
    if (action === "updated") {
      console.log(
        `Updated admin password (revoked active sessions & cleared lockout) for "${username}" in ${dbPath}`,
      );
    } else {
      console.log(`Created admin user "${username}" in ${dbPath}`);
    }
  } finally {
    db.close();
  }
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
