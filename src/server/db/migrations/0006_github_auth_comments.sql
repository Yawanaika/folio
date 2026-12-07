-- 0006_github_auth_comments.sql
-- GitHub OAuth visitor accounts & avatar/account linkage on comments.

CREATE TABLE IF NOT EXISTS "github_user" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "github_id" INTEGER NOT NULL UNIQUE,
  "login" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "avatar" TEXT NOT NULL DEFAULT '',
  "profile_url" TEXT NOT NULL DEFAULT '',
  "bio" TEXT NOT NULL DEFAULT '',
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_github_user_login"
  ON "github_user" ("login");

ALTER TABLE "comment"
  ADD COLUMN "github_user_id" INTEGER REFERENCES "github_user"("id") ON DELETE SET NULL;
ALTER TABLE "comment"
  ADD COLUMN "author_avatar" TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS "idx_comment_github_user"
  ON "comment" ("github_user_id");
