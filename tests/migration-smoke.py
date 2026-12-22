from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = [
    "migrations/0000_wallet_core.sql",
    "migrations/0001_pi_auth.sql",
    "migrations/0002_rbac_audit.sql",
    "migrations/0003_notification_center.sql",
    "migrations/0004_wallet_sync_progress.sql",
    "migrations/0005_owner_transfer.sql",
    "migrations/0006_plans_settings.sql",
    "migrations/0007_telegram_delivery.sql",
    "migrations/0008_notification_delivery_settings.sql",
    "migrations/0009_security_notification_templates.sql",
    "migrations/0010_web_push_delivery.sql",
    "migrations/0011_support_tickets.sql",
    "migrations/0012_support_ticket_message_idempotency.sql",
    "migrations/0013_support_ticket_sla.sql",
    "migrations/0014_wallet_sync_account_control.sql",
    "migrations/0015_support_ticket_sla_pause_resume.sql",
    "migrations/0016_pi_auth_login_rate_limit.sql",
    "migrations/0017_enforce_member_plan_wallet_limits.sql",
    "migrations/0018_wallet_history_enrichment_index.sql",
]

def apply_one(db, relative):
    db.executescript((ROOT / relative).read_text(encoding="utf-8"))

def apply_all(db):
    # 0013–0015 are one-time schema migrations; 0016 creates login throttle storage; 0017 installs D1 entitlement triggers.
    # Reapply earlier IF NOT EXISTS migrations, then verify the additive tables/columns remain.
    for relative in MIGRATIONS[:-5]:
        apply_one(db, relative)
    # The latest partial index migration is safe to reapply and must remain idempotent.
    apply_one(db, MIGRATIONS[-1])

def scalar(db, sql, args=()):
    return db.execute(sql, args).fetchone()[0]

def scalar_row(db, sql):
    cursor = db.execute(sql)
    values = cursor.fetchone()
    return dict(zip((column[0] for column in cursor.description), values))

def preflight_queries(db):
    source = (ROOT / "docs/D1_PREFLIGHT.sql").read_text(encoding="utf-8")
    blocks = source.split("-- QUERY ")
    queries = []
    for block in blocks[1:]:
        _, _, body = block.partition(chr(10))
        sql = chr(10).join(line for line in body.splitlines() if not line.strip().startswith("--")).strip()
        if sql:
            queries.append(sql)
    assert len(queries) == 16, f"Expected 16 read-only D1 preflight query blocks, found {len(queries)}"
    for number, query in enumerate(queries, start=1):
        assert "UNION ALL" not in query.upper(), f"Preflight QUERY {number} must not use compound SELECT"
    return queries

def assert_no_missing(rows, label):
    missing = [row for row in rows if len(row) >= 3 and row[2] == "MISSING"]
    assert not missing, f"{label} found missing columns: {missing}"

