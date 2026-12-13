-- Nexus Monitor Beta D1 preflight (READ ONLY).
-- Run AFTER taking a D1 backup and before deploying the Worker.
-- This file contains separate read-only queries; run one query block at a time.
-- Any row marked MISSING means STOP and reconcile the existing schema before deployment.
-- Do not use DROP, DELETE, TRUNCATE, or recreate an existing database as a repair.

-- QUERY 1: Check only the existing wallet-core schema BEFORE migrations.
-- These are the legacy tables whose columns must be reconciled before applying CREATE TABLE IF NOT EXISTS.
WITH required(table_name, column_name) AS (
  VALUES
  ('wallets','id'),('wallets','wallet_name'),('wallets','address'),('wallets','history_mode'),('wallets','history_limit'),('wallets','enabled'),('wallets','created_at'),('wallets','updated_at'),
  ('wallet_accounts','wallet_id'),('wallet_accounts','public_key'),('wallet_accounts','available_pi'),('wallet_accounts','locked_pi'),('wallet_accounts','lock_count'),('wallet_accounts','total_pi_assets'),('wallet_accounts','sequence'),('wallet_accounts','subentry_count'),('wallet_accounts','thresholds_json'),('wallet_accounts','signers_json'),('wallet_accounts','flags_json'),('wallet_accounts','updated_at'),('wallet_accounts','account_json'),
  ('wallet_tokens','id'),('wallet_tokens','wallet_id'),('wallet_tokens','display_name'),('wallet_tokens','asset_type'),('wallet_tokens','asset_code'),('wallet_tokens','asset_issuer'),('wallet_tokens','total_balance'),('wallet_tokens','selling_liabilities'),('wallet_tokens','available_balance'),('wallet_tokens','buying_liabilities'),('wallet_tokens','updated_at'),
  ('wallet_claimables','id'),('wallet_claimables','wallet_id'),('wallet_claimables','balance_id'),('wallet_claimables','amount'),('wallet_claimables','sponsor'),('wallet_claimables','predicate_json'),('wallet_claimables','unlock_at'),('wallet_claimables','last_modified_ledger'),('wallet_claimables','last_modified_at'),('wallet_claimables','asset_type'),('wallet_claimables','asset_code'),('wallet_claimables','asset_issuer'),('wallet_claimables','claimable_json'),('wallet_claimables','updated_at'),
  ('wallet_balance_history','id'),('wallet_balance_history','wallet_id'),('wallet_balance_history','available_pi'),('wallet_balance_history','locked_pi'),('wallet_balance_history','total_pi_assets'),('wallet_balance_history','token_balances_json'),('wallet_balance_history','recorded_at'),
  ('wallet_history','id'),('wallet_history','wallet_id'),('wallet_history','time_vn'),('wallet_history','time_utc'),('wallet_history','change_type'),('wallet_history','effect_type'),('wallet_history','asset_amount'),('wallet_history','fee_stroops'),('wallet_history','from_address'),('wallet_history','to_address'),('wallet_history','source_account'),('wallet_history','ledger'),('wallet_history','memo_type'),('wallet_history','memo'),('wallet_history','tx_hash'),('wallet_history','effect_id'),('wallet_history','effect_operation_transaction_json'),('wallet_history','asset_type'),('wallet_history','asset_code'),('wallet_history','asset_issuer'),('wallet_history','paging_token'),('wallet_history','enrich_attempts'),('wallet_history','enrich_last_attempt_at'),('wallet_history','enrich_status'),
  ('wallet_effects','id'),('wallet_effects','wallet_id'),('wallet_effects','effect_id'),('wallet_effects','paging_token'),('wallet_effects','created_at'),('wallet_effects','effect_type'),('wallet_effects','effect_label'),('wallet_effects','amount'),('wallet_effects','asset_type'),('wallet_effects','asset_code'),('wallet_effects','asset_issuer'),('wallet_effects','fee_charged'),('wallet_effects','from_address'),('wallet_effects','to_address'),('wallet_effects','source_account'),('wallet_effects','ledger'),('wallet_effects','memo_type'),('wallet_effects','memo'),('wallet_effects','tx_hash'),('wallet_effects','operation_json'),('wallet_effects','transaction_json'),('wallet_effects','created_at_local'),
  ('wallet_sync_state','wallet_id'),('wallet_sync_state','history_mode'),('wallet_sync_state','history_limit'),('wallet_sync_state','sync_status'),('wallet_sync_state','last_sync_at'),('wallet_sync_state','last_success_at'),('wallet_sync_state','last_error'),('wallet_sync_state','total_effects'),('wallet_sync_state','scanned_effects'),('wallet_sync_state','history_complete'),('wallet_sync_state','oldest_paging_token'),('wallet_sync_state','newest_paging_token'),('wallet_sync_state','updated_at'),
  ('wallet_sync_logs','id'),('wallet_sync_logs','run_id'),('wallet_sync_logs','wallet_id'),('wallet_sync_logs','wallet_name'),('wallet_sync_logs','wallet_address'),('wallet_sync_logs','history_mode'),('wallet_sync_logs','history_limit'),('wallet_sync_logs','status'),('wallet_sync_logs','duration_ms'),('wallet_sync_logs','detail'),('wallet_sync_logs','created_at')
),
actual(table_name, column_name) AS (
  SELECT 'wallets', name FROM pragma_table_info('wallets')
  UNION ALL SELECT 'wallet_accounts', name FROM pragma_table_info('wallet_accounts')
  UNION ALL SELECT 'wallet_tokens', name FROM pragma_table_info('wallet_tokens')
  UNION ALL SELECT 'wallet_claimables', name FROM pragma_table_info('wallet_claimables')
  UNION ALL SELECT 'wallet_balance_history', name FROM pragma_table_info('wallet_balance_history')
  UNION ALL SELECT 'wallet_history', name FROM pragma_table_info('wallet_history')
  UNION ALL SELECT 'wallet_effects', name FROM pragma_table_info('wallet_effects')
  UNION ALL SELECT 'wallet_sync_state', name FROM pragma_table_info('wallet_sync_state')
  UNION ALL SELECT 'wallet_sync_logs', name FROM pragma_table_info('wallet_sync_logs')
),
missing AS (
  SELECT r.table_name, r.column_name
  FROM required r
  LEFT JOIN actual a ON a.table_name=r.table_name AND a.column_name=r.column_name
  WHERE a.column_name IS NULL
)
SELECT table_name, column_name, 'MISSING' AS result FROM missing
UNION ALL
SELECT '', '', 'OK — existing wallet-core columns are present' WHERE NOT EXISTS (SELECT 1 FROM missing)
ORDER BY table_name, column_name;

