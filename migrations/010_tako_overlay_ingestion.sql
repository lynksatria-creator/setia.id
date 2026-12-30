ALTER TABLE creator_settings
  ADD COLUMN IF NOT EXISTS integration_overlay_token_hash TEXT;
