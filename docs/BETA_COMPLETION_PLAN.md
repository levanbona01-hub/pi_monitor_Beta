# Pi Monitor Beta — Completion Plan

> **v1.5 source of truth:** Follow [V1_5_REQUIREMENTS_TRACEABILITY.md](V1_5_REQUIREMENTS_TRACEABILITY.md) before every feature, PR, milestone and acceptance review. The user's explicit decision defers all Node work in v1.5 sections 37 and 38 to a later phase; these sections are not Wallet Beta blockers.

## Goal and release scope

Prepare the first complete, testable Pi Monitor Beta for Owner, Admin, Staff, and Member, with wallet management as the primary product capability.

**Node Monitor is explicitly out of scope for this Beta.** Node registration, heartbeat, health monitoring, agents, and Node dashboards are deferred until the first wallet-focused Beta has passed the user's acceptance review.

This checklist is an engineering acceptance plan, not a claim that unchecked features are implemented.

## Historical handoff baseline (2026-12-12)

> The bullets below preserve the handoff snapshot from 2026-12-12. They are historical context, not a live status feed. For current PR/head/CI state, inspect GitHub directly and record evidence against exact SHAs.

- The `main` baseline now includes PR #46 (secure Pi Owner transfer) and PR #47 (Plans/System Settings), both merged on 2026-12-12. Automated tests pass; live Cloudflare deployment and acceptance remain pending.
- At that snapshot, PR #47's Beta Wallet and RBAC workflows passed and migrations 0000–0006 passed local migration smoke. These historical runs do not establish current `main` CI or target-environment acceptance.
- The last recorded Cloudflare observation was Worker v2.4.4; no newer live verification is recorded here. Keep the old Worker source quarantined as rollback evidence until v2.5.0 deployment and safe-delete behavior are verified. Issue #48 records that `pi_owner_transfer_requests` exists and its schema/index were checked; do not repeat the stale claim below that migration 0005 was definitely not applied. The migration ledger itself must be checked if its exact application status is required.
- The existing D1 contains wallet and Pi Auth/RBAC structures. Any future migration must be reconciled against the live schema and migration ledger after backup/preflight; do not rerun a migration merely because this historical checklist says it was pending.
- After deployment, the installer must complete the Pi Browser smoke checklist in `docs/BETA_INSTALLATION.md`. This first controlled install is the user's Beta acceptance review, not a claim of production readiness.
- Node Monitor remains explicitly deferred until the wallet Beta has been installed, tested, and accepted.

## Live repository status snapshot — 2026-12-13 UTC

This is a dated evidence snapshot, not an automatic status feed. Recheck GitHub before each release decision.

- `main` HEAD: `78d56143f6a01181ff64fb03ba061c311a16224b`.
- Merged into `main`: PR #50 (fresh Pi re-authentication for Owner-transfer acceptance), #59 (atomic Wallet balance snapshots), #60 (D1 preflight compound-SELECT compatibility), and #61 (legacy Wallet hard-delete disabled).
- PR #52 and #53 are marked merged by GitHub **into the feature branch for PR #51**, not into `main`. Their security-event producers, Web Push and CSV/XLSX export must not be represented as mainline features until PR #51 is integrated and merged.
- Open PRs at this snapshot: #51 (Draft, integrated Notification Center; mergeable=false), #55 (Draft Support Ticket Center; based on PR #53 branch), #56 (audit-log search/filter; open, mergeable=false), #57 (this documentation PR; after synchronization with main, 11 commits ahead and 0 behind; current head `1fce6c9c93a040d4efd5a536d3fc1ff5c2d3c2fd`), #62 (Draft Admin runtime defaults; based on PR #53 branch), and #63 (Draft Owner-approved maintenance workflow).
- PR #55 exact-head Beta Wallet/RBAC runs #49066963895/#49066963902 were still in progress. PR #62 exact-head runs #49071498733/#49071498737 and PR #63 runs #49072137023/#49072136991 were queued. PR #56 exact-head workflows passed on its current head. PR #57's previous head `56ad81c6c4788b213bc95f7c5ca0f66e61dfcec1` had successful runs #49062120864/#49062120829; after documentation corrections and synchronization, its current head runs #49073965354/#49073965356 are queued. None of these workflow results makes a PR merged or accepted.
- PR #51 integrated head `c78836cdaacfe0cd2b1c26fc6e4dac68f472912a` has no exact-head PR workflow run in the latest lookup and its branch is divergent from main. Do not merge until its ancestry/diff is reconciled and integrated-head CI passes.
- D1 evidence remains limited to Issue #48: QUERY 3 schema PASS; QUERY 4 counts for 21 tables (20 zero, `app_settings` 7); QUERY 5 26/26 indexes PASS; QUERY 6 returned no foreign-key violation rows. Pre-migration baselines for QUERY 1/1A/2 are unavailable. No new live D1 verification or migration was performed for this snapshot.
- Last recorded Cloudflare observation remains Worker v2.4.4; no newer live Worker deployment/version or Pi Browser acceptance is verified. Main source code and local CI are not proof of target-environment acceptance.

