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
  SELECT t.name, p.name
  FROM sqlite_master AS t
  JOIN pragma_table_info(t.name) AS p
  WHERE t.type='table'
    AND t.name IN ('wallets','wallet_accounts','wallet_tokens','wallet_claimables',
      'wallet_balance_history','wallet_history','wallet_effects','wallet_sync_state','wallet_sync_logs')
),
missing AS (
  SELECT r.table_name, r.column_name
  FROM required r
  LEFT JOIN actual a ON a.table_name=r.table_name AND a.column_name=r.column_name
  WHERE a.column_name IS NULL
)
SELECT
  '' AS table_name,
  COALESCE((SELECT json_group_array(json_object('table_name',table_name,'column_name',column_name)) FROM missing),'[]') AS column_name,
  CASE WHEN EXISTS(SELECT 1 FROM missing) THEN 'MISSING'
       ELSE 'OK — existing wallet-core columns are present' END AS result;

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
  ('app_settings','setting_key'),('app_settings','setting_value'),('app_settings','updated_at'),
  ('wallet_sync_plan_settings','plan_code'),('wallet_sync_plan_settings','cooldown_seconds'),('wallet_sync_plan_settings','updated_at'),
  ('wallet_sync_account_state','uid'),('wallet_sync_account_state','last_manual_sync_at'),('wallet_sync_account_state','updated_at'),
  ('wallet_sync_jobs','id'),('wallet_sync_jobs','uid'),('wallet_sync_jobs','job_type'),('wallet_sync_jobs','idempotency_key'),('wallet_sync_jobs','status'),('wallet_sync_jobs','wallet_count'),('wallet_sync_jobs','completed_count'),('wallet_sync_jobs','failed_count'),('wallet_sync_jobs','created_at'),('wallet_sync_jobs','started_at'),('wallet_sync_jobs','finished_at'),('wallet_sync_jobs','detail'),
  ('wallet_sync_job_items','id'),('wallet_sync_job_items','job_id'),('wallet_sync_job_items','wallet_id'),('wallet_sync_job_items','status'),('wallet_sync_job_items','created_at'),('wallet_sync_job_items','started_at'),('wallet_sync_job_items','finished_at'),('wallet_sync_job_items','detail'),
  ('wallet_sync_scheduler_state','id'),('wallet_sync_scheduler_state','next_run_at'),('wallet_sync_scheduler_state','last_enqueued_at'),
  ('wallet_sync_worker_lock','id'),('wallet_sync_worker_lock','lock_token'),('wallet_sync_worker_lock','locked_until'),
  ('pi_support_tickets','id'),('pi_support_tickets','ticket_number'),('pi_support_tickets','requester_uid'),('pi_support_tickets','title'),('pi_support_tickets','category'),('pi_support_tickets','priority'),('pi_support_tickets','status'),('pi_support_tickets','assigned_staff_uid'),('pi_support_tickets','assigned_team_id'),('pi_support_tickets','assigned_by_uid'),('pi_support_tickets','created_at'),('pi_support_tickets','updated_at'),('pi_support_tickets','first_response_at'),('pi_support_tickets','resolved_at'),('pi_support_tickets','closed_at'),('pi_support_tickets','last_message_at'),('pi_support_tickets','last_message_by_uid'),('pi_support_tickets','version'),('pi_support_tickets','first_response_due_at'),('pi_support_tickets','resolution_due_at'),('pi_support_tickets','sla_policy_id'),('pi_support_tickets','sla_breached_at'),('pi_support_tickets','sla_paused_at'),
  ('pi_support_ticket_sla_policies','id'),('pi_support_ticket_sla_policies','category'),('pi_support_ticket_sla_policies','priority'),('pi_support_ticket_sla_policies','first_response_target_minutes'),('pi_support_ticket_sla_policies','resolution_target_minutes'),('pi_support_ticket_sla_policies','pause_on_waiting_member'),('pi_support_ticket_sla_policies','is_active'),('pi_support_ticket_sla_policies','created_at'),('pi_support_ticket_sla_policies','updated_at'),
  ('pi_auth_login_rate_limits','ip_hash'),('pi_auth_login_rate_limits','window_started_at'),('pi_auth_login_rate_limits','attempt_count'),('pi_auth_login_rate_limits','updated_at')
),
actual(table_name,column_name) AS (
  SELECT e.name, p.name
  FROM existing_tables AS e
  JOIN pragma_table_info(e.name) AS p
),
missing AS (
  SELECT r.table_name,r.column_name FROM required r
  JOIN existing_tables e ON e.name=r.table_name
  LEFT JOIN actual a ON a.table_name=r.table_name AND a.column_name=r.column_name
  WHERE a.column_name IS NULL
)
SELECT
  '' AS table_name,
  COALESCE((SELECT json_group_array(json_object('table_name',table_name,'column_name',column_name)) FROM missing),'[]') AS column_name,
  CASE WHEN EXISTS(SELECT 1 FROM missing) THEN 'MISSING'
       ELSE 'OK — existing plan/settings columns are compatible or the tables will be created by migration 0006' END AS result;

