-- Migration 0013: Login brute-force lockout, TOTP 2FA, comment email opt-out, and friend link health checks.

ALTER TABLE "user" ADD COLUMN "totp_secret_enc" TEXT NOT NULL DEFAULT '';
ALTER TABLE "user" ADD COLUMN "totp_enabled" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "user" ADD COLUMN "totp_recovery_hashes_json" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "user" ADD COLUMN "failed_login_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "user" ADD COLUMN "locked_until" INTEGER;

CREATE TABLE IF NOT EXISTS "comment_email_optout" (
  "email_hash" TEXT PRIMARY KEY NOT NULL,
  "created_at" INTEGER NOT NULL
);

ALTER TABLE "friend_link" ADD COLUMN "last_checked_at" INTEGER;
ALTER TABLE "friend_link" ADD COLUMN "last_status_code" INTEGER;
ALTER TABLE "friend_link" ADD COLUMN "last_check_ok" INTEGER;
ALTER TABLE "friend_link" ADD COLUMN "last_check_error" TEXT NOT NULL DEFAULT '';
