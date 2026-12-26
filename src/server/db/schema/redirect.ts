import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export type RedirectStatusCode = 301 | 302;

export const redirectRule = sqliteTable(
  "redirect_rule",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sourcePath: text("source_path").notNull().unique(),
    targetUrl: text("target_url").notNull(),
    statusCode: integer("status_code")
      .$type<RedirectStatusCode>()
      .notNull()
      .default(301),
    hitCount: integer("hit_count").notNull().default(0),
    isEnabled: booleanColumn("is_enabled", true),
    note: text("note").notNull().default(""),
    lastHitAt: integer("last_hit_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_redirect_rule_enabled_source").on(t.isEnabled, t.sourcePath),
  ],
);

export const notFoundLog = sqliteTable(
  "not_found_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    path: text("path").notNull().unique(),
    hitCount: integer("hit_count").notNull().default(1),
    lastReferrerHost: text("last_referrer_host").notNull().default(""),
    firstSeenAt: createdAt("first_seen_at"),
    lastSeenAt: createdAt("last_seen_at"),
  },
  (t) => [index("idx_not_found_log_hits").on(t.hitCount, t.lastSeenAt)],
);
