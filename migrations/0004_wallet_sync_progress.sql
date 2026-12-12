-- Additive sync progress state for existing wallet databases.
-- Safe to apply repeatedly and does not modify wallet/history records.
CREATE TABLE IF NOT EXISTS wallet_sync_progress (
  wallet_id INTEGER PRIMARY KEY,
  progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
  stage TEXT NOT NULL DEFAULT 'idle',
  message TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
