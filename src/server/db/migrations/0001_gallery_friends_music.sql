-- Folio migration 0001: Photo albums, friend links, and study music tracks
-- Immutable once applied (verified by SHA-256 in __migrations).

CREATE TABLE IF NOT EXISTS "album" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "description" TEXT NOT NULL DEFAULT '',
  "cover" TEXT NOT NULL DEFAULT '',
  "photo_count" INTEGER NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_public" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_album_public_sort"
  ON "album" ("is_public", "sort_order");

CREATE TABLE IF NOT EXISTS "photo" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "album_id" INTEGER NOT NULL REFERENCES "album"("id") ON DELETE CASCADE,
  "title" TEXT NOT NULL DEFAULT '',
  "caption" TEXT NOT NULL DEFAULT '',
  "url" TEXT NOT NULL,
  "remote_path" TEXT NOT NULL DEFAULT '',
  "width" INTEGER NOT NULL DEFAULT 0,
  "height" INTEGER NOT NULL DEFAULT 0,
  "size_bytes" INTEGER NOT NULL DEFAULT 0,
  "mime" TEXT NOT NULL DEFAULT '',
  "location" TEXT NOT NULL DEFAULT '',
  "camera" TEXT NOT NULL DEFAULT '',
  "taken_at" TEXT NOT NULL DEFAULT '',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_photo_album_sort"
  ON "photo" ("album_id", "sort_order", "created_at");

CREATE TABLE IF NOT EXISTS "friend_link" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "name" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "avatar" TEXT NOT NULL DEFAULT '',
  "description" TEXT NOT NULL DEFAULT '',
  "category" TEXT NOT NULL DEFAULT '友邻',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_visible" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_friend_link_visible_sort"
  ON "friend_link" ("is_visible", "sort_order");

CREATE TABLE IF NOT EXISTS "music_track" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "title" TEXT NOT NULL,
  "artist" TEXT NOT NULL DEFAULT '未知音乐人',
  "album" TEXT NOT NULL DEFAULT '',
  "cover" TEXT NOT NULL DEFAULT '',
  "audio_url" TEXT NOT NULL,
  "duration_seconds" INTEGER NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_visible" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_music_track_visible_sort"
  ON "music_track" ("is_visible", "sort_order");
