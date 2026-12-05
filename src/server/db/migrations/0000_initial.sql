-- Folio P0 baseline schema
-- Immutable once applied (verified by SHA-256 in __migrations).

CREATE TABLE IF NOT EXISTS "user" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "username" TEXT NOT NULL UNIQUE,
  "password_hash" TEXT NOT NULL,
  "display_name" TEXT NOT NULL DEFAULT 'Owner',
  "avatar" TEXT NOT NULL DEFAULT '',
  "is_admin" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS "category" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "name" TEXT NOT NULL UNIQUE,
  "slug" TEXT NOT NULL UNIQUE,
  "description" TEXT NOT NULL DEFAULT '',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "post_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_category_sort_order"
  ON "category" ("sort_order");

CREATE TABLE IF NOT EXISTS "tag" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "name" TEXT NOT NULL UNIQUE,
  "slug" TEXT NOT NULL UNIQUE,
  "post_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS "post" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'post',
  "maturity" TEXT,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "summary" TEXT NOT NULL DEFAULT '',
  "content" TEXT NOT NULL DEFAULT '',
  "cover" TEXT NOT NULL DEFAULT '',
  "category_id" INTEGER REFERENCES "category"("id") ON DELETE SET NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "is_pinned" INTEGER NOT NULL DEFAULT 0,
  "views" INTEGER NOT NULL DEFAULT 0,
  "likes" INTEGER NOT NULL DEFAULT 0,
  "word_count" INTEGER NOT NULL DEFAULT 0,
  "reading_time" INTEGER NOT NULL DEFAULT 0,
  "published_at" INTEGER,
  "scheduled_at" INTEGER,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_post_kind_status_published"
  ON "post" ("kind", "status", "published_at");
CREATE INDEX IF NOT EXISTS "idx_post_category_status"
  ON "post" ("category_id", "status");
CREATE INDEX IF NOT EXISTS "idx_post_status_scheduled"
  ON "post" ("status", "scheduled_at");

CREATE TABLE IF NOT EXISTS "post_tag" (
  "post_id" INTEGER NOT NULL REFERENCES "post"("id") ON DELETE CASCADE,
  "tag_id" INTEGER NOT NULL REFERENCES "tag"("id") ON DELETE CASCADE,
  PRIMARY KEY ("post_id", "tag_id")
);

CREATE INDEX IF NOT EXISTS "idx_post_tag_tag"
  ON "post_tag" ("tag_id");