-- QUERY 1A: Check existing legacy plan/settings tables before migration 0006.
-- Missing tables are expected; if either table already exists, every listed column must be present.
WITH existing_tables AS (
  SELECT name FROM sqlite_master WHERE type='table' AND name IN ('plans','app_settings')
),
required(table_name,column_name) AS (
  VALUES
  ('plans','id'),('plans','plan_code'),('plans','plan_name'),('plans','description'),('plans','price_amount'),
  ('plans','price_currency'),('plans','billing_period'),('plans','wallet_limit'),('plans','node_limit'),
  ('plans','history_limit'),('plans','features_json'),('plans','is_active'),('plans','is_public'),('plans','sort_order'),('plans','updated_at'),
  ('app_settings','setting_key'),('app_settings','setting_value'),('app_settings','updated_at')
),
actual(table_name,column_name) AS (
  SELECT 'plans',name FROM pragma_table_info('plans')
  UNION ALL SELECT 'app_settings',name FROM pragma_table_info('app_settings')
),
missing AS (
  SELECT r.table_name,r.column_name FROM required r
  JOIN existing_tables e ON e.name=r.table_name
  LEFT JOIN actual a ON a.table_name=r.table_name AND a.column_name=r.column_name
  WHERE a.column_name IS NULL
)
SELECT table_name,column_name,'MISSING' AS result FROM missing
UNION ALL
SELECT '','','OK — existing plan/settings columns are compatible or the tables will be created by migration 0006'
WHERE NOT EXISTS (SELECT 1 FROM missing);

