-- Separate Owner-key dashboard sessions and configurable Pi billing/package settings.
-- Existing wallet, member, payment, and history rows are not modified.
CREATE TABLE IF NOT EXISTS pi_owner_sessions (
 token_hash TEXT PRIMARY KEY,
 expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pi_owner_sessions_expiry ON pi_owner_sessions(expires_at);
