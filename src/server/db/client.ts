import "server-only";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import {
  drizzle,
  type BetterSQLite3Database,
} from "drizzle-orm/better-sqlite3";
import { env } from "@/server/env";
import { openDatabase } from "./open";
import * as schema from "./schema";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

const globalForDb = globalThis as unknown as {
  __folioSqlite?: Database.Database;
  __folioDrizzle?: AppDatabase;
};

let sqliteInstance: Database.Database | undefined;
let drizzleInstance: AppDatabase | undefined;

export function createDb(sqlite: Database.Database): AppDatabase {
  return drizzle(sqlite, { schema });
}

function open(): Database.Database {
  const file = path.resolve(env.DATABASE_PATH);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return openDatabase(file);
}

/**
 * Created lazily on first use rather than at import time so `next build` works
 * without a mounted database volume.
 */
export function getSqlite(): Database.Database {
  if (globalForDb.__folioSqlite) return globalForDb.__folioSqlite;
  if (!sqliteInstance) sqliteInstance = open();
  if (env.NODE_ENV !== "production") {
    globalForDb.__folioSqlite = sqliteInstance;
  }
  return sqliteInstance;
}

export function getDb(): AppDatabase {
  if (globalForDb.__folioDrizzle) return globalForDb.__folioDrizzle;
  if (!drizzleInstance) drizzleInstance = createDb(getSqlite());
  if (env.NODE_ENV !== "production") {
    globalForDb.__folioDrizzle = drizzleInstance;
  }
  return drizzleInstance;
}