-- QUERY 2: Wallet data row-count baseline. Run BEFORE and AFTER migrations.
-- Existing wallet/history counts must not decrease.
SELECT 'wallets' AS table_name, COUNT(*) AS row_count FROM wallets
UNION ALL SELECT 'wallet_accounts', COUNT(*) FROM wallet_accounts
UNION ALL SELECT 'wallet_tokens', COUNT(*) FROM wallet_tokens
UNION ALL SELECT 'wallet_claimables', COUNT(*) FROM wallet_claimables
UNION ALL SELECT 'wallet_balance_history', COUNT(*) FROM wallet_balance_history
UNION ALL SELECT 'wallet_history', COUNT(*) FROM wallet_history
UNION ALL SELECT 'wallet_effects', COUNT(*) FROM wallet_effects
UNION ALL SELECT 'wallet_sync_state', COUNT(*) FROM wallet_sync_state
UNION ALL SELECT 'wallet_sync_logs', COUNT(*) FROM wallet_sync_logs;

-- QUERY 3: Full Beta schema check. Run AFTER applying migrations 0000-0006.
WITH required(table_name, column_name) AS (
  VALUES
  ('wallets','id'),('wallets','wallet_name'),('wallets','address'),('wallets','history_mode'),('wallets','history_limit'),('wallets','enabled'),('wallets','created_at'),('wallets','updated_at'),
  ('wallet_accounts','wallet_id'),('wallet_accounts','public_key'),('wallet_accounts','available_pi'),('wallet_accounts','locked_pi'),('wallet_accounts','lock_count'),('wallet_accounts','total_pi_assets'),('wallet_accounts','sequence'),('wallet_accounts','subentry_count'),('wallet_accounts','thresholds_json'),('wallet_accounts','signers_json'),('wallet_accounts','flags_json'),('wallet_accounts','updated_at'),('wallet_accounts','account_json'),
  ('wallet_tokens','id'),('wallet_tokens','wallet_id'),('wallet_tokens','display_name'),('wallet_tokens','asset_type'),('wallet_tokens','asset_code'),('wallet_tokens','asset_issuer'),('wallet_tokens','total_balance'),('wallet_tokens','selling_liabilities'),('wallet_tokens','available_balance'),('wallet_tokens','buying_liabilities'),('wallet_tokens','updated_at'),
  ('wallet_claimables','id'),('wallet_claimables','wallet_id'),('wallet_claimables','balance_id'),('wallet_claimables','amount'),('wallet_claimables','sponsor'),('wallet_claimables','predicate_json'),('wallet_claimables','unlock_at'),('wallet_claimables','last_modified_ledger'),('wallet_claimables','last_modified_at'),('wallet_claimables','asset_type'),('wallet_claimables','asset_code'),('wallet_claimables','asset_issuer'),('wallet_claimables','claimable_json'),('wallet_claimables','updated_at'),
  ('wallet_balance_history','id'),('wallet_balance_history','wallet_id'),('wallet_balance_history','available_pi'),('wallet_balance_history','locked_pi'),('wallet_balance_history','total_pi_assets'),('wallet_balance_history','token_balances_json'),('wallet_balance_history','recorded_at'),
  ('wallet_history','id'),('wallet_history','wallet_id'),('wallet_history','time_vn'),('wallet_history','time_utc'),('wallet_history','change_type'),('wallet_history','effect_type'),('wallet_history','asset_amount'),('wallet_history','fee_stroops'),('wallet_history','from_address'),('wallet_history','to_address'),('wallet_history','source_account'),('wallet_history','ledger'),('wallet_history','memo_type'),('wallet_history','memo'),('wallet_history','tx_hash'),('wallet_history','effect_id'),('wallet_history','effect_operation_transaction_json'),('wallet_history','asset_type'),('wallet_history','asset_code'),('wallet_history','asset_issuer'),('wallet_history','paging_token'),('wallet_history','enrich_attempts'),('wallet_history','enrich_last_attempt_at'),('wallet_history','enrich_status'),
  ('wallet_effects','id'),('wallet_effects','wallet_id'),('wallet_effects','effect_id'),('wallet_effects','paging_token'),('wallet_effects','created_at'),('wallet_effects','effect_type'),('wallet_effects','effect_label'),('wallet_effects','amount'),('wallet_effects','asset_type'),('wallet_effects','asset_code'),('wallet_effects','asset_issuer'),('wallet_effects','fee_charged'),('wallet_effects','from_address'),('wallet_effects','to_address'),('wallet_effects','source_account'),('wallet_effects','ledger'),('wallet_effects','memo_type'),('wallet_effects','memo'),('wallet_effects','tx_hash'),('wallet_effects','operation_json'),('wallet_effects','transaction_json'),('wallet_effects','created_at_local'),
  ('wallet_sync_state','wallet_id'),('wallet_sync_state','history_mode'),('wallet_sync_state','history_limit'),('wallet_sync_state','sync_status'),('wallet_sync_state','last_sync_at'),('wallet_sync_state','last_success_at'),('wallet_sync_state','last_error'),('wallet_sync_state','total_effects'),('wallet_sync_state','scanned_effects'),('wallet_sync_state','history_complete'),('wallet_sync_state','oldest_paging_token'),('wallet_sync_state','newest_paging_token'),('wallet_sync_state','updated_at'),
  ('wallet_sync_logs','id'),('wallet_sync_logs','run_id'),('wallet_sync_logs','wallet_id'),('wallet_sync_logs','wallet_name'),('wallet_sync_logs','wallet_address'),('wallet_sync_logs','history_mode'),('wallet_sync_logs','history_limit'),('wallet_sync_logs','status'),('wallet_sync_logs','duration_ms'),('wallet_sync_logs','detail'),('wallet_sync_logs','created_at'),
  ('wallet_history_enrich_state','wallet_id'),('wallet_history_enrich_state','last_id'),('wallet_history_enrich_state','updated_at'),('wallet_history_enrich_state','scan_version'),
  ('wallet_sync_progress','wallet_id'),('wallet_sync_progress','progress'),('wallet_sync_progress','stage'),('wallet_sync_progress','message'),('wallet_sync_progress','started_at'),('wallet_sync_progress','updated_at'),
  ('pi_auth_members','uid'),('pi_auth_members','username'),('pi_auth_members','role'),('pi_auth_members','status'),('pi_auth_members','created_at'),('pi_auth_members','updated_at'),('pi_auth_members','last_login_at'),
  ('pi_auth_sessions','session_hash'),('pi_auth_sessions','uid'),('pi_auth_sessions','expires_at'),('pi_auth_sessions','created_at'),('pi_auth_sessions','last_seen_at'),('pi_auth_sessions','revoked_at'),
  ('pi_member_wallet_access','uid'),('pi_member_wallet_access','wallet_id'),('pi_member_wallet_access','created_at'),
  ('pi_auth_permissions','permission_code'),('pi_auth_permissions','resource'),('pi_auth_permissions','action'),('pi_auth_permissions','description'),('pi_auth_permissions','created_at'),
  ('pi_auth_staff_roles','uid'),('pi_auth_staff_roles','role_code'),('pi_auth_staff_roles','granted_by_uid'),('pi_auth_staff_roles','created_at'),
  ('pi_auth_permission_grants','id'),('pi_auth_permission_grants','uid'),('pi_auth_permission_grants','permission_code'),('pi_auth_permission_grants','effect'),('pi_auth_permission_grants','scope_type'),('pi_auth_permission_grants','scope_id'),('pi_auth_permission_grants','granted_by_uid'),('pi_auth_permission_grants','reason'),('pi_auth_permission_grants','created_at'),('pi_auth_permission_grants','expires_at'),
  ('pi_auth_staff_teams','id'),('pi_auth_staff_teams','team_code'),('pi_auth_staff_teams','team_name'),('pi_auth_staff_teams','is_active'),('pi_auth_staff_teams','created_by_uid'),('pi_auth_staff_teams','created_at'),('pi_auth_staff_teams','updated_at'),
  ('pi_auth_staff_team_members','team_id'),('pi_auth_staff_team_members','uid'),('pi_auth_staff_team_members','added_by_uid'),('pi_auth_staff_team_members','created_at'),
  ('pi_auth_staff_member_assignments','staff_uid'),('pi_auth_staff_member_assignments','member_uid'),('pi_auth_staff_member_assignments','assigned_by_uid'),('pi_auth_staff_member_assignments','created_at'),('pi_auth_staff_member_assignments','expires_at'),
  ('pi_auth_audit_log','id'),('pi_auth_audit_log','actor_uid'),('pi_auth_audit_log','actor_role'),('pi_auth_audit_log','action'),('pi_auth_audit_log','target_type'),('pi_auth_audit_log','target_id'),('pi_auth_audit_log','scope_type'),('pi_auth_audit_log','scope_id'),('pi_auth_audit_log','request_id'),('pi_auth_audit_log','outcome'),('pi_auth_audit_log','reason'),('pi_auth_audit_log','before_json'),('pi_auth_audit_log','after_json'),('pi_auth_audit_log','created_at'),
  ('pi_member_notifications','id'),('pi_member_notifications','uid'),('pi_member_notifications','notification_type'),('pi_member_notifications','title'),('pi_member_notifications','body'),('pi_member_notifications','severity'),('pi_member_notifications','data_json'),('pi_member_notifications','source_key'),('pi_member_notifications','created_at'),('pi_member_notifications','read_at'),
  ('pi_member_notification_preferences','uid'),('pi_member_notification_preferences','channel'),('pi_member_notification_preferences','enabled'),('pi_member_notification_preferences','updated_at'),
  ('pi_owner_transfer_requests','id'),('pi_owner_transfer_requests','current_owner_uid'),('pi_owner_transfer_requests','target_uid'),('pi_owner_transfer_requests','status'),('pi_owner_transfer_requests','created_at'),('pi_owner_transfer_requests','expires_at'),('pi_owner_transfer_requests','responded_at'),('pi_owner_transfer_requests','accepted_by_uid'),
  ('plans','id'),('plans','plan_code'),('plans','plan_name'),('plans','description'),('plans','price_amount'),('plans','price_currency'),('plans','billing_period'),('plans','wallet_limit'),('plans','node_limit'),('plans','history_limit'),('plans','features_json'),('plans','is_active'),('plans','is_public'),('plans','sort_order'),('plans','updated_at'),
  ('app_settings','setting_key'),('app_settings','setting_value'),('app_settings','updated_at')
),
actual(table_name, column_name) AS (
  SELECT 'wallets', name FROM pragma_table_info('wallets')
  UNION ALL SELECT 'wallet_accounts', name FROM pragma_table_info('wallet_accounts')
  UNION ALL SELECT 'wallet_tokens', name FROM pragma_table_info('wallet_tokens')
  UNION ALL SELECT 'wallet_claimables', name FROM pragma_table_info('wallet_claimables')
  UNION ALL SELECT 'wallet_balance_history', name FROM pragma_table_info('wallet_balance_history')
  UNION ALL SELECT 'wallet_history', name FROM pragma_table_info('wallet_history')
  UNION ALL SELECT 'wallet_effects', name FROM pragma_table_info('wallet_effects')
  UNION ALL SELECT 'wallet_sync_state', name FROM pragma_table_info('wallet_sync_state')
  UNION ALL SELECT 'wallet_sync_logs', name FROM pragma_table_info('wallet_sync_logs')
  UNION ALL SELECT 'wallet_history_enrich_state', name FROM pragma_table_info('wallet_history_enrich_state')
  UNION ALL SELECT 'wallet_sync_progress', name FROM pragma_table_info('wallet_sync_progress')
  UNION ALL SELECT 'pi_auth_members', name FROM pragma_table_info('pi_auth_members')
  UNION ALL SELECT 'pi_auth_sessions', name FROM pragma_table_info('pi_auth_sessions')
  UNION ALL SELECT 'pi_member_wallet_access', name FROM pragma_table_info('pi_member_wallet_access')
  UNION ALL SELECT 'pi_auth_permissions', name FROM pragma_table_info('pi_auth_permissions')
  UNION ALL SELECT 'pi_auth_staff_roles', name FROM pragma_table_info('pi_auth_staff_roles')
  UNION ALL SELECT 'pi_auth_permission_grants', name FROM pragma_table_info('pi_auth_permission_grants')
  UNION ALL SELECT 'pi_auth_staff_teams', name FROM pragma_table_info('pi_auth_staff_teams')
  UNION ALL SELECT 'pi_auth_staff_team_members', name FROM pragma_table_info('pi_auth_staff_team_members')
  UNION ALL SELECT 'pi_auth_staff_member_assignments', name FROM pragma_table_info('pi_auth_staff_member_assignments')
  UNION ALL SELECT 'pi_auth_audit_log', name FROM pragma_table_info('pi_auth_audit_log')
  UNION ALL SELECT 'pi_member_notifications', name FROM pragma_table_info('pi_member_notifications')
  UNION ALL SELECT 'pi_member_notification_preferences', name FROM pragma_table_info('pi_member_notification_preferences')
  UNION ALL SELECT 'pi_owner_transfer_requests', name FROM pragma_table_info('pi_owner_transfer_requests')
  UNION ALL SELECT 'plans', name FROM pragma_table_info('plans')
  UNION ALL SELECT 'app_settings', name FROM pragma_table_info('app_settings')
),
missing AS (
  SELECT r.table_name, r.column_name
  FROM required r
  LEFT JOIN actual a ON a.table_name=r.table_name AND a.column_name=r.column_name
  WHERE a.column_name IS NULL
)
SELECT table_name, column_name, 'MISSING' AS result FROM missing
UNION ALL
SELECT '', '', 'OK — all required columns are present' WHERE NOT EXISTS (SELECT 1 FROM missing)
ORDER BY table_name, column_name;

