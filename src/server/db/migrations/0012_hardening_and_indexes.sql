-- 0012: Session revocation token_version, scoped FTS5 update triggers, and missing indexes

-- 1. Admin JWT revocation counter
ALTER TABLE "user" ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 1;

-- 2. Restrict FTS5 AFTER UPDATE triggers to indexed text columns only so
--    high-frequency counter updates (views / likes) never rebuild full trigrams.
DROP TRIGGER IF EXISTS "post_search_au";
CREATE TRIGGER "post_search_au" AFTER UPDATE OF "title", "summary", "content" ON "post"
WHEN old."title" IS NOT new."title"
  OR coalesce(old."summary", '') IS NOT coalesce(new."summary", '')
  OR coalesce(old."content", '') IS NOT coalesce(new."content", '')
BEGIN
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

DROP TRIGGER IF EXISTS "bookmark_search_au";
CREATE TRIGGER "bookmark_search_au" AFTER UPDATE OF "title", "description", "category", "tags", "url" ON "bookmark"
WHEN old."title" IS NOT new."title"
  OR coalesce(old."description", '') IS NOT coalesce(new."description", '')
  OR coalesce(old."category", '') IS NOT coalesce(new."category", '')
  OR coalesce(old."tags", '') IS NOT coalesce(new."tags", '')
  OR coalesce(old."url", '') IS NOT coalesce(new."url", '')
BEGIN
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

-- 3. Missing indexes to eliminate full scans & TEMP B-TREE sorts
CREATE INDEX IF NOT EXISTS "idx_site_visit_visitor" ON "site_visit" ("visitor_key");
CREATE INDEX IF NOT EXISTS "idx_post_kind_status_pinned_published" ON "post" ("kind", "status", "is_pinned", "published_at");
CREATE INDEX IF NOT EXISTS "idx_audit_log_created_id" ON "audit_log" ("created_at", "id");
CREATE INDEX IF NOT EXISTS "idx_bookmark_visible_featured_sort" ON "bookmark" ("is_visible", "is_featured", "sort_order", "created_at");
