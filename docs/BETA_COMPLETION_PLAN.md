# Pi Monitor Beta — Completion Plan

## Goal and release scope

Prepare the first complete, testable Pi Monitor Beta for Owner, Admin, Staff, and Member, with wallet management as the primary product capability.

**Node Monitor is explicitly out of scope for this Beta.** Node registration, heartbeat, health monitoring, agents, and Node dashboards are deferred until the first wallet-focused Beta has passed the user's acceptance review.

This checklist is an engineering acceptance plan, not a claim that unchecked features are implemented.

## Confirmed repository baseline

- Worker: `PiMonitor_API_v2_5_0_dev.js`.
- Main multi-center UI: `Nexus_Monitor_Centers_v1.html`.
- Existing wallet-first UI and detailed wallet interactions: `index.html`.
- Existing legacy admin UI: `PiMonitor_Admin_Dashboard_v1.html`.
- Additive migrations: `0000_wallet_core.sql`, `0001_pi_auth.sql`, `0002_rbac_audit.sql`, `0003_notification_center.sql`.
- Existing wallet/history/sync/enrichment tables and Pi Horizon integration.
- Pi authentication, scoped wallet reads, staff assignments/teams, grants, audit log, and in-app notification APIs exist in the development Worker.
- Existing automated coverage is primarily mocked RBAC team testing; this is not live D1 or end-to-end evidence.
- The multi-center UI still renders unfinished modules as generic "COMING SOON".
- The current Pi SDK configuration sets `PI_SANDBOX=true`; verify intended environment before release.

## Beta workstreams

### Database baseline

- Added `migrations/0000_wallet_core.sql` for fresh wallet-focused installations. It creates missing wallet, account, token, claimable, balance-history, effect/history, sync-state/log, and enrichment-state tables and indexes.
- It uses `CREATE TABLE/INDEX IF NOT EXISTS` only; it does not alter existing tables or delete records.
- `tests/migration-smoke.py` applies migrations 0000–0003 twice to an in-memory SQLite database, inserts wallet/history/member-access rows, and verifies idempotence and referential integrity.
- This is a SQLite migration smoke test, not a live Cloudflare D1 integration test. Existing D1 databases still need schema preflight and backup before migration.

## Implementation status (after PRs #7–#9)

Completed and merged to `main`:
- Pi-authenticated Owner/Admin wallet create/update APIs with global `wallets.manage` checks and audit entries.
- Wallet list search, sorting, and 20-item pagination.
- Wallet detail tabs for account overview, Tokens, claimables, transaction history, and sync logs.
- History paging and filters by effect type and asset; transaction detail view.
- Member wallet assignment UI/API with separate `members.manage` and `wallets.manage` gates.
- Wallet addresses and transaction identifiers are shortened in the UI and copy the full value when clicked.
- Automated suite currently covers mocked route authorization, validation, and UI syntax/markers. It is not a live D1 integration test or a full browser end-to-end suite.

Still open in the wallet workstream:
- Live progress updates while a sync is running (current UI refreshes after the request completes and shows stored state/logs).
- Manual history enrichment is available in the authenticated Wallet History tab, bounded to at most 10 records per request and logged per batch.
- Broader D1-backed tests for history cursor/filter SQL, duplicate sync races, and real role-isolation joins.
- Complete audit of all role/scope/deny/expiry combinations.

### 1. Wallet Monitor — highest priority

- [x] Port the core wallet-first list/detail/history/Token/claimable/sync-log capabilities into the authenticated multi-center experience. The legacy `index.html` remains transitional and must not be treated as the Pi-authenticated entry point.
- [x] Complete wallet list search, sorting, pagination, and loading/empty/error states.
- [x] Complete wallet create/edit, enable/disable tracking, server-side duplicate-address prevention, and confirmation flows.
- [x] Do not expose hard-delete in the Beta Wallet UI. Preserve wallet, history, effects, balances, sync state, sync logs, claimables, tokens, and Telegram queue records. The legacy ADMIN_KEY DELETE endpoint has now been disabled (HTTP 405); use disable/enable tracking instead.
- [x] Complete wallet detail: PI account balance, locked PI, tokens, claimable balances, history, sync status, sync logs, and timestamps.
- [x] Complete transaction history paging/filtering and transaction detail, including shortened clickable addresses that copy the full address.
- [ ] Complete manual sync, sync progress/status, error visibility, bounded retries, and safe repeated sync behavior.
- [x] Complete manual history enrichment with bounded batches, retry/backoff, and no duplicate effects.
- [x] Implement explicit Member-to-Wallet assignment and retain scoped Staff access through assigned members/teams; enforce authorization in SQL/API, never only in UI.
- [ ] Verify all wallet reads and mutations for Owner/Admin/Staff/Member, including allow/deny precedence, scope, expiry, assignment, and team scope.

