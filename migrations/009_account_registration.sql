ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS password_hash TEXT,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS password_failed_attempts INTEGER NOT NULL DEFAULT 0
    CHECK (password_failed_attempts >= 0),
  ADD COLUMN IF NOT EXISTS password_locked_until TIMESTAMPTZ;

UPDATE accounts
SET display_name = split_part(email, '@', 1),
    email_verified_at = COALESCE(email_verified_at, created_at)
WHERE email_verified_at IS NULL OR display_name = '';

ALTER TABLE accounts
  ALTER COLUMN email_verified_at SET DEFAULT now(),
  ALTER COLUMN email_verified_at SET NOT NULL;

ALTER TABLE otp_records
  ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'login'
  CHECK (purpose IN ('login', 'registration'));

CREATE TABLE IF NOT EXISTS pending_registrations (
  email TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
