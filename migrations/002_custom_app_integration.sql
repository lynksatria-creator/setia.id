ALTER TABLE creator_settings
  ADD COLUMN IF NOT EXISTS integration_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS integration_provider TEXT NOT NULL DEFAULT 'Aplikasi custom',
  ADD COLUMN IF NOT EXISTS integration_webhook_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS integration_api_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS integration_api_key TEXT NOT NULL DEFAULT '';
