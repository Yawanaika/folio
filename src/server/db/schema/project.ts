import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export const project = sqliteTable(
  "project",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    tagline: text("tagline").notNull().default(""),
    description: text("description").notNull().default(""),
    cover: text("cover").notNull().default(""),
    repoUrl: text("repo_url").notNull().default(""),
    demoUrl: text("demo_url").notNull().default(""),
    techStack: text("tech_stack").notNull().default(""),
    status: text("status").notNull().default("active"),
    period: text("period").notNull().default(""),
    isFeatured: booleanColumn("is_featured", false),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: booleanColumn("is_visible", true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_project_visible_featured_sort").on(
      t.isVisible,
      t.isFeatured,
      t.sortOrder,
    ),
  ],
);
