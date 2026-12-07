import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { booleanColumn, createdAt, updatedAt } from "./columns";

export type MusicPlaylistSourceMode = "tracks" | "netease" | "both";

export const musicPlaylist = sqliteTable(
  "music_playlist",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description").notNull().default(""),
    cover: text("cover").notNull().default(""),
    sourceMode: text("source_mode")
      .$type<MusicPlaylistSourceMode>()
      .notNull()
      .default("tracks"),
    neteasePlaylistId: text("netease_playlist_id").notNull().default(""),
    neteaseSongIds: text("netease_song_ids").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: booleanColumn("is_visible", true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_music_playlist_visible_sort").on(
      t.isVisible,
      t.sortOrder,
      t.id,
    ),
  ],
);

export const musicTrack = sqliteTable(
  "music_track",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    playlistId: integer("playlist_id").references(() => musicPlaylist.id, {
      onDelete: "set null",
    }),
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
  (t) => [
    index("idx_music_track_visible_sort").on(t.isVisible, t.sortOrder),
    index("idx_music_track_playlist").on(
      t.playlistId,
      t.isVisible,
      t.sortOrder,
    ),
  ],
);
