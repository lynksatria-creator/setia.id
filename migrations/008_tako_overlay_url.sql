ALTER TABLE creator_settings
  ADD COLUMN IF NOT EXISTS integration_overlay_url TEXT NOT NULL DEFAULT '';
