-- 0004_site_views.sql
-- Site-wide pageview tracking (deduplicated per path + visitor + UTC day)

CREATE TABLE IF NOT EXISTS site_visit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  visitor_key TEXT NOT NULL,
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_site_visit_path_visitor_day
  ON site_visit (path, visitor_key, day);

CREATE INDEX IF NOT EXISTS idx_site_visit_day
  ON site_visit (day);

CREATE TABLE IF NOT EXISTS site_metric (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO site_metric (key, value, updated_at)
VALUES (
  'total_views',
  COALESCE((SELECT SUM(views) FROM post), 0),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
);
