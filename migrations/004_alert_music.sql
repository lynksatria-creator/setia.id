ALTER TABLE creator_settings
  ADD COLUMN IF NOT EXISTS alert_music JSONB NOT NULL DEFAULT '{"tracks":[],"rules":[]}'::jsonb;

CREATE TABLE IF NOT EXISTS creator_audio_tracks (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/ogg', 'audio/webm')),
  audio_data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_creator_audio_tracks_account_id
  ON creator_audio_tracks (account_id, created_at DESC);