-- QUERY 4: Capture full wallet/auth row counts AFTER migrations.
-- Run before and after; existing wallet/history counts must not decrease.
SELECT 'wallets' AS table_name, COUNT(*) AS row_count FROM wallets
UNION ALL SELECT 'wallet_accounts', COUNT(*) FROM wallet_accounts
UNION ALL SELECT 'wallet_tokens', COUNT(*) FROM wallet_tokens
UNION ALL SELECT 'wallet_claimables', COUNT(*) FROM wallet_claimables
UNION ALL SELECT 'wallet_balance_history', COUNT(*) FROM wallet_balance_history
UNION ALL SELECT 'wallet_history_enrich_state', COUNT(*) FROM wallet_history_enrich_state
UNION ALL SELECT 'wallet_sync_progress', COUNT(*) FROM wallet_sync_progress
UNION ALL SELECT 'wallet_history', COUNT(*) FROM wallet_history
UNION ALL SELECT 'wallet_effects', COUNT(*) FROM wallet_effects
UNION ALL SELECT 'wallet_sync_state', COUNT(*) FROM wallet_sync_state
UNION ALL SELECT 'wallet_sync_logs', COUNT(*) FROM wallet_sync_logs
UNION ALL SELECT 'pi_auth_members', COUNT(*) FROM pi_auth_members
UNION ALL SELECT 'pi_auth_sessions', COUNT(*) FROM pi_auth_sessions
UNION ALL SELECT 'pi_member_wallet_access', COUNT(*) FROM pi_member_wallet_access
UNION ALL SELECT 'pi_auth_staff_roles', COUNT(*) FROM pi_auth_staff_roles
UNION ALL SELECT 'pi_auth_permission_grants', COUNT(*) FROM pi_auth_permission_grants
UNION ALL SELECT 'pi_auth_audit_log', COUNT(*) FROM pi_auth_audit_log
UNION ALL SELECT 'pi_member_notifications', COUNT(*) FROM pi_member_notifications
UNION ALL SELECT 'pi_owner_transfer_requests', COUNT(*) FROM pi_owner_transfer_requests
UNION ALL SELECT 'plans', COUNT(*) FROM plans
UNION ALL SELECT 'app_settings', COUNT(*) FROM app_settings;

