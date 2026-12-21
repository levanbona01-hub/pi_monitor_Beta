# Pi Monitor Beta — Completion Plan

> **v1.5 source of truth:** Follow [V1_5_REQUIREMENTS_TRACEABILITY.md](V1_5_REQUIREMENTS_TRACEABILITY.md) before every feature, PR, milestone and acceptance review. The user's explicit decision defers all Node work in v1.5 sections 37 and 38 to a later phase; these sections are not Wallet Beta blockers.

## Goal and release scope

Prepare the first complete, testable Pi Monitor Beta for Owner, Admin, Staff, and Member, with wallet management as the primary product capability.

**Node Monitor is explicitly out of scope for this Beta.** Node registration, heartbeat, health monitoring, agents, and Node dashboards are deferred until the first wallet-focused Beta has passed the user's acceptance review.

This checklist is an engineering acceptance plan, not a claim that unchecked features are implemented.

## Current handoff status (2026-12-13)

- The `main` baseline includes PR #46 (secure Pi Owner transfer) and PR #47 (Plans/System Settings), both merged on 2026-12-12. Follow-up PR #50 adds fresh Pi re-authentication at Owner-transfer acceptance; its two CI workflows pass (80/80 tests each), but it remains open/not merged. Live Cloudflare deployment and acceptance remain pending.
- Latest validated code on `main`: 80/80 JavaScript tests pass in the Beta Wallet workflow; RBAC workflow also passes. PR #47 final runs: Beta Wallet #151 and RBAC #117, including plans/settings and Owner-transfer D1 integration scenarios and migration smoke for 0000–0006.
- The repository candidate `PiMonitor_API_v2_5_0_dev.js` has **not** been deployed to Cloudflare. The previously observed Worker is still v2.4.4; its missing Admin Center routes explain the legacy Dashboard endpoint errors. Upgrade only after CI, backup and read-only D1 preflight. Migration 0005 has not been applied to the live D1.
- The existing D1 already contains wallet and Pi Auth/RBAC tables from earlier setup. Migration 0005 is additive and must not be applied to the live database until backup and schema preflight are complete.
- After deployment, the installer must complete the Pi Browser smoke checklist in `docs/BETA_INSTALLATION.md`. This first controlled install is the user's Beta acceptance review, not a claim of production readiness.
- Node Monitor remains explicitly deferred until the wallet Beta has been installed, tested, and accepted.

## Confirmed repository baseline

- Worker: `PiMonitor_API_v2_5_0_dev.js`.
- Main multi-center UI: `Nexus_Monitor_Centers_v1.html`.
- Existing wallet-first UI and detailed wallet interactions: `index.html`.
- Existing legacy admin UI: `PiMonitor_Admin_Dashboard_v1.html`.
- Additive migrations: `0000_wallet_core.sql`, `0001_pi_auth.sql`, `0002_rbac_audit.sql`, `0003_notification_center.sql`, `0004_wallet_sync_progress.sql`, `0005_owner_transfer.sql`.
- Existing wallet/history/sync/enrichment tables and Pi Horizon integration.
- Pi authentication, scoped wallet reads, staff assignments/teams, grants, audit log, and in-app notification APIs exist in the development Worker. Pi SDK initialization is awaited before authentication, and Horizon network selection is controlled by `PI_NETWORK`.
- Automated coverage includes mocked route/unit tests, UI syntax/marker tests, an isolated Miniflare D1 integration scenario that runs the Worker against local D1, and an in-memory SQLite migration smoke test. It is not a live remote Cloudflare D1 test or full browser end-to-end evidence.
- The multi-center UI still renders unfinished modules as generic "COMING SOON".
- The current Pi SDK configuration sets `PI_SANDBOX=true`; verify intended environment before release.

## Beta workstreams

### D1 integration validation

