-- Additive tables for Pi Testnet monthly BASIC billing; existing wallet/history records are untouched.
CREATE TABLE IF NOT EXISTS pi_billing_payments (
 payment_id TEXT PRIMARY KEY, uid TEXT NOT NULL, plan_code TEXT NOT NULL CHECK(plan_code='BASIC'),
 amount TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'PI', to_address TEXT,
 billing_period_months INTEGER NOT NULL DEFAULT 1,
 status TEXT NOT NULL CHECK(status IN ('approved','completed','cancelled','failed')),
 txid TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pi_billing_payments_uid ON pi_billing_payments(uid,created_at);
CREATE TABLE IF NOT EXISTS pi_subscriptions (
 uid TEXT PRIMARY KEY, plan_code TEXT NOT NULL DEFAULT 'FREE' CHECK(plan_code IN ('FREE','BASIC')),
 expires_at TEXT, last_payment_id TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
