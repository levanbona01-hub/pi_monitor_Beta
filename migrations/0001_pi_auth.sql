-- Pi Monitor additive Pi Authentication foundation.
-- Never store Pi access tokens, passphrases, private keys or API secrets.
CREATE TABLE IF NOT EXISTS pi_auth_members (
  uid TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','staff','member')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pi_auth_single_owner
  ON pi_auth_members(role) WHERE role = 'owner';
CREATE TABLE IF NOT EXISTS pi_auth_sessions (
  session_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT,
  revoked_at TEXT,
  FOREIGN KEY (uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_sessions_uid ON pi_auth_sessions(uid);
CREATE INDEX IF NOT EXISTS idx_pi_auth_sessions_expiry ON pi_auth_sessions(expires_at);
CREATE TABLE IF NOT EXISTS pi_member_wallet_access (
  uid TEXT NOT NULL,
  wallet_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (uid, wallet_id),
  FOREIGN KEY (uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pi_member_wallet_access_wallet ON pi_member_wallet_access(wallet_id);