- `tests/d1-integration.test.mjs` runs the actual Worker module inside Miniflare with a disposable local D1 database.
- The test applies migrations 0000–0006, seeds Owner/Admin/Staff/Member sessions and wallet records, then exercises wallet list/detail/history paging, sync status, Member access and assignment revocation, Admin global allow/deny, Staff direct/team access, global/wallet/member/team deny precedence, expired Staff assignments and team grants, inactive teams, manual enrichment, wallet CRUD/history preservation, notification ownership/read/preferences, pending/suspended/expired account sessions, Owner protection/bootstrap-once behavior, Owner transfer request/reject/cancel/expiry/acceptance and single-Owner preservation, audit access/search/filter/pagination/details and denied-permission recording, legacy ADMIN_KEY mutation audit coverage, and legacy hard-delete protection. Separate Pi SDK tests mock Pi Platform verification to confirm verified UID/username are trusted and invalid access tokens are rejected.
- This is a local D1 integration test using Miniflare's D1 runtime, not a live remote Cloudflare D1 test. Production D1 still requires backup and schema preflight.

### Database baseline

- Added `migrations/0000_wallet_core.sql` for fresh wallet-focused installations. It creates missing wallet, account, token, claimable, balance-history, effect/history, sync-state/log, and enrichment-state tables and indexes.
- It uses `CREATE TABLE/INDEX IF NOT EXISTS` only; it does not alter existing tables or delete records.
- `tests/migration-smoke.py` applies migrations 0000–0005 twice to an in-memory SQLite database, inserts wallet/history/member-access rows, and verifies idempotence and referential integrity.
- This is a SQLite migration smoke test, not a live Cloudflare D1 integration test. Existing D1 databases still need schema preflight and backup before migration.

## Implementation status (after PRs #7–#41)

Completed and merged to `main`:
- Pi-authenticated Owner/Admin wallet create/update APIs with global `wallets.manage` checks and audit entries. Partial history scans are capped at 1,000 effects to match bounded Horizon pagination; all-history mode continues in bounded sync runs.
- Wallet list search, sorting, and 20-item pagination.
- Wallet detail tabs for account overview, Tokens, claimables, transaction history, and sync logs.
- History paging and filters by effect type and asset; transaction detail view.
- Member wallet assignment UI/API with separate `members.manage` and `wallets.manage` gates.
- Wallet addresses and transaction identifiers are shortened in the UI and copy the full value when clicked.
- Root `index.html` now opens the authenticated Nexus Center by default; the previous wallet-first page is preserved as `legacy-wallet-first.html`.
- Manual history enrichment is available in the authenticated Wallet History tab, oldest-first, bounded to at most 10 records per request, cursor-continuable, and logged per batch.
- Wallet sync uses an atomic D1 lock, returns HTTP 409 for concurrent runs, and can reclaim a stale lock after 30 minutes.
- Pi logout revokes the server-side session hash before clearing the local browser session.
- Legacy hard-delete is disabled with HTTP 405; disabling a wallet preserves its history.
- Owner permission manager supports grant listing, allow/deny, supported scope selection, expiry, duplicate prevention, and audited revocation.
- Staff assignments support expiry and revocation; Staff direct/team wallet access applies scope and deny precedence.
- Latest automated suite: 78 passing tests, including the isolated Miniflare D1 integration scenario, plus the SQLite migration smoke test. These are not live remote Cloudflare D1 tests or full browser end-to-end evidence.

Still open in the wallet workstream:
- Remaining D1-backed gap: a more exhaustive route-by-route matrix of role, scope, expiry, and deny combinations. Core Member/Staff/Admin isolation, team scope, global/wallet/member/team deny precedence, assignment and grant expiry, inactive-team revocation, history cursor/filter SQL, and concurrent/stale sync-lock behavior already run against Miniflare D1.
- Complete audit of all role/scope/deny/expiry combinations across every Worker route.

### 1. Wallet Monitor — highest priority

