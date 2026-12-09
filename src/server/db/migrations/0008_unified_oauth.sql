-- Unified multi-provider OAuth accounts (GitHub, Google, X, Telegram, LINUX DO)
-- supporting both visitor comment login and explicit admin login bindings.

CREATE TABLE IF NOT EXISTS oauth_account (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  profile_url TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  admin_user_id INTEGER REFERENCES user(id) ON DELETE SET NULL,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_oauth_account_provider_user
  ON oauth_account(provider, provider_user_id);

CREATE INDEX IF NOT EXISTS idx_oauth_account_admin_user
  ON oauth_account(admin_user_id);

ALTER TABLE comment ADD COLUMN oauth_account_id INTEGER REFERENCES oauth_account(id) ON DELETE SET NULL;
ALTER TABLE comment ADD COLUMN author_provider TEXT NOT NULL DEFAULT '';
ALTER TABLE comment ADD COLUMN author_profile_url TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_comment_oauth_account
  ON comment(oauth_account_id);

-- Backfill legacy github_user rows into oauth_account
INSERT OR IGNORE INTO oauth_account (
  provider,
  provider_user_id,
  username,
  display_name,
  email,
  avatar,
  profile_url,
  bio,
  last_login_at,
  created_at,
  updated_at
)
SELECT
  'github',
  CAST(github_id AS TEXT),
  login,
  name,
  '',
  avatar,
  CASE WHEN profile_url != '' THEN profile_url ELSE 'https://github.com/' || login END,
  bio,
  updated_at,
  created_at,
  updated_at
FROM github_user;

-- Backfill legacy GitHub comments with unified oauth_account_id and provider metadata
UPDATE comment
SET
  oauth_account_id = (
    SELECT oa.id
    FROM oauth_account oa
    JOIN github_user gu
      ON CAST(gu.github_id AS TEXT) = oa.provider_user_id
     AND oa.provider = 'github'
    WHERE gu.id = comment.github_user_id
  ),
  author_provider = 'github',
  author_profile_url = COALESCE(
    (
      SELECT CASE WHEN gu.profile_url != '' THEN gu.profile_url ELSE 'https://github.com/' || gu.login END
      FROM github_user gu
      WHERE gu.id = comment.github_user_id
    ),
    author_url
  )
WHERE github_user_id IS NOT NULL AND oauth_account_id IS NULL;
