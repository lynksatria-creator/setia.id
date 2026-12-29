ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS checkout_url TEXT,
  ADD COLUMN IF NOT EXISTS checkout_transaction_id TEXT,
  ADD COLUMN IF NOT EXISTS checkout_order_id TEXT;
