import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export type BookStatus = "reading" | "read" | "wish" | "dropped";

export const book = sqliteTable(
  "book",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    author: text("author").notNull().default(""),
    isbn: text("isbn").notNull().default(""),
    cover: text("cover").notNull().default(""),
    status: text("status").$type<BookStatus>().notNull().default("reading"),
    rating: integer("rating").notNull().default(0),
    progress: text("progress").notNull().default(""),
    category: text("category").notNull().default(""),
    review: text("review").notNull().default(""),
    quote: text("quote").notNull().default(""),
    noteSlug: text("note_slug").notNull().default(""),
    externalUrl: text("external_url").notNull().default(""),
    startedAt: text("started_at").notNull().default(""),
    finishedAt: text("finished_at").notNull().default(""),
    isPinned: booleanColumn("is_pinned", false),
    isVisible: booleanColumn("is_visible", true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_book_visible_status_sort").on(
      t.isVisible,
      t.status,
      t.isPinned,
      t.sortOrder,
      t.id,
    ),
  ],
);
