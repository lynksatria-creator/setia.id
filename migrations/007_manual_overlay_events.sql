CREATE TABLE IF NOT EXISTS overlay_manual_events (
  id TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  gifter TEXT NOT NULL,
  gift TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_overlay_manual_events_account_created
  ON overlay_manual_events (account_id, created_at DESC);