## Confirmed repository baseline

- Worker: `PiMonitor_API_v2_5_0_dev.js`.
- Main multi-center UI: `Nexus_Monitor_Centers_v1.html`.
- Default entry point: `index.html` (redirects to the authenticated Nexus Center).
- Archived wallet-first UI: `legacy-wallet-first.html`.
- Legacy Admin Dashboard: `PiMonitor_Admin_Dashboard_v1.html` (do not use as the current entry point; its Delete control is unsafe on the old API).
- Additive migrations: `0000_wallet_core.sql`, `0001_pi_auth.sql`, `0002_rbac_audit.sql`, `0003_notification_center.sql`, `0004_wallet_sync_progress.sql`, `0005_owner_transfer.sql`.
- Existing wallet/history/sync/enrichment tables and Pi Horizon integration.
- Pi authentication, scoped wallet reads, staff assignments/teams, grants, audit log, and in-app notification APIs exist in the development Worker. Pi SDK initialization is awaited before authentication, and Horizon network selection is controlled by `PI_NETWORK`.
- Automated coverage includes mocked route/unit tests, UI syntax/marker tests, an isolated Miniflare D1 integration scenario that runs the Worker against local D1, and an in-memory SQLite migration smoke test. It is not a live remote Cloudflare D1 test or full browser end-to-end evidence.
- The multi-center UI still renders unfinished modules as generic "COMING SOON".
- The current Pi SDK configuration sets `PI_SANDBOX=true`; verify intended environment before release.

## Beta workstreams

### D1 integration validation

- `tests/d1-integration.test.mjs` runs the actual Worker module inside Miniflare with a disposable local D1 database.
- The test applies migrations 0000–0006, seeds Owner/Admin/Staff/Member sessions and wallet records, then exercises wallet list/detail/history paging, sync status, Member access and assignment revocation, Admin global allow/deny, Staff direct/team access, global/wallet/member/team deny precedence, expired Staff assignments and team grants, inactive teams, manual enrichment, wallet CRUD/history preservation, notification ownership/read/preferences, pending/suspended/expired account sessions, Owner protection/bootstrap-once behavior, Owner transfer request/reject/cancel/expiry/acceptance and single-Owner preservation, audit access, and legacy hard-delete protection. Separate Pi SDK tests mock Pi Platform verification to confirm verified UID/username are trusted and invalid access tokens are rejected.
- This is a local D1 integration test using Miniflare's D1 runtime, not a live remote Cloudflare D1 test. Production D1 still requires backup and schema preflight.

### Database baseline

- Added `migrations/0000_wallet_core.sql` for fresh wallet-focused installations. It creates missing wallet, account, token, claimable, balance-history, effect/history, sync-state/log, and enrichment-state tables and indexes.
- It uses `CREATE TABLE/INDEX IF NOT EXISTS` only; it does not alter existing tables or delete records.
- `tests/migration-smoke.py` applies migrations 0000–0006 twice to an in-memory SQLite database, inserts wallet/history/member-access rows, and verifies idempotence and referential integrity.
- This is a SQLite migration smoke test, not a live Cloudflare D1 integration test. Existing D1 databases still need schema preflight and backup before migration.

## Historical implementation checklist (baseline after PRs #7–#41)

Completed and merged to `main`:
- Pi-authenticated Owner/Admin wallet create/update APIs with global `wallets.manage` checks and audit entries. Partial history scans are capped at 1,000 effects to match bounded Horizon pagination; all-history mode continues in bounded sync runs.
- Wallet list search, sorting, and 20-item pagination.
- Wallet detail tabs for account overview, Tokens, claimables, transaction history, and sync logs.
- History paging and filters by effect type and asset; transaction detail view.
- Member wallet assignment UI/API with separate `members.manage` and `wallets.manage` gates.
- Wallet addresses and transaction identifiers are shortened in the UI and copy the full value when clicked.
- Root `index.html` redirects to the authenticated Nexus Center; the former wallet-first page is preserved as `legacy-wallet-first.html`.
- Manual history enrichment is available in the authenticated Wallet History tab, oldest-first, bounded to at most 10 records per request, cursor-continuable, and logged per batch.
- Wallet sync uses an atomic D1 lock, returns HTTP 409 for concurrent runs, and can reclaim a stale lock after 30 minutes.
- Pi logout revokes the server-side session hash before clearing the local browser session.
- Legacy hard-delete is disabled with HTTP 405; disabling a wallet preserves its history.
- Owner permission manager supports grant listing, allow/deny, supported scope selection, expiry, duplicate prevention, and audited revocation.
- Staff assignments support expiry and revocation; Staff direct/team wallet access applies scope and deny precedence.
- Automated test evidence must be read from GitHub Actions for the exact commit SHA. Miniflare D1 and SQLite migration smoke are local automated checks, not live remote Cloudflare D1 tests or full browser end-to-end evidence.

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
- [ ] **Owner transfer — TESTED, NEEDS ACCEPTANCE:** two-party Pi UID confirmation, 24-hour expiry, one pending request, atomic previous-Owner-to-Admin/new-Owner role change, audit trail, and fresh Pi re-authentication at recipient acceptance. PR #50 is merged into `main`; its exact-head Beta Wallet and RBAC workflows each passed 80/80 tests. Live Worker version and Pi Browser/Cloudflare acceptance remain pending.
- [ ] Ensure all protected endpoints use server-issued sessions and default-deny authorization.
- [x] Verify Member wallet isolation and Staff direct/team assignments with scoped deny/expiry cases against Miniflare D1.
- [ ] Audit sensitive successes and denials; keep audit records append-only through application APIs.
- [ ] Remove legacy ADMIN_KEY UI access only after Pi-authenticated Admin flows and regression tests pass.

