-- Pi Monitor v1.5 in-app Notification Center. Additive; does not alter Telegram queue.
CREATE TABLE IF NOT EXISTS pi_member_notifications (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 uid TEXT NOT NULL,
 notification_type TEXT NOT NULL,
 title TEXT NOT NULL,
 body TEXT NOT NULL DEFAULT '',
 severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info','success','warning','critical')),
 data_json TEXT,
 source_key TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 read_at TEXT,
 FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pi_member_notifications_dedupe
 ON pi_member_notifications(uid,source_key) WHERE source_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pi_member_notifications_inbox
 ON pi_member_notifications(uid,read_at,created_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS pi_member_notification_preferences (
 uid TEXT NOT NULL,
 channel TEXT NOT NULL CHECK(channel IN ('in_app','telegram')),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(uid,channel),
 FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
