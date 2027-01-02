import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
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
    tagsIndexed: booleanColumn("tags_indexed", false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_memo_public_pinned_created").on(
      t.isPublic,
      t.isPinned,
      t.createdAt,
    ),
    index("idx_memo_public_vis_pinned_created_id").on(
      t.isPublic,
      t.visibility,
      t.isPinned,
      t.createdAt,
      t.id,
    ),
  ],
);

export const memoTag = sqliteTable(
  "memo_tag",
  {
    tag: text("tag").notNull(),
    tagLower: text("tag_lower").notNull(),
    memoId: integer("memo_id")
      .notNull()
      .references(() => memo.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.tag, t.memoId] }),
    index("idx_memo_tag_lower_memo").on(t.tagLower, t.memoId),
    index("idx_memo_tag_memo_id").on(t.memoId),
  ],
);
