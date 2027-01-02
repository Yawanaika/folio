-- 0017: Audit performance indexes, memo tag index table, and post link target index

-- 1. Memo tag join table for SQL-filtered tag paging, feed filtering, and tag aggregation
CREATE TABLE IF NOT EXISTS "memo_tag" (
  "tag" TEXT NOT NULL,
  "tag_lower" TEXT NOT NULL,
  "memo_id" INTEGER NOT NULL REFERENCES "memo"("id") ON DELETE CASCADE,
  PRIMARY KEY ("tag", "memo_id")
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS "idx_memo_tag_lower_memo"
  ON "memo_tag" ("tag_lower", "memo_id");

CREATE INDEX IF NOT EXISTS "idx_memo_tag_memo_id"
  ON "memo_tag" ("memo_id");

ALTER TABLE "memo" ADD COLUMN "tags_indexed" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "idx_memo_tags_indexed"
  ON "memo" ("tags_indexed")
  WHERE "tags_indexed" = 0;

CREATE INDEX IF NOT EXISTS "idx_memo_public_vis_pinned_created_id"
  ON "memo" ("is_public", "visibility", "is_pinned" DESC, "created_at" DESC, "id" DESC);

-- 2. Normalized outgoing link target slugs for O(log N) backlink resolution
CREATE TABLE IF NOT EXISTS "post_link_target" (
  "source_post_id" INTEGER NOT NULL REFERENCES "post"("id") ON DELETE CASCADE,
  "target_slug" TEXT NOT NULL,
  PRIMARY KEY ("source_post_id", "target_slug")
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS "idx_post_link_target_slug"
  ON "post_link_target" ("target_slug", "source_post_id");

ALTER TABLE "post" ADD COLUMN "links_indexed" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "idx_post_links_indexed"
  ON "post" ("links_indexed")
  WHERE "links_indexed" = 0;

-- 3. Composite index eliminating temp B-tree sort on mixed post/note public listings
CREATE INDEX IF NOT EXISTS "idx_post_status_pinned_published_id_kind"
  ON "post" ("status", "is_pinned" DESC, "published_at" DESC, "id" DESC, "kind");