- [x] Port the core wallet-first list/detail/history/Token/claimable/sync-log capabilities into the authenticated multi-center experience. The legacy `index.html` remains transitional and must not be treated as the Pi-authenticated entry point.
- [x] Complete wallet list search, sorting, pagination, and loading/empty/error states.
- [x] Complete wallet create/edit, enable/disable tracking, server-side duplicate-address prevention, and confirmation flows.
- [x] Do not expose hard-delete in the Beta Wallet UI. Preserve wallet, history, effects, balances, sync state, sync logs, claimables, tokens, and Telegram queue records. The legacy ADMIN_KEY DELETE endpoint has now been disabled (HTTP 405); use disable/enable tracking instead.
- [x] Complete wallet detail: PI account balance, locked PI, tokens, claimable balances, history, sync status, sync logs, and timestamps.
- [x] Complete transaction history paging/filtering and transaction detail, including shortened clickable addresses that copy the full address.
- [x] Complete staged live manual-sync progress updates; manual sync, stored status/error/logs, bounded Horizon retries and duplicate-run protection are implemented.
- [x] Acquire an atomic D1 per-wallet lock before manual sync; concurrent requests receive HTTP 409 and stale locks are recoverable after 30 minutes.
- [x] Complete manual history enrichment with bounded batches, retry/backoff, and no duplicate effects.
- [x] Implement explicit Member-to-Wallet assignment and retain scoped Staff access through assigned members/teams; enforce authorization in SQL/API, never only in UI.
- [ ] Finish the route-by-route audit of all wallet reads and mutations for Owner/Admin/Staff/Member, including every allow/deny precedence, scope, expiry, assignment, and team-scope combination. Core D1 scenarios now cover Owner, Admin global allow/deny, Member isolation and assignment revocation, Staff direct assignment, and Staff team access with cross-scope deny/expiry handling.

### 2. Identity, account and access foundation

- [x] Verify Pi Platform login identity handling and negative-token rejection. Tests confirm the Worker stores only UID/username returned by Pi's `/v2/me` verification response and ignores browser-supplied identity fields.
- [x] Verify Owner bootstrap is one-time and protected; prevent role APIs from modifying/demoting Owner. D1 tests cover repeat bootstrap and Owner demotion/suspension denial.
- [x] Verify pending/active/suspended account session gating, session expiry, and server-side Pi logout revocation.
- [ ] Complete the role-change transition matrix.
- [ ] **Owner transfer — TESTED, NEEDS ACCEPTANCE:** two-party Pi UID confirmation, 24-hour expiry, one pending request, atomic previous-Owner-to-Admin/new-Owner role change, audit trail. PR #50 additionally requires fresh Pi SDK authentication at acceptance and server-side verification of the new Pi access token against both the active session UID and intended recipient UID. Both PR #50 GitHub workflows passed (80/80 tests each, including Miniflare/SQLite); PR #50 remains open/not merged. Live Cloudflare Worker deployment and Pi Browser acceptance remain pending.
- [ ] Ensure all protected endpoints use server-issued sessions and default-deny authorization.
- [x] Verify Member wallet isolation and Staff direct/team assignments with scoped deny/expiry cases against Miniflare D1.
- [ ] Audit sensitive successes and denials; keep audit records append-only through application APIs. PR #65 adds denied Admin permission-check records and tests; remaining direct Owner-only and wallet-scope denial paths still require route-by-route review.
- [ ] Remove legacy ADMIN_KEY UI access only after Pi-authenticated Admin flows and regression tests pass.

### 3. Staff and Admin Center

