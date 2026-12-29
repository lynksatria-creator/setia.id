CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'super_admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS otp_records (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('free_trial', 'monthly', 'five_months', 'annual')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'expired', 'cancelled')),
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscription_audits (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  administrator_id UUID NOT NULL REFERENCES accounts(id),
  reason TEXT NOT NULL,
  before_expires_at TIMESTAMPTZ,
  after_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS creator_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  voice TEXT NOT NULL,
  volume INTEGER NOT NULL CHECK (volume BETWEEN 0 AND 100),
  speech_rate NUMERIC(3,1) NOT NULL CHECK (speech_rate BETWEEN 0.5 AND 2.0),
  incoming_paused BOOLEAN NOT NULL DEFAULT false,
  overlay_position TEXT NOT NULL CHECK (overlay_position IN ('top', 'bottom')),
  muted_visual_alerts BOOLEAN NOT NULL DEFAULT true,
  wallpaper_url TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS queue_items (
  id TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  gifter TEXT NOT NULL,
  gift TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  time TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'speaking', 'played')),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gifts (
  id TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  gifter TEXT NOT NULL,
  gift TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  timestamp TIMESTAMPTZ NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('replay_available', 'marked_read')),
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS replay_metadata (
  gift_id TEXT PRIMARY KEY REFERENCES gifts(id) ON DELETE CASCADE,
  replay_count INTEGER NOT NULL DEFAULT 0,
  last_replayed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_gifts_timestamp ON gifts (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_gifts_account_timestamp ON gifts (account_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_queue_items_state ON queue_items (state);
CREATE INDEX IF NOT EXISTS idx_queue_items_account_state ON queue_items (account_id, state);