### 3. Staff and Admin Center

- [x] Complete staff directory, staff activation, assignments with expiry/revocation, team membership, and team-scoped wallet access.
- [x] Complete Owner permission grant/revoke UI with supported scope, expiry, effect (allow/deny), and reason.
- [x] Complete member administration and explicit Member wallet assignment workflows.
- [ ] Complete audit log search/filtering (access checks and audit records for key permission/wallet/assignment operations are implemented).
- [ ] **Plans & system settings — TESTED, NEEDS ACCEPTANCE:** Pi-authenticated API, permission checks, non-secret settings persistence, plan catalog, member read-only catalog, and audit from PR #47 are merged into `main`. Runtime consumption of `default_history_limit` and the canonical Telegram batch setting is being addressed by Draft PR #62 (not in `main`; exact-head CI was queued at the latest review). Other settings such as maintenance mode/default sync interval still require consumer verification. Live D1/Pi Browser acceptance, subscription checkout/payment and entitlement activation remain incomplete.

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


## Current integration status snapshot — 2026-12-21 UTC

This section records a dated GitHub snapshot. Recheck exact PR heads and workflow runs before any merge or release decision.

- `main` remains at `78d56143f6a01181ff64fb03ba061c311a16224b`; no PR in this work session was merged.
- PR #64 Notification Center is open, non-draft, based on `main`, HEAD `4c165e6ad86bdb65c74087582e91d9c7048daa97`. Both exact-head workflows pass: Beta Wallet `50731765439` and RBAC Team `50731765441`. The delivery-time P2 was addressed in both Telegram and Web Push, with regression tests for channel/event preference changes, selected-wallet scope and `pi_member_wallet_access` revocation. Independent Codex code and security reviews are pending.
- PR #65 Audit Log is open, non-draft, based on `main`, HEAD `97e32061e6d9fd49c8fa07ef229d98b67bc59f36`. Both exact-head workflows pass: Beta Wallet `50730791310` and RBAC Team `50730791339`. Independent Codex review status must be checked on GitHub; CI success is not review completion.
- PR #55 Support Ticket Center remains Draft/Open, based on `feature/notification-center-push-delivery`. Documentation checkpoint HEAD `33b7d1e1cda45ca3641c97d6fb12436e0b963fcf` has fresh Beta Wallet run `50731859248` and RBAC Team run `50731859204` in progress at snapshot time. Previous exact-head runs `49076535003` and `49076535009` were cancelled, not passed. The feature is not merged or deployed.
- PR #62 Admin Settings runtime remains Draft/Open at `32f573fa5182ea8729302f03f7a231c88a250b9a`, still based on the older Notification Center branch. Compared with current #55, its branch is 15 commits ahead and 35 behind, so it does not yet contain the latest Support Ticket fixes and migration 0012. Reconcile after #55 exact-head validation; preserve the Admin default-consumer changes and rerun both workflows on the reconciled head.
- PR #63 Owner-approved repository maintenance is open on `main`, HEAD `54da5772f772822584748959ac1ab23427b2c5f5`. Its earlier Beta/RBAC runs were cancelled. The workflow must remain gated by the configured Owner-only `owner-approval` Environment; do not invoke a merge or delete operation as part of routine integration.
- PR #57 is this documentation-only branch. Its previous exact-head runs `49074155609` and `49074155635` were cancelled during Actions cleanup; the new status snapshot is documentation only and does not change runtime behavior.
- PR #55 and #62 remain stacked on an older Notification Center branch. PR #64 is the current replacement candidate on `main`; do not assume the old feature branch is the accepted mainline.
- No live D1 query/migration, Cloudflare Worker deployment, secret change, webhook/Cron setup, Pi network change, merge or branch deletion occurred in this snapshot. Pi Node and v1.5 sections 37–38 remain deferred.
