-- 0015: Digital garden, reading, community, redirects, 404 analytics, and Passkey WebAuthn

-- 1. Series / Collections for long-form posts & notes
CREATE TABLE IF NOT EXISTS "series" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "cover" TEXT NOT NULL DEFAULT '',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_visible" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updated_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS "idx_series_visible_sort"
  ON "series" ("is_visible", "sort_order", "id");

-- 2. Extend post with series link & access visibility lock
ALTER TABLE "post" ADD COLUMN "series_id" INTEGER REFERENCES "series"("id") ON DELETE SET NULL;
ALTER TABLE "post" ADD COLUMN "series_order" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "post" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'public';
ALTER TABLE "post" ADD COLUMN "access_password_hash" TEXT NOT NULL DEFAULT '';
ALTER TABLE "post" ADD COLUMN "access_hint" TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS "idx_post_series_order"
  ON "post" ("series_id", "series_order", "published_at", "id");

-- 3. Extend memo with access visibility lock
ALTER TABLE "memo" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'public';
ALTER TABLE "memo" ADD COLUMN "access_password_hash" TEXT NOT NULL DEFAULT '';
ALTER TABLE "memo" ADD COLUMN "access_hint" TEXT NOT NULL DEFAULT '';

-- 4. Bookshelf & reading notes
CREATE TABLE IF NOT EXISTS "book" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "title" TEXT NOT NULL,
  "author" TEXT NOT NULL DEFAULT '',
  "isbn" TEXT NOT NULL DEFAULT '',
  "cover" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'reading',
  "rating" INTEGER NOT NULL DEFAULT 0,
  "progress" TEXT NOT NULL DEFAULT '',
  "category" TEXT NOT NULL DEFAULT '',
  "review" TEXT NOT NULL DEFAULT '',
  "quote" TEXT NOT NULL DEFAULT '',
  "note_slug" TEXT NOT NULL DEFAULT '',
  "external_url" TEXT NOT NULL DEFAULT '',
  "started_at" TEXT NOT NULL DEFAULT '',
  "finished_at" TEXT NOT NULL DEFAULT '',
  "is_pinned" INTEGER NOT NULL DEFAULT 0,
  "is_visible" INTEGER NOT NULL DEFAULT 1,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updated_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS "idx_book_visible_status_sort"
  ON "book" ("is_visible", "status", "is_pinned" DESC, "sort_order" ASC, "id" DESC);

-- 5. Friend RSS blogroll aggregation
ALTER TABLE "friend_link" ADD COLUMN "rss_url" TEXT NOT NULL DEFAULT '';
ALTER TABLE "friend_link" ADD COLUMN "rss_last_synced_at" INTEGER;
ALTER TABLE "friend_link" ADD COLUMN "rss_last_error" TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS "friend_feed_item" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "friend_id" INTEGER NOT NULL REFERENCES "friend_link"("id") ON DELETE CASCADE,
  "guid" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "summary" TEXT NOT NULL DEFAULT '',
  "published_at" INTEGER NOT NULL,
  "fetched_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_friend_feed_item_friend_guid"
  ON "friend_feed_item" ("friend_id", "guid");
CREATE INDEX IF NOT EXISTS "idx_friend_feed_published"
  ON "friend_feed_item" ("published_at" DESC, "id" DESC);

-- 6. Lightweight newsletter subscribers & broadcast log
CREATE TABLE IF NOT EXISTS "newsletter_subscriber" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "confirm_token_hash" TEXT NOT NULL DEFAULT '',
  "unsubscribe_token" TEXT NOT NULL UNIQUE,
  "confirmed_at" INTEGER,
  "unsubscribed_at" INTEGER,
  "created_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updated_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS "idx_newsletter_subscriber_status"
  ON "newsletter_subscriber" ("status", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "newsletter_broadcast" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "post_id" INTEGER REFERENCES "post"("id") ON DELETE SET NULL,
  "subject" TEXT NOT NULL,
  "recipient_count" INTEGER NOT NULL DEFAULT 0,
  "sent_count" INTEGER NOT NULL DEFAULT 0,
  "failed_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS "idx_newsletter_broadcast_created"
  ON "newsletter_broadcast" ("created_at" DESC);

-- 7. Site-wide 301/302 redirects & shortlinks
CREATE TABLE IF NOT EXISTS "redirect_rule" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "source_path" TEXT NOT NULL UNIQUE,
  "target_url" TEXT NOT NULL,
  "status_code" INTEGER NOT NULL DEFAULT 301,
  "hit_count" INTEGER NOT NULL DEFAULT 0,
  "is_enabled" INTEGER NOT NULL DEFAULT 1,
  "note" TEXT NOT NULL DEFAULT '',
  "last_hit_at" INTEGER,
  "created_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updated_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS "idx_redirect_rule_enabled_source"
  ON "redirect_rule" ("is_enabled", "source_path");

-- 8. 404 dead-link log for analytics & redirect suggestions
CREATE TABLE IF NOT EXISTS "not_found_log" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "path" TEXT NOT NULL UNIQUE,
  "hit_count" INTEGER NOT NULL DEFAULT 1,
  "last_referrer_host" TEXT NOT NULL DEFAULT '',
  "first_seen_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "last_seen_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS "idx_not_found_log_hits"
  ON "not_found_log" ("hit_count" DESC, "last_seen_at" DESC);

-- 9. WebAuthn Passkey credentials for admin passwordless login
CREATE TABLE IF NOT EXISTS "webauthn_credential" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "user_id" INTEGER NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "credential_id" TEXT NOT NULL UNIQUE,
  "public_key_spki" TEXT NOT NULL,
  "cose_alg" INTEGER NOT NULL DEFAULT -7,
  "counter" INTEGER NOT NULL DEFAULT 0,
  "transports_json" TEXT NOT NULL DEFAULT '[]',
  "label" TEXT NOT NULL DEFAULT 'Passkey',
  "aaguid" TEXT NOT NULL DEFAULT '',
  "last_used_at" INTEGER,
  "created_at" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS "idx_webauthn_credential_user"
  ON "webauthn_credential" ("user_id");
