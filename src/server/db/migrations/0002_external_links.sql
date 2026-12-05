-- Folio migration 0002: External links dropdown navigation
-- Immutable once applied (verified by SHA-256 in __migrations).

CREATE TABLE IF NOT EXISTS "external_link" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "icon" TEXT NOT NULL DEFAULT 'link',
  "group_name" TEXT NOT NULL DEFAULT '',
  "open_in_new_tab" INTEGER NOT NULL DEFAULT 1,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_visible" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_external_link_visible_sort"
  ON "external_link" ("is_visible", "sort_order");
