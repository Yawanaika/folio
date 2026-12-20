import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export const friendLink = sqliteTable(
  "friend_link",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    avatar: text("avatar").notNull().default(""),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("友邻"),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: booleanColumn("is_visible", true),
    lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
    lastStatusCode: integer("last_status_code"),
    lastCheckOk: integer("last_check_ok", { mode: "boolean" }),
    lastCheckError: text("last_check_error").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_friend_link_visible_sort").on(t.isVisible, t.sortOrder)],
);
