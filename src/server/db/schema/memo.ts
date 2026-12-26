import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";
import type { ContentVisibility } from "./post";

export const memo = sqliteTable(
  "memo",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    content: text("content").notNull(),
    imagesJson: text("images_json", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    tags: text("tags").notNull().default(""),
    mood: text("mood").notNull().default(""),
    isPinned: booleanColumn("is_pinned", false),
    isPublic: booleanColumn("is_public", true),
    visibility: text("visibility")
      .$type<ContentVisibility>()
      .notNull()
      .default("public"),
    accessPasswordHash: text("access_password_hash").notNull().default(""),
    accessHint: text("access_hint").notNull().default(""),
    likes: integer("likes").notNull().default(0),
    commentCount: integer("comment_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_memo_public_pinned_created").on(
      t.isPublic,
      t.isPinned,
      t.createdAt,
    ),
  ],
);
