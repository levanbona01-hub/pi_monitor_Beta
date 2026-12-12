-- Pi Monitor wallet core schema baseline.
-- This migration is safe to apply to an existing database: it only creates missing tables/indexes.
-- It never drops, truncates, renames, or rewrites existing wallet/history records.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS wallets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wallet_name TEXT NOT NULL,
  address TEXT NOT NULL UNIQUE,
  history_mode TEXT NOT NULL DEFAULT 'all' CHECK(history_mode IN ('all','partial')),
  history_limit INTEGER NOT NULL DEFAULT 400 CHECK(history_limit BETWEEN 1 AND 100000),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_wallets_enabled ON wallets(enabled,id DESC);

CREATE TABLE IF NOT EXISTS wallet_accounts (
  wallet_id INTEGER PRIMARY KEY,
  public_key TEXT NOT NULL,
  available_pi REAL NOT NULL DEFAULT 0,
  locked_pi REAL NOT NULL DEFAULT 0,
  lock_count INTEGER NOT NULL DEFAULT 0,
  total_pi_assets REAL NOT NULL DEFAULT 0,
  sequence TEXT NOT NULL DEFAULT '',
  subentry_count INTEGER NOT NULL DEFAULT 0,
  thresholds_json TEXT NOT NULL DEFAULT '',
  signers_json TEXT NOT NULL DEFAULT '',
  flags_json TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  account_json TEXT NOT NULL DEFAULT '',
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS wallet_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wallet_id INTEGER NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  asset_type TEXT NOT NULL,
  asset_code TEXT NOT NULL DEFAULT '',
  asset_issuer TEXT NOT NULL DEFAULT '',
  total_balance REAL NOT NULL DEFAULT 0,
  selling_liabilities REAL NOT NULL DEFAULT 0,
  available_balance REAL NOT NULL DEFAULT 0,
  buying_liabilities REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(wallet_id,asset_type,asset_code,asset_issuer),
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wallet_tokens_wallet ON wallet_tokens(wallet_id,asset_type,asset_code);

CREATE TABLE IF NOT EXISTS wallet_claimables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wallet_id INTEGER NOT NULL,
  balance_id TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  sponsor TEXT NOT NULL DEFAULT '',
  predicate_json TEXT NOT NULL DEFAULT '',
  unlock_at TEXT NOT NULL DEFAULT '',
  last_modified_ledger INTEGER NOT NULL DEFAULT 0,
  last_modified_at TEXT NOT NULL DEFAULT '',
  asset_type TEXT NOT NULL DEFAULT '',
  asset_code TEXT NOT NULL DEFAULT '',
  asset_issuer TEXT NOT NULL DEFAULT '',
  claimable_json TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(wallet_id,balance_id),
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wallet_claimables_unlock ON wallet_claimables(wallet_id,unlock_at);

CREATE TABLE IF NOT EXISTS wallet_balance_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wallet_id INTEGER NOT NULL,
  available_pi REAL NOT NULL DEFAULT 0,
  locked_pi REAL NOT NULL DEFAULT 0,
  total_pi_assets REAL NOT NULL DEFAULT 0,
  token_balances_json TEXT NOT NULL DEFAULT '',
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wallet_balance_history_wallet_time ON wallet_balance_history(wallet_id,recorded_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS wallet_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wallet_id INTEGER NOT NULL,
  time_vn TEXT NOT NULL DEFAULT '',
  time_utc TEXT NOT NULL DEFAULT '',
  change_type TEXT NOT NULL DEFAULT '',
  effect_type TEXT NOT NULL DEFAULT '',
  asset_amount REAL NOT NULL DEFAULT 0,
  fee_stroops INTEGER,
  from_address TEXT NOT NULL DEFAULT '',
  to_address TEXT NOT NULL DEFAULT '',
  source_account TEXT NOT NULL DEFAULT '',
  ledger INTEGER NOT NULL DEFAULT 0,
  memo_type TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  tx_hash TEXT NOT NULL DEFAULT '',
  effect_id TEXT NOT NULL,
  effect_operation_transaction_json TEXT NOT NULL DEFAULT '',
  asset_type TEXT NOT NULL DEFAULT '',
  asset_code TEXT NOT NULL DEFAULT '',
  asset_issuer TEXT NOT NULL DEFAULT '',
  paging_token TEXT NOT NULL DEFAULT '',
  enrich_attempts INTEGER NOT NULL DEFAULT 0,
  enrich_last_attempt_at TEXT,
  enrich_status TEXT NOT NULL DEFAULT '',
  UNIQUE(wallet_id,effect_id),
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wallet_history_wallet_time ON wallet_history(wallet_id,time_utc DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_history_wallet_effect ON wallet_history(wallet_id,effect_id);
CREATE INDEX IF NOT EXISTS idx_wallet_history_tx_hash ON wallet_history(tx_hash);

CREATE TABLE IF NOT EXISTS wallet_effects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wallet_id INTEGER NOT NULL,
  effect_id TEXT NOT NULL,
  paging_token TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  effect_type TEXT NOT NULL DEFAULT '',
  effect_label TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  asset_type TEXT NOT NULL DEFAULT '',
  asset_code TEXT NOT NULL DEFAULT '',
  asset_issuer TEXT NOT NULL DEFAULT '',
  fee_charged TEXT NOT NULL DEFAULT '',
  from_address TEXT NOT NULL DEFAULT '',
  to_address TEXT NOT NULL DEFAULT '',
  source_account TEXT NOT NULL DEFAULT '',
  ledger INTEGER NOT NULL DEFAULT 0,
  memo_type TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  tx_hash TEXT NOT NULL DEFAULT '',
  operation_json TEXT NOT NULL DEFAULT '',
  transaction_json TEXT NOT NULL DEFAULT '',
  created_at_local TEXT NOT NULL DEFAULT '',
  UNIQUE(wallet_id,effect_id),
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wallet_effects_wallet_created ON wallet_effects(wallet_id,created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS wallet_sync_state (
  wallet_id INTEGER PRIMARY KEY,
  history_mode TEXT NOT NULL DEFAULT 'all',
  history_limit INTEGER NOT NULL DEFAULT 400,
  sync_status TEXT NOT NULL DEFAULT 'pending',
  last_sync_at TEXT,
  last_success_at TEXT,
  last_error TEXT,
  total_effects INTEGER NOT NULL DEFAULT 0,
  scanned_effects INTEGER NOT NULL DEFAULT 0,
  history_complete INTEGER NOT NULL DEFAULT 0 CHECK(history_complete IN (0,1)),
  oldest_paging_token TEXT,
  newest_paging_token TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS wallet_sync_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  wallet_id INTEGER NOT NULL,
  wallet_name TEXT NOT NULL DEFAULT '',
  wallet_address TEXT NOT NULL DEFAULT '',
  history_mode TEXT NOT NULL DEFAULT 'all',
  history_limit INTEGER NOT NULL DEFAULT 400,
  status TEXT NOT NULL DEFAULT 'success',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wallet_sync_logs_wallet_time ON wallet_sync_logs(wallet_id,created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS wallet_history_enrich_state (
  wallet_id INTEGER PRIMARY KEY,
  last_id INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  scan_version INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS wallet_sync_progress (
  wallet_id INTEGER PRIMARY KEY,
  progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
  stage TEXT NOT NULL DEFAULT 'idle',
  message TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
