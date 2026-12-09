-- Add optional public media base URL / path prefix (e.g. "/m") to imagebed_setting
-- so all uploaded and rendered internal media links can be served via the site's own domain.
ALTER TABLE imagebed_setting ADD COLUMN public_base_url TEXT NOT NULL DEFAULT '';
