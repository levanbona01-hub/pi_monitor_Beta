# Pi Monitor Beta — Completion Plan

> **v1.5 source of truth:** Follow [V1_5_REQUIREMENTS_TRACEABILITY.md](V1_5_REQUIREMENTS_TRACEABILITY.md) before every feature, PR, milestone and acceptance review. The user's explicit decision defers all Node work in v1.5 sections 37 and 38 to a later phase; these sections are not Wallet Beta blockers.

## Goal and release scope

Prepare the first complete, testable Pi Monitor Beta for Owner, Admin, Staff, and Member, with wallet management as the primary product capability.

**Node Monitor is explicitly out of scope for this Beta.** Node registration, heartbeat, health monitoring, agents, and Node dashboards are deferred until the first wallet-focused Beta has passed the user's acceptance review.

This checklist is an engineering acceptance plan, not a claim that unchecked features are implemented.

## Current handoff status (2026-12-13)

- The `main` baseline now includes PR #46 (secure Pi Owner transfer) and PR #47 (Plans/System Settings), both merged on 2026-12-12. Automated tests pass; live Cloudflare deployment and acceptance remain pending.
- Latest validated `main` baseline remains separate from open PRs. PR #51 branch currently passes 82/82 JavaScript tests in both Beta Wallet and RBAC workflows; migration smoke covers 0000–0008. PR #51 is still draft/open and not merged. PR #47 final runs: Beta Wallet #151 and RBAC #117, including plans/settings and Owner-transfer D1 integration scenarios and migration smoke for 0000–0006.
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
- The test applies migrations 0000–0010, seeds Owner/Admin/Staff/Member sessions and wallet records, then exercises wallet list/detail/history paging, sync status, Member access and assignment revocation, Admin global allow/deny, Staff direct/team access, global/wallet/member/team deny precedence, expired Staff assignments and team grants, inactive teams, manual enrichment, wallet CRUD/history preservation, notification ownership/read/preferences, pending/suspended/expired account sessions, Owner protection/bootstrap-once behavior, Owner transfer request/reject/cancel/expiry/acceptance and single-Owner preservation, audit access, and legacy hard-delete protection. Separate Pi SDK tests mock Pi Platform verification to confirm verified UID/username are trusted and invalid access tokens are rejected.
- This is a local D1 integration test using Miniflare's D1 runtime, not a live remote Cloudflare D1 test. Production D1 still requires backup and schema preflight.

### Database baseline

- Added `migrations/0000_wallet_core.sql` for fresh wallet-focused installations. It creates missing wallet, account, token, claimable, balance-history, effect/history, sync-state/log, and enrichment-state tables and indexes.
- PR #51 adds migrations `0007_telegram_delivery.sql` and `0008_notification_delivery_settings.sql`; both are additive, preserve the legacy `telegram_queue` table without schema assumptions, and have SQLite migration-smoke coverage. They have **not** been applied to the live D1.
- It uses `CREATE TABLE/INDEX IF NOT EXISTS` only; it does not alter existing tables or delete records.
- `tests/migration-smoke.py` applies migrations 0000–0010 twice to an in-memory SQLite database, inserts wallet/history/member-access rows, and verifies idempotence and referential integrity.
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
- [ ] **Owner transfer — TESTED, NEEDS ACCEPTANCE:** two-party Pi UID confirmation, 24-hour expiry, one pending request, atomic previous-Owner-to-Admin/new-Owner role change, audit trail. Both GitHub workflows and Miniflare/SQLite tests passed; live Cloudflare D1/Pi Browser acceptance remains pending.
- [ ] Ensure all protected endpoints use server-issued sessions and default-deny authorization.
- [x] Verify Member wallet isolation and Staff direct/team assignments with scoped deny/expiry cases against Miniflare D1.
- [ ] Audit sensitive successes and denials; keep audit records append-only through application APIs.
- [ ] Remove legacy ADMIN_KEY UI access only after Pi-authenticated Admin flows and regression tests pass.

### 3. Staff and Admin Center

- [x] Complete staff directory, staff activation, assignments with expiry/revocation, team membership, and team-scoped wallet access.
- [x] Complete Owner permission grant/revoke UI with supported scope, expiry, effect (allow/deny), and reason.
- [x] Complete member administration and explicit Member wallet assignment workflows.
- [ ] Complete audit log search/filtering (access checks and audit records for key permission/wallet/assignment operations are implemented).
- [ ] **Plans & system settings — TESTED, NEEDS ACCEPTANCE:** Pi-authenticated API, permission checks, non-secret settings persistence, plan catalog, member read-only catalog, and audit are implemented in PR #47; runtime application of maintenance/sync/history/Telegram settings remains pending; both CI workflows and migration smoke passed. Live D1/Pi Browser acceptance pending. Subscription checkout/payment, entitlement activation, Telegram secrets and Node settings remain gated/deferred.
- [ ] **Admin runtime defaults — IMPLEMENTED, CI PASSED / REVIEW PENDING:** Wallet creation uses `default_history_limit` when no per-wallet override is supplied; explicit override wins. Admin Configuration writes the canonical `notification_batch_minutes_default` key (1–60 minutes) consumed by Notification Center. Legacy `notification_digest_minutes` data is retained and is not rewritten. Other persisted settings remain unimplemented at runtime unless separately verified.