- [x] Complete staff directory, staff activation, assignments with expiry/revocation, team membership, and team-scoped wallet access.
- [x] Complete Owner permission grant/revoke UI with supported scope, expiry, effect (allow/deny), and reason.
- [x] Complete member administration and explicit Member wallet assignment workflows.
- [ ] Complete audit log search/filtering — `IMPLEMENTED; CODE TESTS PASSED AT PRIOR CODE-IDENTICAL HEAD; CURRENT HEAD CI UNVERIFIED` on PR #65: free-text/exact filters, UTC date range, keyset pagination, record before/after details, default-deny `audit.view`, denied permission audit events, and active legacy ADMIN_KEY mutation coverage. The automated tests and both workflows passed at code commit `93bccc2ee6b7d580ddf3038675966a5f3c63052f`; current HEAD `490bc58bdafb8f04a66bf48d935ed87165ecf304` changes only documentation. Its workflow runs `49100389138` and `49100389162` report `failure`, but the Jobs API shows both jobs still `queued` with no steps/runner and log download returns `BlobNotFound`; GitHub rejects retry with HTTP 403. Do not treat this as a code-test failure or as a verified green current HEAD. Re-run both workflows once Actions execution is available. Live D1/browser acceptance and Owner acceptance remain separate.
- [ ] **Plans & system settings — TESTED, NEEDS ACCEPTANCE:** Pi-authenticated API, permission checks, non-secret settings persistence, plan catalog, member read-only catalog, and audit are implemented in PR #47; runtime application of maintenance/sync/history/Telegram settings remains pending; both CI workflows and migration smoke passed. Live D1/Pi Browser acceptance pending. Subscription checkout/payment, entitlement activation, Telegram secrets and Node settings remain gated/deferred.

### 4. Notifications and reports

- [ ] Connect wallet/sync/security domain events to deduplicated in-app notifications.
- [x] Verify per-user notification ownership, read/read-all, and preferences against Miniflare D1.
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
- [x] Add tests for wallet CRUD, history paging/enrichment, duplicate sync locking, core role/scope isolation, grants/denies, and additive migration behavior.
- [x] Add D1 coverage for notification ownership/read/preferences, account-status transitions, expired sessions, Owner protection/bootstrap-once, team-scope grants/denies/expiry, and wallet history preservation.
- [x] Add Pi Platform verification tests for trusted identity fields and invalid-token rejection.
- [ ] Expand the remaining route-by-route matrix for all role/scope/expiry/deny combinations and add full browser end-to-end role scenarios.
- [x] Add isolated Miniflare D1 integration tests for migrations and Worker wallet/RBAC routes. A live remote Cloudflare D1 preflight is still required before release.
- [ ] Add end-to-end role scenarios for Owner, Admin, Staff, and Member.
- [ ] Verify no credentials, Pi access tokens, passphrases, private keys, or secrets are stored or exposed.
- [x] Document Cloudflare bindings, secrets, Cron schedules, Pi Developer settings, installation, and backup preflight in `docs/BETA_INSTALLATION.md`; a verified rollback procedure and real D1 dry-run remain open.
- [ ] Do not run migrations against the existing D1 database until schema inspection, backup, and rollback/forward-fix plan are documented.
- [ ] Do not deploy production Worker or mutate live infrastructure without explicit release authorization.
- [ ] Run the first wallet-focused Beta acceptance session and record findings before declaring the product complete.

## Deferred after successful wallet Beta — v1.5 sections 37 and 38

By explicit user decision, all requirements related to Pi Node monitoring and Node architecture in v1.5 sections 37 and 38 are deferred to a later phase. They are not part of current Beta scope or its acceptance blockers. This includes Node data model/migrations, registration, credentials, heartbeat, health/status, Node APIs/UI/permissions, Node Agent, multi-server Node ownership/lease/fencing/checkpoint handoff, primary/standby Node sources, automatic failover/failback, reconciliation and Node-specific tests. Do not begin this work until the user authorizes the Node phase.

## Data safety rules

1. All schema changes must be additive and accompanied by a migration.
2. Never delete/recreate existing wallet/history tables or records.
3. Never use destructive wallet deletion as a substitute for disable/archive.
4. Never claim mocked tests are live D1 or end-to-end tests.
5. A feature is complete only when its API, UI, authorization, migration (if needed), automated tests, and operational notes are present.
6. Keep all development on a feature branch and submit reviewable changes before merging.
