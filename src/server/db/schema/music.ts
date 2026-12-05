import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export const musicTrack = sqliteTable(
  "music_track",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    artist: text("artist").notNull().default("未知音乐人"),
    album: text("album").notNull().default(""),
    cover: text("cover").notNull().default(""),
    audioUrl: text("audio_url").notNull(),
    durationSeconds: integer("duration_seconds").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: booleanColumn("is_visible", true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_music_track_visible_sort").on(t.isVisible, t.sortOrder)],
);
