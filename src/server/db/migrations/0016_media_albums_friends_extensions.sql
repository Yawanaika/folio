-- 0016: Locked albums (visibility + passphrase), optional WebP/AVIF image transcoding,
-- and friend-link self-application review queue.

ALTER TABLE album ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public';
ALTER TABLE album ADD COLUMN access_password_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE album ADD COLUMN access_hint TEXT NOT NULL DEFAULT '';

ALTER TABLE imagebed_setting ADD COLUMN convert_format TEXT NOT NULL DEFAULT 'original';
ALTER TABLE imagebed_setting ADD COLUMN convert_quality INTEGER NOT NULL DEFAULT 82;

ALTER TABLE friend_link ADD COLUMN status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE friend_link ADD COLUMN applicant_email TEXT NOT NULL DEFAULT '';
ALTER TABLE friend_link ADD COLUMN review_note TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_friend_link_status_sort
  ON friend_link (status, is_visible, sort_order);
