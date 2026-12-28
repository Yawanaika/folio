import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";
import type { ContentVisibility } from "./post";

export const album = sqliteTable(
  "album",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description").notNull().default(""),
    cover: text("cover").notNull().default(""),
    photoCount: integer("photo_count").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    isPublic: booleanColumn("is_public", true),
    visibility: text("visibility")
      .$type<ContentVisibility>()
      .notNull()
      .default("public"),
    accessPasswordHash: text("access_password_hash").notNull().default(""),
    accessHint: text("access_hint").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_album_public_sort").on(t.isPublic, t.sortOrder)],
);

export const photo = sqliteTable(
  "photo",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    albumId: integer("album_id")
      .notNull()
      .references(() => album.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    caption: text("caption").notNull().default(""),
    url: text("url").notNull(),
    remotePath: text("remote_path").notNull().default(""),
    width: integer("width").notNull().default(0),
    height: integer("height").notNull().default(0),
    sizeBytes: integer("size_bytes").notNull().default(0),
    mime: text("mime").notNull().default(""),
    location: text("location").notNull().default(""),
    camera: text("camera").notNull().default(""),
    takenAt: text("taken_at").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("idx_photo_album_sort").on(t.albumId, t.sortOrder, t.createdAt),
    index("idx_photo_album_sort_id").on(t.albumId, t.sortOrder, t.id),
  ],
);