-- QUERY 2: Wallet data row-count baseline. Run BEFORE and AFTER migrations.
-- Existing wallet/history counts must not decrease.
SELECT
  (SELECT COUNT(*) FROM wallets) AS wallets,
  (SELECT COUNT(*) FROM wallet_accounts) AS wallet_accounts,
  (SELECT COUNT(*) FROM wallet_tokens) AS wallet_tokens,
  (SELECT COUNT(*) FROM wallet_claimables) AS wallet_claimables,
  (SELECT COUNT(*) FROM wallet_balance_history) AS wallet_balance_history,
  (SELECT COUNT(*) FROM wallet_history) AS wallet_history,
  (SELECT COUNT(*) FROM wallet_effects) AS wallet_effects,
  (SELECT COUNT(*) FROM wallet_sync_state) AS wallet_sync_state,
  (SELECT COUNT(*) FROM wallet_sync_logs) AS wallet_sync_logs;

-- QUERY 3: Full Beta schema check. Run AFTER applying migrations 0000-0016.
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
  ('pi_auth_members','uid'),('pi_auth_members','username'),('pi_auth_members','role'),('pi_auth_members','status'),('pi_auth_members','plan_code'),('pi_auth_members','created_at'),('pi_auth_members','updated_at'),('pi_auth_members','last_login_at'),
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
  SELECT t.name, p.name
  FROM sqlite_master AS t
  JOIN pragma_table_info(t.name) AS p
  WHERE t.type='table'
    AND t.name IN ('wallets','wallet_accounts','wallet_tokens','wallet_claimables',
      'wallet_balance_history','wallet_history','wallet_effects','wallet_sync_state','wallet_sync_logs',
      'wallet_history_enrich_state','wallet_sync_progress','pi_auth_members','pi_auth_sessions',
      'pi_member_wallet_access','pi_auth_permissions','pi_auth_staff_roles','pi_auth_permission_grants',
      'pi_auth_staff_teams','pi_auth_staff_team_members','pi_auth_staff_member_assignments',
      'pi_auth_audit_log','pi_member_notifications','pi_member_notification_preferences',
      'pi_owner_transfer_requests','plans','app_settings','pi_support_tickets','pi_support_ticket_sla_policies',
      'wallet_sync_plan_settings','wallet_sync_account_state','wallet_sync_jobs','wallet_sync_job_items','wallet_sync_scheduler_state','wallet_sync_worker_lock')
),
missing AS (
  SELECT r.table_name, r.column_name
  FROM required r
  LEFT JOIN actual a ON a.table_name=r.table_name AND a.column_name=r.column_name
  WHERE a.column_name IS NULL
)
SELECT
  '' AS table_name,
  COALESCE((SELECT json_group_array(json_object('table_name',table_name,'column_name',column_name)) FROM missing),'[]') AS column_name,
  CASE WHEN EXISTS(SELECT 1 FROM missing) THEN 'MISSING'
       ELSE 'OK — all required columns are present' END AS result;