-- QUERY 5: Confirm critical indexes exist.
SELECT name FROM sqlite_master
WHERE type='index' AND name IN (
  'idx_wallets_enabled',
  'idx_wallet_tokens_wallet',
  'idx_wallet_claimables_unlock',
  'idx_wallet_balance_history_wallet_time',
  'idx_wallet_sync_logs_wallet_time',
  'idx_wallet_history_wallet_time',
  'idx_wallet_history_wallet_effect',
  'idx_wallet_history_tx_hash',
  'idx_wallet_effects_wallet_created',
  'idx_pi_auth_single_owner',
  'idx_pi_auth_sessions_expiry',
  'idx_pi_auth_grants_subject',
  'idx_pi_auth_grants_expiry',
  'idx_pi_auth_staff_team_members_uid',
  'idx_pi_auth_staff_assignments_member',
  'idx_pi_auth_audit_created',
  'idx_pi_auth_audit_actor',
  'idx_pi_auth_audit_target',
  'idx_pi_member_notifications_dedupe',
  'idx_pi_member_notifications_inbox',
  'idx_pi_owner_transfer_one_pending_per_owner',
  'idx_pi_owner_transfer_current_owner',
  'idx_pi_owner_transfer_target',
  'idx_plans_code',
  'idx_plans_visibility',
  'idx_app_settings_key'
)
ORDER BY name;

