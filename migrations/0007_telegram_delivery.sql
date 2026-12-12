-- Pi Monitor v1.5 Telegram delivery. Strictly additive: never alters or deletes legacy telegram_queue.
CREATE TABLE IF NOT EXISTS pi_telegram_links (
  uid TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL UNIQUE,
  telegram_username TEXT NOT NULL DEFAULT '',
  linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS pi_telegram_link_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  invalidated_at TEXT,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pi_telegram_link_codes_uid_expiry
  ON pi_telegram_link_codes(uid,expires_at DESC);
CREATE TABLE IF NOT EXISTS pi_notification_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_key TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'telegram' CHECK(channel='telegram'),
  version INTEGER NOT NULL CHECK(version > 0),
  title_template TEXT NOT NULL DEFAULT '',
  body_template TEXT NOT NULL,
  variables_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 0 CHECK(is_active IN (0,1)),
  created_by_uid TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(template_key,channel,version)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pi_notification_templates_one_active
  ON pi_notification_templates(template_key,channel) WHERE is_active=1;
CREATE TABLE IF NOT EXISTS pi_telegram_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  notification_id INTEGER NOT NULL,
  chat_id TEXT NOT NULL,
  template_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','retry','sent','dead')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_until TEXT,
  last_error TEXT,
  telegram_message_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT,
  UNIQUE(uid,notification_id),
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(notification_id) REFERENCES pi_member_notifications(id) ON DELETE CASCADE,
  FOREIGN KEY(template_id) REFERENCES pi_notification_templates(id)
);
CREATE INDEX IF NOT EXISTS idx_pi_telegram_outbox_due
  ON pi_telegram_outbox(status,next_attempt_at,id);
CREATE INDEX IF NOT EXISTS idx_pi_telegram_outbox_uid
  ON pi_telegram_outbox(uid,created_at DESC);
INSERT OR IGNORE INTO pi_notification_templates
  (template_key,channel,version,title_template,body_template,variables_json,is_active)
VALUES
  ('wallet.activity','telegram',1,'Biến động Wallet mới',
   'Ví: <b>{{wallet_name}}</b>\nĐã ghi nhận {{effects_inserted}} biến động mới.',
   '["wallet_name","effects_inserted"]',1);

-- Delivery remains opt-in until an Owner enables it in Admin Configuration.
INSERT OR IGNORE INTO app_settings(setting_key,setting_value) VALUES('telegram_enabled','false');
