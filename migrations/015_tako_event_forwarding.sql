ALTER TABLE creator_settings
  ADD COLUMN IF NOT EXISTS tako_event_forwarding_enabled BOOLEAN NOT NULL DEFAULT true;
