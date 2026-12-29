ALTER TABLE creator_settings
  ADD COLUMN IF NOT EXISTS public_message TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_account_id
  ON auth_sessions (account_id);

CREATE TABLE IF NOT EXISTS public_overlay_tokens (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_one_free_trial
  ON subscriptions (account_id)
  WHERE plan_id = 'free_trial';