-- QUERY 4: Capture full wallet/auth row counts AFTER migrations.
-- Run before and after; existing wallet/history counts must not decrease.
SELECT
  (SELECT COUNT(*) FROM wallets) AS wallets,
  (SELECT COUNT(*) FROM wallet_accounts) AS wallet_accounts,
  (SELECT COUNT(*) FROM wallet_tokens) AS wallet_tokens,
  (SELECT COUNT(*) FROM wallet_claimables) AS wallet_claimables,
  (SELECT COUNT(*) FROM wallet_balance_history) AS wallet_balance_history,
  (SELECT COUNT(*) FROM wallet_history_enrich_state) AS wallet_history_enrich_state,
  (SELECT COUNT(*) FROM wallet_sync_progress) AS wallet_sync_progress,
  (SELECT COUNT(*) FROM wallet_history) AS wallet_history,
  (SELECT COUNT(*) FROM wallet_effects) AS wallet_effects,
  (SELECT COUNT(*) FROM wallet_sync_state) AS wallet_sync_state,
  (SELECT COUNT(*) FROM wallet_sync_logs) AS wallet_sync_logs,
  (SELECT COUNT(*) FROM pi_auth_members) AS pi_auth_members,
  (SELECT COUNT(*) FROM pi_auth_sessions) AS pi_auth_sessions,
  (SELECT COUNT(*) FROM pi_member_wallet_access) AS pi_member_wallet_access,
  (SELECT COUNT(*) FROM pi_auth_staff_roles) AS pi_auth_staff_roles,
  (SELECT COUNT(*) FROM pi_auth_permission_grants) AS pi_auth_permission_grants,
  (SELECT COUNT(*) FROM pi_auth_audit_log) AS pi_auth_audit_log,
  (SELECT COUNT(*) FROM pi_member_notifications) AS pi_member_notifications,
  (SELECT COUNT(*) FROM pi_owner_transfer_requests) AS pi_owner_transfer_requests,
  (SELECT COUNT(*) FROM plans) AS plans,
  (SELECT COUNT(*) FROM app_settings) AS app_settings,
  (SELECT COUNT(*) FROM wallet_sync_plan_settings) AS wallet_sync_plan_settings,
  (SELECT COUNT(*) FROM wallet_sync_account_state) AS wallet_sync_account_state,
  (SELECT COUNT(*) FROM wallet_sync_jobs) AS wallet_sync_jobs,
  (SELECT COUNT(*) FROM wallet_sync_job_items) AS wallet_sync_job_items;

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
  'idx_wallet_history_enrich_candidates',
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
  'idx_app_settings_key',
  'idx_pi_support_tickets_requester_updated',
  'idx_pi_support_tickets_status_updated',
  'idx_pi_support_tickets_assignee_status',
  'idx_pi_support_tickets_team_status',
  'idx_pi_support_ticket_messages_ticket_created',
  'idx_pi_support_ticket_events_ticket_created',
  'idx_pi_support_ticket_messages_idempotency',
  'idx_pi_support_tickets_sla_due',
  'idx_pi_support_ticket_sla_policies_active',
  'idx_wallet_sync_account_state_last_manual',
  'idx_wallet_sync_jobs_uid_created',
  'idx_wallet_sync_jobs_status_created',
  'idx_wallet_sync_job_items_queue',
  'idx_wallet_sync_job_items_job',
  'idx_wallet_sync_job_items_one_active_wallet'
)
ORDER BY name;

-- QUERY 6: Foreign-key violations; a healthy database returns zero rows.
PRAGMA foreign_key_check;

