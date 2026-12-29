ALTER TABLE creator_settings
  ADD COLUMN IF NOT EXISTS overlay_appearance JSONB NOT NULL
  DEFAULT '{"width":560,"textSize":20,"style":"elegant"}'::jsonb;