-- QUERY 6: Foreign-key violations; a healthy database returns zero rows.
PRAGMA foreign_key_check;

-- QUERY 8: Verify additive Telegram delivery and report objects after migrations 0007–0008.
-- This query does not inspect, alter, or assume the schema of the legacy telegram_queue.
SELECT 'pi_telegram_links' AS object_name,
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_telegram_links') THEN 'PRESENT' ELSE 'MISSING' END AS result
UNION ALL SELECT 'pi_telegram_link_codes',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_telegram_link_codes') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_notification_templates',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_notification_templates') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_telegram_outbox',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_telegram_outbox') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_member_notification_settings',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_notification_settings') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_notification_report_snapshots',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_notification_report_snapshots') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_member_notification_event_preferences',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_notification_event_preferences') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_member_notification_wallet_scope',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_notification_wallet_scope') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_member_notification_wallets',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_notification_wallets') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_telegram_outbox_due',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_telegram_outbox_due') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_notification_report_snapshots_uid_date',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_notification_report_snapshots_uid_date') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_member_notification_wallets_wallet',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_member_notification_wallets_wallet') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'wallet.activity default Telegram template',
  CASE WHEN EXISTS(SELECT 1 FROM pi_notification_templates WHERE template_key='wallet.activity' AND is_active=1) THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'notification_batch_minutes_default setting',
  CASE WHEN EXISTS(SELECT 1 FROM app_settings WHERE setting_key='notification_batch_minutes_default') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'wallet.digest default Telegram template',
  CASE WHEN EXISTS(SELECT 1 FROM pi_notification_templates WHERE template_key='wallet.digest' AND is_active=1) THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'security.alert default Telegram template',
  CASE WHEN EXISTS(SELECT 1 FROM pi_notification_templates WHERE template_key='security.alert' AND is_active=1) THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'system.announcement default Telegram template',
  CASE WHEN EXISTS(SELECT 1 FROM pi_notification_templates WHERE template_key='system.announcement' AND is_active=1) THEN 'PRESENT' ELSE 'MISSING' END
