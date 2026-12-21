-- Preview-only migration. Apply only to garantii-alerte-pro-preview after review.
ALTER TABLE pro_licenses ADD COLUMN device_hash TEXT;
ALTER TABLE pro_licenses ADD COLUMN last_checked_at TEXT;

CREATE TABLE IF NOT EXISTS pro_payment_orders (
  ref TEXT PRIMARY KEY,
  stripe_session_id TEXT UNIQUE,
  license_id TEXT,
  encrypted_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  paid_at TEXT,
  FOREIGN KEY (license_id) REFERENCES pro_licenses(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_pro_payment_orders_license_id
  ON pro_payment_orders(license_id);

CREATE TABLE IF NOT EXISTS pro_stripe_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  processed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_pro_stripe_events_processed_at
  ON pro_stripe_events(processed_at);