def main():
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys=ON")

    # Simulate an existing wallet database before the Pi Auth/RBAC migrations.
    apply_one(db, MIGRATIONS[0])
    address = "G" + "A" * 55
    db.execute("INSERT INTO wallets(wallet_name,address) VALUES(?,?)", ("Wallet preserved", address))
    wallet_id = scalar(db, "SELECT id FROM wallets WHERE address=?", (address,))
    db.execute("INSERT INTO wallet_history(wallet_id,effect_id,asset_amount) VALUES(?,?,?)", (wallet_id, "effect-1", 12.5))
    db.execute("INSERT INTO wallet_sync_state(wallet_id) VALUES(?)", (wallet_id,))
    # Simulate an existing legacy Telegram queue with an unknown legacy schema.
    db.execute("CREATE TABLE telegram_queue (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
    db.execute("INSERT INTO telegram_queue(payload) VALUES('legacy-payload-preserved')")
    db.commit()

    queries = preflight_queries(db)
    pre_migration_schema = list(db.execute(queries[0]))
    assert_no_missing(pre_migration_schema, "Pre-migration wallet schema preflight")
    assert any(row[2].startswith("OK") for row in pre_migration_schema), "Pre-migration schema preflight did not return OK"
    optional_legacy_schema = list(db.execute(queries[1]))
    assert_no_missing(optional_legacy_schema, "Optional plans/settings preflight")
    assert any(row[2].startswith("OK") for row in optional_legacy_schema), "Optional plans/settings preflight did not return OK"
    pre_counts = scalar_row(db, queries[2])
    assert pre_counts["wallets"] == 1
    assert pre_counts["wallet_history"] == 1

    # Apply Pi Auth/RBAC/notifications/sync-progress/Owner-transfer/plans-settings migrations.
    for relative in MIGRATIONS[1:]:
        apply_one(db, relative)
    db.execute("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-1','owner','owner','active')")
    db.execute("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-1','member','member','active')")
    db.execute("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('member-1',?)", (wallet_id,))
    db.commit()

    post_migration_schema = list(db.execute(queries[3]))
    assert_no_missing(post_migration_schema, "Post-migration Beta schema preflight")
    assert any(row[2].startswith("OK") for row in post_migration_schema), "Post-migration schema preflight did not return OK"
    post_counts = scalar_row(db, queries[4])
    assert post_counts["wallets"] == pre_counts["wallets"]
    assert post_counts["wallet_history"] == pre_counts["wallet_history"]
    assert set(row[0] for row in db.execute(queries[5])) >= {
        "idx_wallets_enabled", "idx_wallet_history_wallet_time", "idx_wallet_history_enrich_candidates", "idx_pi_auth_single_owner",
        "idx_pi_auth_sessions_expiry", "idx_pi_member_notifications_dedupe",
        "idx_pi_owner_transfer_one_pending_per_owner", "idx_plans_code", "idx_plans_visibility", "idx_app_settings_key", "idx_wallet_sync_job_items_one_active_wallet"
    }
    assert not list(db.execute(queries[6])), "D1 preflight foreign-key check found violations"
    assert scalar(db, "SELECT COUNT(*) FROM telegram_queue WHERE payload='legacy-payload-preserved'") == 1
    assert scalar(db, "SELECT COUNT(*) FROM wallet_sync_plan_settings WHERE (plan_code='FREE' AND cooldown_seconds=60) OR (plan_code='BASIC' AND cooldown_seconds=30) OR (plan_code='PREMIUM' AND cooldown_seconds=15)") == 3
    assert scalar(db, "SELECT COUNT(*) FROM wallet_sync_worker_lock WHERE id=1") == 1
    assert scalar(db, "SELECT setting_value FROM app_settings WHERE setting_key='wallet_sync_global_interval_minutes'") == '5'
    assert scalar(db, "SELECT COUNT(*) FROM wallet_sync_scheduler_state WHERE id=1") == 1
    assert scalar(db, "SELECT plan_code FROM pi_auth_members WHERE uid='member-1'") == 'FREE'
    assert scalar(db, "SELECT COUNT(*) FROM pi_notification_templates WHERE template_key='wallet.activity' AND is_active=1") == 1
    telegram_objects = scalar_row(db, queries[7])
    assert len(telegram_objects) == 17 and all(value == "PRESENT" for value in telegram_objects.values()), telegram_objects
    push_objects = scalar_row(db, queries[8])
    assert len(push_objects) == 6 and all(value == "PRESENT" for value in push_objects.values()), push_objects
    ticket_objects = scalar_row(db, queries[9])
    assert len(ticket_objects) == 15 and all(value == "PRESENT" for value in ticket_objects.values()), ticket_objects
    ticket_permissions = list(db.execute(queries[10]))
    assert ticket_permissions == [("tickets.manage", "tickets", "manage"), ("tickets.view", "tickets", "view")], ticket_permissions
    assert "sla_paused_at" in {row[1] for row in db.execute("PRAGMA table_info(pi_support_tickets)")}, "SLA pause timestamp column missing"
    assert scalar(db, "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='pi_auth_login_rate_limits'") == 1
    assert scalar(db, "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_pi_auth_login_rate_limits_updated'") == 1
    assert scalar(db, "SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name IN ('trg_member_wallet_limit_insert','trg_member_wallet_limit_update','trg_plan_wallet_limit_insert','trg_plan_wallet_limit_update','trg_member_plan_wallet_limit_update')") == 5
    rate_limit_preflight = scalar_row(db, queries[13])
    assert all(value == 'PRESENT' for value in rate_limit_preflight.values()), rate_limit_preflight
    plan_overages = db.execute(queries[14]).fetchall()
    assert len(plan_overages) == 0, plan_overages
    plan_trigger_preflight = scalar_row(db, queries[15])
    assert all(value == 'PRESENT' for value in plan_trigger_preflight.values()), plan_trigger_preflight
    sla_objects = scalar_row(db, queries[11])
    assert len(sla_objects) == 14 and all(value == "PRESENT" for value in sla_objects.values()), sla_objects
    ticket_counts = scalar_row(db, queries[12])
    assert ticket_counts["pi_support_tickets"] == 0
    assert ticket_counts["pi_support_ticket_messages"] == 0
    assert ticket_counts["pi_support_ticket_events"] == 0
    assert ticket_counts["pi_support_ticket_sla_policies"] == 0
    assert scalar(db, "SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_pi_support_ticket_sla_policy_%'") == 6

    # SQLite defaults recursive_triggers to OFF. REPLACE must not orphan a ticket's SLA policy.
    db.execute("PRAGMA recursive_triggers=OFF")
    db.execute("INSERT INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes) VALUES('wallet','normal',30,480)")
    policy_id = scalar(db, "SELECT id FROM pi_support_ticket_sla_policies WHERE category='wallet' AND priority='normal'")
    db.execute("INSERT INTO pi_support_tickets(title,category,priority,sla_policy_id) VALUES('SLA replacement guard','wallet','normal',?)", (policy_id,))
    try:
        db.execute("INSERT OR REPLACE INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes) VALUES('wallet','normal',60,600)")
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("INSERT OR REPLACE must not orphan a referenced SLA policy")
    assert scalar(db, "SELECT COUNT(*) FROM pi_support_ticket_sla_policies WHERE id=?", (policy_id,)) == 1
    assert scalar(db, "SELECT COUNT(*) FROM pi_support_tickets WHERE sla_policy_id=?", (policy_id,)) == 1

    # Reapplying all migrations must be idempotent and must not erase existing wallet/history data.
    apply_all(db)
    print("Migration smoke test passed: wallet preflight, Beta schema preflight, migrations 0000-0018, indexes, foreign keys, and wallet/history preservation.")
    assert scalar(db, "SELECT COUNT(*) FROM wallet_history WHERE wallet_id=? AND effect_id='effect-1'", (wallet_id,)) == 1
    assert scalar(db, "SELECT COUNT(*) FROM pi_member_wallet_access WHERE uid='member-1' AND wallet_id=?", (wallet_id,)) == 1
    assert not list(db.execute("PRAGMA foreign_key_check")), "Foreign key violations found"
    print("Migration smoke test passed: wallet preflight, Beta schema preflight, migrations 0000-0018, indexes, foreign keys, and wallet/history preservation.")

if __name__ == "__main__":
    main()
