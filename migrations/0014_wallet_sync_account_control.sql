-- Account-scoped Wallet Sync control plane. Additive only: preserves all existing Wallet/history data.
-- Plan cooldowns are seconds; defaults are configurable by Owner/Admin.
ALTER TABLE pi_auth_members ADD COLUMN plan_code TEXT NOT NULL DEFAULT 'FREE';

CREATE TABLE IF NOT EXISTS wallet_sync_plan_settings (
  plan_code TEXT PRIMARY KEY,
  cooldown_seconds INTEGER NOT NULL CHECK(typeof(cooldown_seconds)='integer' AND cooldown_seconds BETWEEN 1 AND 86400),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO wallet_sync_plan_settings(plan_code,cooldown_seconds) VALUES
  ('FREE',60),('BASIC',30),('PREMIUM',15);

CREATE TABLE IF NOT EXISTS wallet_sync_account_state (
  uid TEXT PRIMARY KEY,
  last_manual_sync_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wallet_sync_account_state_last_manual
  ON wallet_sync_account_state(last_manual_sync_at);

CREATE TABLE IF NOT EXISTS wallet_sync_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT,
  job_type TEXT NOT NULL CHECK(job_type IN ('manual_account','global_automatic')),
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','success','partial','failed')),
  wallet_count INTEGER NOT NULL DEFAULT 0,
  completed_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TEXT,
  finished_at TEXT,
  detail TEXT NOT NULL DEFAULT '',
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_wallet_sync_jobs_uid_created
  ON wallet_sync_jobs(uid,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_sync_jobs_status_created
  ON wallet_sync_jobs(status,created_at,id);

CREATE TABLE IF NOT EXISTS wallet_sync_job_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL,
  wallet_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','success','failed','skipped')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TEXT,
  finished_at TEXT,
  detail TEXT NOT NULL DEFAULT '',
  UNIQUE(job_id,wallet_id),
  FOREIGN KEY(job_id) REFERENCES wallet_sync_jobs(id) ON DELETE CASCADE,
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wallet_sync_job_items_queue
  ON wallet_sync_job_items(status,created_at,id);
CREATE INDEX IF NOT EXISTS idx_wallet_sync_job_items_job
  ON wallet_sync_job_items(job_id,status,id);

CREATE TABLE IF NOT EXISTS wallet_sync_scheduler_state (
  id INTEGER PRIMARY KEY CHECK(id=1),
  next_run_at TEXT NOT NULL,
  last_enqueued_at TEXT
);
INSERT OR IGNORE INTO wallet_sync_scheduler_state(id,next_run_at) VALUES(1,CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO app_settings(setting_key,setting_value) VALUES
  ('wallet_sync_auto_enabled','false'),
  ('wallet_sync_global_interval_minutes','5');

-- A Wallet may have only one queued/running sync item across all job types.
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_sync_job_items_one_active_wallet
  ON wallet_sync_job_items(wallet_id) WHERE status IN ('queued','running');

-- Lease prevents overlapping Cron invocations from creating unbounded sync concurrency.
CREATE TABLE IF NOT EXISTS wallet_sync_worker_lock (
  id INTEGER PRIMARY KEY CHECK(id=1),
  lock_token TEXT,
  locked_until TEXT
);
INSERT OR IGNORE INTO wallet_sync_worker_lock(id,lock_token,locked_until) VALUES(1,NULL,NULL);
