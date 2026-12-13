-- Web Push subscriptions and bounded delivery queue. Additive; existing notification preferences and Telegram queue are preserved.
CREATE TABLE IF NOT EXISTS pi_member_push_settings (
  uid TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS pi_web_push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  endpoint_origin TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth_secret TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at TEXT,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pi_web_push_subscriptions_uid
  ON pi_web_push_subscriptions(uid,created_at DESC);
CREATE TABLE IF NOT EXISTS pi_web_push_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  notification_id INTEGER NOT NULL,
  subscription_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','retry','sent','dead')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
  next_attempt_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_until TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT,
  UNIQUE(uid,notification_id,subscription_id),
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(notification_id) REFERENCES pi_member_notifications(id) ON DELETE CASCADE,
  FOREIGN KEY(subscription_id) REFERENCES pi_web_push_subscriptions(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pi_web_push_outbox_due
  ON pi_web_push_outbox(status,next_attempt_at,id);

INSERT OR IGNORE INTO app_settings(setting_key,setting_value) VALUES('push_enabled','false');
