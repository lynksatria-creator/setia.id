CREATE TABLE IF NOT EXISTS creator_video_clips (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('video/mp4', 'video/webm')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 26214400),
  video_data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (octet_length(video_data) = size_bytes)
);

CREATE INDEX IF NOT EXISTS idx_creator_video_clips_account_created
  ON creator_video_clips (account_id, created_at DESC);
