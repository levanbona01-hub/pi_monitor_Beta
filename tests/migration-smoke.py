from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = [
    "migrations/0000_wallet_core.sql",
    "migrations/0001_pi_auth.sql",
    "migrations/0002_rbac_audit.sql",
    "migrations/0003_notification_center.sql",\n    "migrations/0004_wallet_sync_progress.sql",
]

def apply_all(db):
    for relative in MIGRATIONS:
        db.executescript((ROOT / relative).read_text(encoding="utf-8"))

def scalar(db, sql, args=()):
    return db.execute(sql, args).fetchone()[0]

def main():
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys=ON")
    apply_all(db)

    required = {
        "wallets", "wallet_accounts", "wallet_tokens", "wallet_claimables",
        "wallet_balance_history", "wallet_history", "wallet_effects",
        "wallet_sync_state", "wallet_sync_logs", "wallet_history_enrich_state", "wallet_sync_progress",
        "pi_auth_members", "pi_auth_sessions", "pi_member_wallet_access",
        "pi_auth_permissions", "pi_auth_permission_grants", "pi_auth_audit_log",
        "pi_auth_staff_teams", "pi_auth_staff_team_members",
        "pi_auth_staff_member_assignments", "pi_member_notifications",
        "pi_member_notification_preferences",
    }
    found = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    missing = required - found
    assert not missing, f"Missing migrated tables: {sorted(missing)}"

    address = "G" + "A" * 55
    db.execute("INSERT INTO wallets(wallet_name,address) VALUES(?,?)", ("Wallet preserved", address))
    wallet_id = scalar(db, "SELECT id FROM wallets WHERE address=?", (address,))
    db.execute("INSERT INTO wallet_history(wallet_id,effect_id,asset_amount) VALUES(?,?,?)", (wallet_id, "effect-1", 12.5))
    db.execute("INSERT INTO wallet_sync_state(wallet_id) VALUES(?)", (wallet_id,))
    db.execute("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-1','owner','owner','active')")
    db.execute("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-1','member','member','active')")
    db.execute("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('member-1',?)", (wallet_id,))
    db.commit()

    # Reapplying all migrations must be idempotent and must not erase existing wallet/history data.
    apply_all(db)
    assert scalar(db, "SELECT COUNT(*) FROM wallets WHERE id=?", (wallet_id,)) == 1
    assert scalar(db, "SELECT COUNT(*) FROM wallet_history WHERE wallet_id=? AND effect_id='effect-1'", (wallet_id,)) == 1
    assert scalar(db, "SELECT COUNT(*) FROM pi_member_wallet_access WHERE uid='member-1' AND wallet_id=?", (wallet_id,)) == 1
    assert not list(db.execute("PRAGMA foreign_key_check")), "Foreign key violations found"
    print("Migration smoke test passed: baseline + Pi Auth/RBAC/notifications are idempotent and preserve wallet/history rows.")

if __name__ == "__main__":
    main()
