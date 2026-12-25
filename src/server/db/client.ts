import "server-only";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import {
  drizzle,
  type BetterSQLite3Database,
} from "drizzle-orm/better-sqlite3";
import { env } from "@/server/env";
import { registerDbConnection } from "@/server/cache/runtime-cache";
import { openDatabase } from "./open";
import * as schema from "./schema";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

const globalForDb = globalThis as unknown as {
  __folioSqlite?: Database.Database;
  __folioDrizzle?: AppDatabase;
  __folioShutdownHookRegistered?: boolean;
};

let sqliteInstance: Database.Database | undefined;
let drizzleInstance: AppDatabase | undefined;

export function createDb(sqlite: Database.Database): AppDatabase {
  const db = drizzle(sqlite, { schema });
  registerDbConnection(db, sqlite);
  return db;
}

function registerGracefulShutdown(): void {
  if (globalForDb.__folioShutdownHookRegistered) return;
  globalForDb.__folioShutdownHookRegistered = true;

  const closeCleanly = (signal: NodeJS.Signals) => {
    const conn = globalForDb.__folioSqlite ?? sqliteInstance;
    if (conn && conn.open) {
      try {
        conn.pragma("wal_checkpoint(TRUNCATE)");
      } catch {
        // Ignore checkpoint error during shutdown (e.g., read-only DB).
      }
      try {
        conn.close();
      } catch {
        // Ignore double-close errors.
      }
    }
    // Re-signal so the process exits cleanly with the expected status.
    process.off(signal, closeCleanly);
    process.kill(process.pid, signal);
  };

  process.once("SIGTERM", closeCleanly);
  process.once("SIGINT", closeCleanly);
}

function open(): Database.Database {
  const file = path.resolve(env.DATABASE_PATH);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  registerGracefulShutdown();
  return openDatabase(file);
}

/**
 * Created lazily on first use rather than at import time so `next build` works
 * without a mounted database volume. Always cached on `globalThis` (including
 * production) so split Next.js server chunks share one SQLite connection.
 */
export function getSqlite(): Database.Database {
  if (globalForDb.__folioSqlite && globalForDb.__folioSqlite.open) {
    return globalForDb.__folioSqlite;
  }
  if (!sqliteInstance || !sqliteInstance.open) {
    sqliteInstance = open();
  }
  globalForDb.__folioSqlite = sqliteInstance;
  return sqliteInstance;
}

export function getDb(): AppDatabase {
  if (globalForDb.__folioDrizzle && globalForDb.__folioSqlite?.open) {
    return globalForDb.__folioDrizzle;
  }
  drizzleInstance = createDb(getSqlite());
  globalForDb.__folioDrizzle = drizzleInstance;
  return drizzleInstance;
}