-- QUERY 8: Verify additive Telegram delivery and report objects after migrations 0007–0008.
-- This query does not inspect, alter, or assume the schema of the legacy telegram_queue.
SELECT
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_telegram_links') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_telegram_links,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_telegram_link_codes') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_telegram_link_codes,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_notification_templates') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_notification_templates,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_telegram_outbox') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_telegram_outbox,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_notification_settings') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_member_notification_settings,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_notification_report_snapshots') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_notification_report_snapshots,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_notification_event_preferences') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_member_notification_event_preferences,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_notification_wallet_scope') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_member_notification_wallet_scope,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_notification_wallets') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_member_notification_wallets,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_telegram_outbox_due') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_telegram_outbox_due,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_notification_report_snapshots_uid_date') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_notification_report_snapshots_uid_date,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_member_notification_wallets_wallet') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_member_notification_wallets_wallet,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pi_notification_templates WHERE template_key='wallet.activity' AND is_active=1) THEN 'PRESENT' ELSE 'MISSING' END) AS wallet_activity_default_telegram_template,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM app_settings WHERE setting_key='notification_batch_minutes_default') THEN 'PRESENT' ELSE 'MISSING' END) AS notification_batch_minutes_default_setting,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pi_notification_templates WHERE template_key='wallet.digest' AND is_active=1) THEN 'PRESENT' ELSE 'MISSING' END) AS wallet_digest_default_telegram_template,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pi_notification_templates WHERE template_key='security.alert' AND is_active=1) THEN 'PRESENT' ELSE 'MISSING' END) AS security_alert_default_telegram_template,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pi_notification_templates WHERE template_key='system.announcement' AND is_active=1) THEN 'PRESENT' ELSE 'MISSING' END) AS system_announcement_default_telegram_template;

-- QUERY 9: Verify Web Push subscription and delivery objects after migration 0010.
SELECT
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_member_push_settings') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_member_push_settings,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_web_push_subscriptions') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_web_push_subscriptions,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_web_push_outbox') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_web_push_outbox,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_web_push_subscriptions_uid') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_web_push_subscriptions_uid,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_web_push_outbox_due') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_web_push_outbox_due,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM app_settings WHERE setting_key='push_enabled') THEN 'PRESENT' ELSE 'MISSING' END) AS push_enabled_setting;


-- QUERY 10: Verify Support Ticket tables, idempotency column/index and append-only guards after migrations 0011-0012.
SELECT
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_support_tickets') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_support_tickets,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_support_ticket_messages') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_support_ticket_messages,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_support_ticket_events') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_support_ticket_events,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_support_ticket_messages') WHERE name='idempotency_key') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_support_ticket_messages_idempotency_key,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_requester_updated') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_tickets_requester_updated,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_status_updated') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_tickets_status_updated,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_assignee_status') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_tickets_assignee_status,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_team_status') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_tickets_team_status,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_ticket_messages_ticket_created') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_ticket_messages_ticket_created,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_ticket_events_ticket_created') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_ticket_events_ticket_created,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_ticket_messages_idempotency') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_ticket_messages_idempotency,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_messages_no_update') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_messages_no_update,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_messages_no_delete') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_messages_no_delete,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_events_no_update') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_events_no_update,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_events_no_delete') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_events_no_delete;

-- QUERY 11: Support Ticket permissions must be provisionable through the Owner RBAC grant flow.
-- Expected: exactly two rows, tickets.view and tickets.manage. Migration 0011 seeds these
-- additively so databases that already applied migration 0002 also receive the permissions.
SELECT permission_code, resource, action
FROM pi_auth_permissions
WHERE permission_code IN ('tickets.view','tickets.manage')
ORDER BY permission_code;


