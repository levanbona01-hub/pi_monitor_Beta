-- Owner-to-Owner transfer workflow. Additive only; preserves all existing member and wallet data.
CREATE TABLE IF NOT EXISTS pi_owner_transfer_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  current_owner_uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','rejected','cancelled','expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  responded_at TEXT,
  accepted_by_uid TEXT,
  CHECK (current_owner_uid <> target_uid),
  CHECK (status <> 'accepted' OR accepted_by_uid IS NOT NULL),
  FOREIGN KEY (current_owner_uid) REFERENCES pi_auth_members(uid),
  FOREIGN KEY (target_uid) REFERENCES pi_auth_members(uid),
  FOREIGN KEY (accepted_by_uid) REFERENCES pi_auth_members(uid)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pi_owner_transfer_one_pending_per_owner
  ON pi_owner_transfer_requests(current_owner_uid) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_pi_owner_transfer_current_owner
  ON pi_owner_transfer_requests(current_owner_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pi_owner_transfer_target
  ON pi_owner_transfer_requests(target_uid, status, created_at DESC);
