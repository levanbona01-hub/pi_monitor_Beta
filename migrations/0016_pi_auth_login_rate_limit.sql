-- Short-window per-edge-IP throttle for Pi access-token verification.
-- Only a SHA-256 hash of Cloudflare's trusted CF-Connecting-IP value is stored.
CREATE TABLE IF NOT EXISTS pi_auth_login_rate_limits (
  ip_hash TEXT PRIMARY KEY CHECK(length(ip_hash)=64),
  window_started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_login_rate_limits_updated
  ON pi_auth_login_rate_limits(updated_at);
