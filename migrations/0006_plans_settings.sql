-- Additive package catalog and non-secret system settings foundation.
-- No subscriptions, payments, Node features, or wallet history are activated by this migration.
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT NOT NULL PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_settings_key
  ON app_settings(setting_key);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_code TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_amount TEXT NOT NULL DEFAULT '0',
  price_currency TEXT NOT NULL DEFAULT 'PI' CHECK (price_currency = 'PI'),
  billing_period TEXT NOT NULL DEFAULT 'monthly'
    CHECK (billing_period IN ('monthly','yearly','lifetime')),
  wallet_limit INTEGER NOT NULL DEFAULT 1 CHECK (wallet_limit BETWEEN 0 AND 10000),
  node_limit INTEGER NOT NULL DEFAULT 0 CHECK (node_limit = 0),
  history_limit INTEGER NOT NULL DEFAULT 400 CHECK (history_limit BETWEEN 1 AND 1000000),
  features_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0,1)),
  is_public INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_plans_code ON plans(plan_code);
CREATE INDEX IF NOT EXISTS idx_plans_visibility
  ON plans(is_active,is_public,sort_order,id);