-- SLA schema validation also reruns after Admin runtime settings are merged to main.
-- QUERY 12: Verify SLA schema after migration 0013. No default SLA targets are assumed.
SELECT
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_support_ticket_sla_policies') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_support_ticket_sla_policies,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_support_tickets') WHERE name='first_response_due_at') THEN 'PRESENT' ELSE 'MISSING' END) AS first_response_due_at,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_support_tickets') WHERE name='resolution_due_at') THEN 'PRESENT' ELSE 'MISSING' END) AS resolution_due_at,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_support_tickets') WHERE name='sla_policy_id') THEN 'PRESENT' ELSE 'MISSING' END) AS sla_policy_id,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_support_tickets') WHERE name='sla_breached_at') THEN 'PRESENT' ELSE 'MISSING' END) AS sla_breached_at,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_support_tickets') WHERE name='sla_paused_at') THEN 'PRESENT' ELSE 'MISSING' END) AS sla_paused_at,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_tickets_sla_due') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_tickets_sla_due,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_support_ticket_sla_policies_active') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_support_ticket_sla_policies_active,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_sla_policy_insert') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_sla_policy_insert,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_sla_policy_update') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_sla_policy_update,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_sla_policy_no_mismatch_update') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_sla_policy_no_mismatch_update,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_sla_policy_no_referenced_delete') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_sla_policy_no_referenced_delete,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_sla_policy_no_referenced_id_change') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_sla_policy_no_referenced_id_change,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_pi_support_ticket_sla_policy_no_referenced_replace') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_pi_support_ticket_sla_policy_no_referenced_replace;


-- QUERY 13: Capture Support Ticket row counts after migrations 0011-0013.
-- Compare before/after test or deployment runs; existing ticket/message/event rows must not decrease.
SELECT
  (SELECT COUNT(*) FROM pi_support_tickets) AS pi_support_tickets,
  (SELECT COUNT(*) FROM pi_support_ticket_messages) AS pi_support_ticket_messages,
  (SELECT COUNT(*) FROM pi_support_ticket_events) AS pi_support_ticket_events,
  (SELECT COUNT(*) FROM pi_support_ticket_sla_policies) AS pi_support_ticket_sla_policies;


-- QUERY 14: Verify Pi login throttle storage and columns added by migration 0016.
SELECT
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_auth_login_rate_limits') THEN 'PRESENT' ELSE 'MISSING' END) AS pi_auth_login_rate_limits,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_auth_login_rate_limits') WHERE name='ip_hash') THEN 'PRESENT' ELSE 'MISSING' END) AS ip_hash,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_auth_login_rate_limits') WHERE name='window_started_at') THEN 'PRESENT' ELSE 'MISSING' END) AS window_started_at,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_auth_login_rate_limits') WHERE name='attempt_count') THEN 'PRESENT' ELSE 'MISSING' END) AS attempt_count,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_table_info('pi_auth_login_rate_limits') WHERE name='updated_at') THEN 'PRESENT' ELSE 'MISSING' END) AS updated_at,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_pi_auth_login_rate_limits_updated') THEN 'PRESENT' ELSE 'MISSING' END) AS idx_pi_auth_login_rate_limits_updated;


-- QUERY 15: Report Member accounts whose current Wallet assignments exceed their configured plan limit.
-- Expected result: zero rows. Resolve any listed account by unassigning excess Wallet access before Beta acceptance.
SELECT m.uid,m.username,COALESCE(m.plan_code,'FREE') AS plan_code,
       COUNT(a.wallet_id) AS assigned_wallet_count,
       COALESCE(p.wallet_limit,1) AS wallet_limit
FROM pi_auth_members m
LEFT JOIN plans p ON p.plan_code=COALESCE(m.plan_code,'FREE')
LEFT JOIN pi_member_wallet_access a ON a.uid=m.uid
WHERE m.role='member'
GROUP BY m.uid,m.username,m.plan_code,p.wallet_limit
HAVING COUNT(a.wallet_id)>COALESCE(p.wallet_limit,1)
ORDER BY assigned_wallet_count DESC,m.username;


-- QUERY 16: Verify all D1 triggers that enforce Member Wallet plan limits.
SELECT
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_member_wallet_limit_insert') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_member_wallet_limit_insert,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_member_wallet_limit_update') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_member_wallet_limit_update,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_plan_wallet_limit_insert') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_plan_wallet_limit_insert,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_plan_wallet_limit_update') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_plan_wallet_limit_update,
  (SELECT CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_member_plan_wallet_limit_update') THEN 'PRESENT' ELSE 'MISSING' END) AS trg_member_plan_wallet_limit_update;
