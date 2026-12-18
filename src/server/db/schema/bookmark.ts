import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export const bookmark = sqliteTable(
  "bookmark",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    url: text("url").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("未分类"),
    icon: text("icon").notNull().default(""),
    tags: text("tags").notNull().default(""),
    isFeatured: booleanColumn("is_featured", false),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: booleanColumn("is_visible", true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_bookmark_visible_cat_sort").on(
      t.isVisible,
      t.category,
      t.sortOrder,
      t.id,
    ),
    index("idx_bookmark_visible_featured_sort").on(
      t.isVisible,
      t.isFeatured,
      t.sortOrder,
      t.createdAt,
    ),
  ],
);
