-- 0014: Composite performance indexes to eliminate temp B-tree sorts and full scans

-- Covers filtered audit log list (`WHERE resource_type = ? ORDER BY created_at DESC, id DESC`)
CREATE INDEX IF NOT EXISTS "idx_audit_log_resource_created_id"
  ON "audit_log" ("resource_type", "created_at" DESC, "id" DESC);

-- Covers public posts/notes listing & RSS feeds (`WHERE status = 'published' AND kind IN (...) ORDER BY is_pinned DESC, published_at DESC, id DESC`)
CREATE INDEX IF NOT EXISTS "idx_post_status_kind_pinned_published_id"
  ON "post" ("status", "kind", "is_pinned" DESC, "published_at" DESC, "id" DESC);

-- Covers published pages & admin post lists (`ORDER BY updated_at DESC, id DESC`)
CREATE INDEX IF NOT EXISTS "idx_post_status_kind_updated_id"
  ON "post" ("status", "kind", "updated_at" DESC, "id" DESC);

-- Covers public photo queries ordered by sort_order ASC, id DESC
CREATE INDEX IF NOT EXISTS "idx_photo_album_sort_id"
  ON "photo" ("album_id", "sort_order" ASC, "id" DESC);

-- Covers public comment list (`WHERE target_type = ? AND target_id = ? AND status = 'approved' ORDER BY created_at, id`)
CREATE INDEX IF NOT EXISTS "idx_comment_target_status_parent_created_id"
  ON "comment" ("target_type", "target_id", "status", "parent_id", "created_at", "id");

-- Covers media listing filtered by storage & sorted by created_at DESC, id DESC
CREATE INDEX IF NOT EXISTS "idx_media_storage_created_id"
  ON "media" ("storage", "created_at" DESC, "id" DESC);
