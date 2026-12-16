-- Add per-media blur protection flag and default upload blur setting.
ALTER TABLE "media" ADD COLUMN "is_blurred" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS "idx_media_is_blurred" ON "media" ("is_blurred");

ALTER TABLE "imagebed_setting" ADD COLUMN "default_blur" INTEGER NOT NULL DEFAULT 0;