ORDER BY object_name;

-- QUERY 9: Verify Web Push subscription and delivery objects after migration 0010.
SELECT 'pi_member_push_settings' AS object_name,
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_push_settings') THEN 'PRESENT' ELSE 'MISSING' END AS result
UNION ALL SELECT 'pi_web_push_subscriptions',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_web_push_subscriptions') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_web_push_outbox',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_web_push_outbox') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_web_push_subscriptions_uid',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_web_push_subscriptions_uid') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_web_push_outbox_due',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_web_push_outbox_due') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'push_enabled setting',
  CASE WHEN EXISTS(SELECT 1 FROM app_settings WHERE setting_key='push_enabled') THEN 'PRESENT' ELSE 'MISSING' END
ORDER BY object_name;


-- QUERY 10: Verify Support Ticket tables, indexes and append-only guards after migration 0011.
SELECT 'pi_support_tickets' AS object_name,
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_support_tickets') THEN 'PRESENT' ELSE 'MISSING' END AS result
UNION ALL SELECT 'pi_support_ticket_messages',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_support_ticket_messages') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'pi_support_ticket_events',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_support_ticket_events') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_support_tickets_requester_updated',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_requester_updated') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_support_tickets_status_updated',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_status_updated') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_support_tickets_assignee_status',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_assignee_status') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_support_tickets_team_status',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_team_status') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_support_ticket_messages_ticket_created',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_ticket_messages_ticket_created') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'idx_pi_support_ticket_events_ticket_created',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_ticket_events_ticket_created') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'trg_pi_support_ticket_messages_no_update',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_messages_no_update') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'trg_pi_support_ticket_messages_no_delete',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_messages_no_delete') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'trg_pi_support_ticket_events_no_update',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_events_no_update') THEN 'PRESENT' ELSE 'MISSING' END
UNION ALL SELECT 'trg_pi_support_ticket_events_no_delete',
  CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_events_no_delete') THEN 'PRESENT' ELSE 'MISSING' END
ORDER BY object_name;
