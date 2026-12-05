-- Folio migration 0003: Projects showcase
-- Immutable once applied (verified by SHA-256 in __migrations).

CREATE TABLE IF NOT EXISTS "project" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "tagline" TEXT NOT NULL DEFAULT '',
  "description" TEXT NOT NULL DEFAULT '',
  "cover" TEXT NOT NULL DEFAULT '',
  "repo_url" TEXT NOT NULL DEFAULT '',
  "demo_url" TEXT NOT NULL DEFAULT '',
  "tech_stack" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'active',
  "period" TEXT NOT NULL DEFAULT '',
  "is_featured" INTEGER NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_visible" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_project_visible_featured_sort"
  ON "project" ("is_visible", "is_featured", "sort_order");
