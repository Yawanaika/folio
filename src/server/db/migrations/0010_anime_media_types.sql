-- Extend anime_item to support Bangumi books (subject_type=1, manga/light novel)
-- and real-life shows/movies (subject_type=6) alongside anime (subject_type=2).

ALTER TABLE anime_item ADD COLUMN volumes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE anime_item ADD COLUMN vol_status INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_anime_item_type_status_updated
  ON anime_item(subject_type, status, bgm_updated_at DESC);
