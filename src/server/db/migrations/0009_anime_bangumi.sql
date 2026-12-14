-- Bangumi anime collection sync tables (Plan B: dedicated SQLite tables)
-- Stores synced anime entries alongside preserved local editorial annotations,
-- plus singleton sync status and cached Bangumi user profile metadata.

CREATE TABLE IF NOT EXISTS anime_item (
  subject_id INTEGER PRIMARY KEY,
  subject_type INTEGER NOT NULL DEFAULT 2,
  status TEXT NOT NULL,
  name TEXT NOT NULL,
  name_cn TEXT NOT NULL DEFAULT '',
  short_summary TEXT NOT NULL DEFAULT '',
  air_date TEXT NOT NULL DEFAULT '',
  air_year INTEGER,
  eps INTEGER NOT NULL DEFAULT 0,
  ep_status INTEGER NOT NULL DEFAULT 0,
  user_rate INTEGER NOT NULL DEFAULT 0,
  bgm_score REAL NOT NULL DEFAULT 0,
  bgm_rank INTEGER NOT NULL DEFAULT 0,
  user_comment TEXT NOT NULL DEFAULT '',
  user_tags_json TEXT NOT NULL DEFAULT '[]',
  subject_tags_json TEXT NOT NULL DEFAULT '[]',
  cover_large TEXT NOT NULL DEFAULT '',
  cover_common TEXT NOT NULL DEFAULT '',
  cover_medium TEXT NOT NULL DEFAULT '',
  is_private INTEGER NOT NULL DEFAULT 0,
  bgm_updated_at INTEGER NOT NULL,
  custom_note TEXT NOT NULL DEFAULT '',
  custom_cover_url TEXT NOT NULL DEFAULT '',
  badge TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_anime_item_status_updated
  ON anime_item(status, bgm_updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_anime_item_pinned_rate
  ON anime_item(pinned DESC, user_rate DESC, bgm_updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_anime_item_hidden
  ON anime_item(hidden);

CREATE TABLE IF NOT EXISTS anime_sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  target_username TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'never',
  profile_json TEXT,
  stats_json TEXT,
  last_error TEXT,
  synced_at INTEGER,
  attempted_at INTEGER,
  updated_at INTEGER NOT NULL
);
