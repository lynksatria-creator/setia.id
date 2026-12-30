ALTER TABLE creator_settings
  ADD COLUMN IF NOT EXISTS studio_scene JSONB NOT NULL
  DEFAULT '{"enabled":false,"sources":[],"animation":"none","audioEnabled":false,"videoVolume":70}'::jsonb;
