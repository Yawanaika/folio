import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export const externalLink = sqliteTable(
  "external_link",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    url: text("url").notNull(),
    description: text("description").notNull().default(""),
    icon: text("icon").notNull().default("link"),
    groupName: text("group_name").notNull().default(""),
    openInNewTab: booleanColumn("open_in_new_tab", true),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: booleanColumn("is_visible", true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_external_link_visible_sort").on(t.isVisible, t.sortOrder)],
);
