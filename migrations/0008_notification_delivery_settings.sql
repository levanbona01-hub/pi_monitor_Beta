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
