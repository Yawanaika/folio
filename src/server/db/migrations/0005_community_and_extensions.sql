-- 0005_community_and_extensions.sql
-- Bookmarks (+ FTS5), multi-playlist music, lightweight visit analytics, memos, and universal comments.

-- 1. Bookmarks + FTS5 trigram search index
CREATE TABLE IF NOT EXISTS "bookmark" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "category" TEXT NOT NULL DEFAULT '未分类',
  "icon" TEXT NOT NULL DEFAULT '',
  "tags" TEXT NOT NULL DEFAULT '',
  "is_featured" INTEGER NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_visible" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_bookmark_visible_cat_sort"
  ON "bookmark" ("is_visible", "category", "sort_order", "id");

CREATE VIRTUAL TABLE IF NOT EXISTS "bookmark_search" USING fts5(
  "title",
  "description",
  "category",
  "tags",
  "url",
  content = 'bookmark',
  content_rowid = 'id',
  tokenize = 'trigram'
);

CREATE TRIGGER IF NOT EXISTS "bookmark_search_ai" AFTER INSERT ON "bookmark" BEGIN
  INSERT INTO "bookmark_search" ("rowid", "title", "description", "category", "tags", "url")
  VALUES (
    new."id",
    new."title",
    coalesce(new."description", ''),
    coalesce(new."category", ''),
    coalesce(new."tags", ''),
    coalesce(new."url", '')
  );
END;

CREATE TRIGGER IF NOT EXISTS "bookmark_search_ad" AFTER DELETE ON "bookmark" BEGIN
  INSERT INTO "bookmark_search" ("bookmark_search", "rowid", "title", "description", "category", "tags", "url")
  VALUES (
    'delete',
    old."id",
    old."title",
    coalesce(old."description", ''),
    coalesce(old."category", ''),
    coalesce(old."tags", ''),
    coalesce(old."url", '')
  );
END;

CREATE TRIGGER IF NOT EXISTS "bookmark_search_au" AFTER UPDATE ON "bookmark" BEGIN
  INSERT INTO "bookmark_search" ("bookmark_search", "rowid", "title", "description", "category", "tags", "url")
  VALUES (
    'delete',
    old."id",
    old."title",
    coalesce(old."description", ''),
    coalesce(old."category", ''),
    coalesce(old."tags", ''),
    coalesce(old."url", '')
  );
  INSERT INTO "bookmark_search" ("rowid", "title", "description", "category", "tags", "url")
  VALUES (
    new."id",
    new."title",
    coalesce(new."description", ''),
    coalesce(new."category", ''),
    coalesce(new."tags", ''),
    coalesce(new."url", '')
  );
END;

-- 2. Multi-playlist music
CREATE TABLE IF NOT EXISTS "music_playlist" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "description" TEXT NOT NULL DEFAULT '',
  "cover" TEXT NOT NULL DEFAULT '',
  "source_mode" TEXT NOT NULL DEFAULT 'tracks',
  "netease_playlist_id" TEXT NOT NULL DEFAULT '',
  "netease_song_ids" TEXT NOT NULL DEFAULT '',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_visible" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_music_playlist_visible_sort"
  ON "music_playlist" ("is_visible", "sort_order", "id");

ALTER TABLE "music_track"
  ADD COLUMN "playlist_id" INTEGER REFERENCES "music_playlist"("id") ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "idx_music_track_playlist"
  ON "music_track" ("playlist_id", "is_visible", "sort_order");

-- 3. Lightweight visit analytics extensions on site_visit
ALTER TABLE "site_visit" ADD COLUMN "referrer_host" TEXT NOT NULL DEFAULT '';
ALTER TABLE "site_visit" ADD COLUMN "device_type" TEXT NOT NULL DEFAULT 'desktop';
ALTER TABLE "site_visit" ADD COLUMN "hit_count" INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS "idx_site_visit_day_visitor"
  ON "site_visit" ("day", "visitor_key");
CREATE INDEX IF NOT EXISTS "idx_site_visit_path"
  ON "site_visit" ("path");
CREATE INDEX IF NOT EXISTS "idx_site_visit_referrer"
  ON "site_visit" ("referrer_host");

INSERT OR IGNORE INTO "site_metric" ("key", "value", "updated_at")
VALUES (
  'total_visitors',
  COALESCE((SELECT COUNT(DISTINCT "visitor_key") FROM "site_visit"), 0),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
);

-- 4. Memos (short thoughts / microblog stream)
CREATE TABLE IF NOT EXISTS "memo" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "content" TEXT NOT NULL,
  "images_json" TEXT NOT NULL DEFAULT '[]',
  "tags" TEXT NOT NULL DEFAULT '',
  "mood" TEXT NOT NULL DEFAULT '',
  "is_pinned" INTEGER NOT NULL DEFAULT 0,
  "is_public" INTEGER NOT NULL DEFAULT 1,
  "likes" INTEGER NOT NULL DEFAULT 0,
  "comment_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_memo_public_pinned_created"
  ON "memo" ("is_public", "is_pinned", "created_at");

-- 5. Universal comments & guestbook
CREATE TABLE IF NOT EXISTS "comment" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" INTEGER NOT NULL DEFAULT 0,
  "parent_id" INTEGER REFERENCES "comment"("id") ON DELETE CASCADE,
  "author_name" TEXT NOT NULL,
  "author_email" TEXT NOT NULL DEFAULT '',
  "author_url" TEXT NOT NULL DEFAULT '',
  "avatar_hash" TEXT NOT NULL DEFAULT '',
  "content" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'approved',
  "is_admin" INTEGER NOT NULL DEFAULT 0,
  "visitor_key" TEXT NOT NULL DEFAULT '',
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_comment_target_status_created"
  ON "comment" ("target_type", "target_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "idx_comment_status_created"
  ON "comment" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "idx_comment_parent"
  ON "comment" ("parent_id");