CREATE TABLE IF NOT EXISTS "post_draft" (
  "post_id" INTEGER PRIMARY KEY NOT NULL REFERENCES "post"("id") ON DELETE CASCADE,
  "snapshot_json" TEXT NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS "post_revision" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "post_id" INTEGER NOT NULL REFERENCES "post"("id") ON DELETE CASCADE,
  "snapshot_json" TEXT NOT NULL,
  "created_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_post_revision_post_created"
  ON "post_revision" ("post_id", "created_at");

CREATE TABLE IF NOT EXISTS "post_link" (
  "source_post_id" INTEGER NOT NULL REFERENCES "post"("id") ON DELETE CASCADE,
  "target_post_id" INTEGER NOT NULL REFERENCES "post"("id") ON DELETE CASCADE,
  PRIMARY KEY ("source_post_id", "target_post_id")
);

CREATE INDEX IF NOT EXISTS "idx_post_link_target"
  ON "post_link" ("target_post_id");

CREATE TABLE IF NOT EXISTS "like_record" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" INTEGER NOT NULL,
  "visitor_key" TEXT NOT NULL,
  "created_at" INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_like_record_target_visitor"
  ON "like_record" ("target_type", "target_id", "visitor_key");
CREATE INDEX IF NOT EXISTS "idx_like_record_created"
  ON "like_record" ("created_at");

CREATE TABLE IF NOT EXISTS "post_view" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "post_id" INTEGER NOT NULL REFERENCES "post"("id") ON DELETE CASCADE,
  "visitor_key" TEXT NOT NULL,
  "day" TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_post_view_post_visitor_day"
  ON "post_view" ("post_id", "visitor_key", "day");
CREATE INDEX IF NOT EXISTS "idx_post_view_day"
  ON "post_view" ("day");

CREATE TABLE IF NOT EXISTS "media" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "storage" TEXT NOT NULL DEFAULT 'imagebed',
  "remote_path" TEXT NOT NULL UNIQUE,
  "url" TEXT NOT NULL,
  "upload_channel" TEXT NOT NULL DEFAULT 'default',
  "upload_folder" TEXT NOT NULL DEFAULT '',
  "mime" TEXT NOT NULL,
  "width" INTEGER NOT NULL DEFAULT 0,
  "height" INTEGER NOT NULL DEFAULT 0,
  "size_bytes" INTEGER NOT NULL DEFAULT 0,
  "created_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_media_created_at"
  ON "media" ("created_at");

CREATE TABLE IF NOT EXISTS "imagebed_setting" (
  "id" INTEGER PRIMARY KEY NOT NULL,
  "enabled" INTEGER NOT NULL DEFAULT 0,
  "base_url" TEXT NOT NULL DEFAULT '',
  "auth_mode" TEXT NOT NULL DEFAULT 'token',
  "api_secret_enc" TEXT NOT NULL DEFAULT '',
  "upload_channel" TEXT NOT NULL DEFAULT 'default',
  "channel_name" TEXT NOT NULL DEFAULT '',
  "upload_folder" TEXT NOT NULL DEFAULT '',
  "updated_at" INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS "site_setting" (
  "key" TEXT PRIMARY KEY NOT NULL,
  "value_json" TEXT NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS "audit_log" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "actor_id" INTEGER REFERENCES "user"("id") ON DELETE SET NULL,
  "action" TEXT NOT NULL,
  "resource_type" TEXT NOT NULL,
  "resource_id" TEXT NOT NULL DEFAULT '',
  "metadata_json" TEXT,
  "created_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_audit_log_created_at"
  ON "audit_log" ("created_at");
CREATE INDEX IF NOT EXISTS "idx_audit_log_resource"
  ON "audit_log" ("resource_type", "resource_id");

-- Full-text search index (FTS5 external content + trigram tokenizer for CJK & Latin substring match)
CREATE VIRTUAL TABLE IF NOT EXISTS "post_search" USING fts5(
  "title",
  "summary",
  "content",
  content = 'post',
  content_rowid = 'id',
  tokenize = 'trigram'
);

CREATE TRIGGER IF NOT EXISTS "post_search_ai" AFTER INSERT ON "post" BEGIN
  INSERT INTO "post_search" ("rowid", "title", "summary", "content")
  VALUES (
    new."id",
    new."title",
    coalesce(new."summary", ''),
    coalesce(new."content", '')
  );
END;

CREATE TRIGGER IF NOT EXISTS "post_search_ad" AFTER DELETE ON "post" BEGIN
  INSERT INTO "post_search" ("post_search", "rowid", "title", "summary", "content")
  VALUES (
    'delete',
    old."id",
    old."title",
    coalesce(old."summary", ''),
    coalesce(old."content", '')
  );
END;

CREATE TRIGGER IF NOT EXISTS "post_search_au" AFTER UPDATE ON "post" BEGIN
  INSERT INTO "post_search" ("post_search", "rowid", "title", "summary", "content")
  VALUES (
    'delete',
    old."id",
    old."title",
    coalesce(old."summary", ''),
    coalesce(old."content", '')
  );
  INSERT INTO "post_search" ("rowid", "title", "summary", "content")
  VALUES (
    new."id",
    new."title",
    coalesce(new."summary", ''),
    coalesce(new."content", '')
  );
END;

-- Seed single-row imagebed_setting and initial site defaults
INSERT OR IGNORE INTO "imagebed_setting" (
  "id",
  "enabled",
  "base_url",
  "auth_mode",
  "api_secret_enc",
  "upload_channel",
  "channel_name",
  "upload_folder",
  "updated_at"
) VALUES (
  1,
  0,
  '',
  'token',
  '',
  'default',
  '',
  '',
  CAST(unixepoch('now') * 1000 AS INTEGER)
);

INSERT OR IGNORE INTO "site_setting" ("key", "value_json", "updated_at") VALUES
  ('site.title', '"Folio"', CAST(unixepoch('now') * 1000 AS INTEGER)),
  ('site.subtitle', '"A minimal, fast personal blog and digital garden."', CAST(unixepoch('now') * 1000 AS INTEGER)),
  ('site.author', '"Owner"', CAST(unixepoch('now') * 1000 AS INTEGER)),
  ('site.language', '"zh-CN"', CAST(unixepoch('now') * 1000 AS INTEGER));
