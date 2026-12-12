-- Member-configurable notification cadence and report schedule.
-- Additive only; no wallet tables or legacy Telegram queue are touched.
CREATE TABLE IF NOT EXISTS pi_member_notification_settings (
  uid TEXT PRIMARY KEY,
  delivery_mode TEXT NOT NULL DEFAULT 'batch' CHECK(delivery_mode IN ('instant','batch','daily')),
  batch_minutes INTEGER NOT NULL DEFAULT 5 CHECK(batch_minutes BETWEEN 1 AND 60),
  daily_report_hour INTEGER NOT NULL DEFAULT 9 CHECK(daily_report_hour BETWEEN 0 AND 23),
  timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  report_format TEXT NOT NULL DEFAULT 'compact' CHECK(report_format IN ('compact','detailed')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
INSERT OR IGNORE INTO app_settings(setting_key,setting_value)
VALUES('notification_batch_minutes_default','5');

CREATE TABLE IF NOT EXISTS pi_notification_report_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  report_date TEXT NOT NULL,
  notification_id INTEGER NOT NULL,
  first_notification_id INTEGER NOT NULL,
  last_notification_id INTEGER NOT NULL,
  total_events INTEGER NOT NULL DEFAULT 0 CHECK(total_events >= 0),
  total_effects REAL NOT NULL DEFAULT 0 CHECK(total_effects >= 0),
  report_format TEXT NOT NULL DEFAULT 'compact' CHECK(report_format IN ('compact','detailed')),
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  delivered_at TEXT,
  UNIQUE(uid,report_date),
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(notification_id) REFERENCES pi_member_notifications(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pi_notification_report_snapshots_uid_date
  ON pi_notification_report_snapshots(uid,report_date DESC);
INSERT OR IGNORE INTO pi_notification_templates
  (template_key,channel,version,title_template,body_template,variables_json,is_active)
VALUES
  ('wallet.digest','telegram',1,'Báo cáo Wallet hằng ngày',
   '📊 Tổng hợp: {{total_events}} sự kiện, {{total_effects}} biến động.
{{wallet_summary}}',
   '["total_events","total_effects","wallet_summary"]',1);

CREATE TABLE IF NOT EXISTS pi_member_notification_event_preferences (
  uid TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('wallet.activity','wallet.digest','security.alert','system.announcement')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(uid,event_type),
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS pi_member_notification_wallet_scope (
  uid TEXT PRIMARY KEY,
  wallet_scope TEXT NOT NULL DEFAULT 'all' CHECK(wallet_scope IN ('all','selected')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS pi_member_notification_wallets (
  uid TEXT NOT NULL,
  wallet_id INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(uid,wallet_id),
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pi_member_notification_wallets_wallet
  ON pi_member_notification_wallets(wallet_id,enabled);