### 4. Notifications and reports

- [x] Connect Wallet PI/Token activity to deduplicated in-app notifications and the Telegram outbox for members with matching Wallet access/preferences (PR #51).
- [x] Verify per-user notification ownership, read/read-all, channel preferences, event preferences, and selected Wallet resource scope against Miniflare D1.
- [x] Add Telegram one-time Chat ID linking, webhook secret validation, server-only Bot secrets, versioned templates, allowlist/escaping, preview, test-send to the acting administrator's own linked Chat ID, and version rollback.
- [x] Add instant delivery, fixed-window batch delivery (default 5 minutes), timezone-aware daily digest snapshots, grouped messages, delivery reports, retry/backoff, dead-letter and stale-queue suppression. PR #51 CI: 82/82 tests in both workflows; migrations 0007–0008 pass SQLite smoke. The existing legacy `telegram_queue` schema/data are not altered.
- [x] Implement Web Push subscription/delivery and service-worker hosting in PR #53: VAPID ES256, RFC 8291 encryption, HTTPS provider allowlist, per-UID device subscriptions, bounded outbox/retry, service worker and member/Owner controls. Both CI workflows pass 95/95 tests, 0 failures. Regression tests cover Push-only daily digest creation with Telegram disabled/no Bot Token, repair of a missing Push outbox for an existing daily snapshot, and dead-lettering all queued rows when a Push subscription expires (404/410). Migration 0010 and VAPID/Cron are not deployed, and Pi Browser/HTTPS acceptance remains pending.
- [ ] Wire remaining security-alert and system-announcement event producers.
- [ ] Complete live Cloudflare webhook/Cron/D1 and Pi Browser event-to-delivery acceptance; PR #51 remains draft/open and has not been deployed or applied to D1.
- [x] Add permission-checked Wallet history CSV export in PR #53: requires `reports.view` + `reports.export` and Wallet visibility; Member is limited to linked Wallets, Staff to assigned/team scope, Admin to granted scope and Owner is global. Includes IANA timezone/DST boundaries, 366-day/10,000-row/500-Wallet caps, spreadsheet formula-injection protection and audit trail. Both CI workflows pass 95/95 tests. Report tests also verify wallet-scoped Admin deny precedence over global report grants. XLSX is implemented; PDF export and broader Node operational reports remain open.

### 5. Support and service foundation

- [ ] Complete and verify the Support Ticket Center required by v1.5: additive ticket/message/event schema, member-owned access, scoped Staff queue, Admin escalation, audit, idempotency and failure recovery. Current PR #55 implementation is present but remains pending exact-head CI and independent re-review.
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


## Support Ticket Center implementation checkpoint — 2026-12-21

- PR #55: `feature/support-ticket-center`, exact source head `7450d073c6fa57728fdaa6408c0404a5ad4d23bf`, Draft/Open, based on `feature/notification-center-push-delivery`. It is not merged or deployed.
- Additive migrations: `0011_support_tickets.sql` creates ticket/message/event tables, append-only message/event triggers and the nullable reply idempotency key; `0012_support_ticket_message_idempotency.sql` adds its unique index. Legacy `telegram_queue` is untouched.
- Ticket creation, replies/internal notes, and ticket updates commit their business rows, events and audit records in D1 batches. Creation enforces the five-active-ticket cap in its conditional INSERT; replies use per-ticket/per-author idempotency keys; updates use optimistic version checks.
- Ticket listing applies Member/Staff/Admin/Owner authorization in SQL before pagination, returns an exact count and stable ID cursor, and avoids the former global 500-row truncation. Dashboard load-more and retry-stable idempotency keys are included.
- Regression tests cover audit-failure rollback, create/reply idempotency retries, the five-active-ticket cap boundary (enforced by one conditional INSERT), Staff scope/deny precedence, internal-note confidentiality, and pagination beyond 500 records. Miniflare cap tests use deterministic sequential requests; the production cap remains enforced atomically by the database statement. The 520-row pagination fixture uses literal multi-row inserts to avoid D1 bind/recursive-CTE limits. Workflow test execution uses per-test timeouts, `--test-force-exit`, and per-PR concurrency cancellation to avoid stale/hung test-runner processes. D1 preflight Query 10 checks the idempotency column/index and all 15 required Support Ticket objects. SQLite migration smoke is defined through migrations 0000–0012.
- Exact-head Beta Wallet run `50736948310` and RBAC Team run `50736948223` both completed **SUCCESS** on `7450d073c6fa57728fdaa6408c0404a5ad4d23bf`. Both include the full Node test suite, Miniflare D1 integration tests, SQLite migration smoke, and Beta/RBAC scope checks.
- Integration dependency: PR #64 is the current mainline replacement for the earlier Notification Center stack. Reconcile the Support Ticket branch against the accepted #64/mainline state before integration; do not assume its older notification base is current. PR #62 must then be reconciled with the latest #55 Support Ticket fixes before it can be considered ready.
- Status: **IMPLEMENTED — EXACT-HEAD CI PASS; INDEPENDENT REVIEW AND MAINLINE REBASE PENDING**. No live D1 migration, Cloudflare deployment, merge or target-environment acceptance has occurred.