### 2. Identity, account and access foundation

- [ ] Audit Pi login against Pi Platform verification; trust only verified UID/username.
- [ ] Verify Owner bootstrap is one-time and protected; prevent role APIs from modifying/demoting Owner.
- [ ] Complete member activation, suspension, role changes, session expiry/revocation, and logout.
- [ ] Ensure all protected endpoints use server-issued sessions and default-deny authorization.
- [ ] Verify member-to-wallet links and staff/team assignments cannot expose another member's data.
- [ ] Audit sensitive successes and denials; keep audit records append-only through application APIs.
- [ ] Remove legacy ADMIN_KEY UI access only after Pi-authenticated Admin flows and regression tests pass.

### 3. Staff and Admin Center

- [ ] Complete staff directory, staff activation, assignments, expiry, team membership, and team-scoped wallet access.
- [ ] Complete permission grant/revoke UI with scope, expiry, effect (allow/deny), and reason.
- [ ] Complete member administration and wallet assignment workflows.
- [ ] Complete audit log search/filtering and access checks.
- [ ] Complete system settings, plans, notification templates, and server registry only where they support the wallet-focused Beta; do not present an unimplemented server registry as Node monitoring.

### 4. Notifications and reports

- [ ] Connect wallet/sync/security domain events to deduplicated in-app notifications.
- [ ] Verify per-user notification ownership, read/read-all, and preferences.
- [ ] Preserve existing Telegram queue and delivery behavior; do not break current workflows.
- [ ] Add useful wallet and operational reports with permission-checked CSV export.
- [ ] Verify notification retry, deduplication, and error handling.

### 5. Support and service foundation

- [ ] Implement support tickets only if required by the v1.5 product specification: additive ticket/message/assignment tables, member-owned access, staff assigned queue, admin escalation, audit, and tests.
- [ ] Complete plan management and enforce wallet/history limits server-side.
- [ ] Define subscription lifecycle and payment records only where specified.
- [ ] Do not invent a payment provider or treat browser-submitted payment claims as settled. Payment-provider integration remains gated on an explicit provider/settlement definition in project configuration.
- [ ] Keep Node-related plan limits/registry metadata dormant; no Node runtime features in this Beta.

### 6. Security, test and release readiness

- [ ] Audit every Worker route for authentication, authorization, input validation, rate limits, CORS, and safe error handling.
- [ ] Add tests for wallet CRUD, history paging/enrichment, duplicate sync, role/scope isolation, grants/denies, notifications, account status, and Owner protection.
- [ ] Add Cloudflare D1 migration validation using a disposable D1 database (the repository now has a SQLite migration smoke test, not a live D1 test).
- [ ] Add end-to-end role scenarios for Owner, Admin, Staff, and Member.
- [ ] Verify no credentials, Pi access tokens, passphrases, private keys, or secrets are stored or exposed.
- [ ] Document Cloudflare bindings, secrets, Cron schedules, Pi Developer settings, installation, backup, and rollback.
- [ ] Do not run migrations against the existing D1 database until schema inspection, backup, and rollback/forward-fix plan are documented.
- [ ] Do not deploy production Worker or mutate live infrastructure without explicit release authorization.
- [ ] Run the first wallet-focused Beta acceptance session and record findings before declaring the product complete.

## Deferred after successful wallet Beta

The following work starts only after the user evaluates and accepts the wallet-focused Beta:

- Node data model and additive migration.
- Secure Node registration and credential rotation/revocation (credential hashes only).
- Authenticated heartbeat ingestion and last-seen tracking.
- Health/status evaluation and stale/offline thresholds.
- Scoped Node list/detail/history APIs and `nodes.view` / `nodes.manage`.
- Admin/Staff/Member Node UI.
- Lightweight Node Agent contract and deployment instructions.
- Replay, invalid credential, stale heartbeat, revoked Node, and cross-scope tests.

## Data safety rules

1. All schema changes must be additive and accompanied by a migration.
2. Never delete/recreate existing wallet/history tables or records.
3. Never use destructive wallet deletion as a substitute for disable/archive.
4. Never claim mocked tests are live D1 or end-to-end tests.
5. A feature is complete only when its API, UI, authorization, migration (if needed), automated tests, and operational notes are present.
6. Keep all development on a feature branch and submit reviewable changes before merging.
