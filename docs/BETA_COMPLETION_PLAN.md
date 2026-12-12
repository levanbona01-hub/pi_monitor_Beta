# Pi Monitor Beta — Completion Plan

## Goal

Prepare the first complete, testable Beta release for Owner, Admin, Staff, and Member. This plan is an engineering checklist, not a claim that the features are already implemented.

## Confirmed repository baseline

- Existing Worker: `PiMonitor_API_v2_5_0_dev.js`.
- Existing UI: `Nexus_Monitor_Centers_v1.html`.
- Existing foundation: wallet tracking/history, Pi authentication, scoped wallet access, staff assignments/teams, permission grants, audit log, and in-app notifications.
- Existing additive migrations: `0001_pi_auth.sql`, `0002_rbac_audit.sql`, and `0003_notification_center.sql`.
- Existing automated tests focus on staff-team RBAC. They use a mocked D1 database.
- The UI currently routes several unfinished areas to a generic "COMING SOON" view.
- The Worker has a `servers` registry with `wallet/node/ledger/hybrid` types, but a server registry is not a complete Pi Node heartbeat/health-monitoring workflow.
- The current UI is configured for Pi SDK Testnet (`PI_SANDBOX=true`); this must be verified against the intended first Beta environment before release.

## Workstreams

### 1. Stabilize existing foundation
- [ ] Audit every existing Worker route for authentication, authorization, validation, and error handling.
- [ ] Verify every UI page calls a real API and renders loading, empty, success, and failure states.
- [ ] Verify Pi login, Owner bootstrap, session expiry/revocation, account activation, and role transitions.
- [ ] Expand tests beyond mocked team administration: wallet isolation, grants/denies, notification ownership, and member/staff boundaries.
- [ ] Keep existing wallet, history, sync-state, and Telegram-related records intact.

### 2. Pi Node Monitor
- [ ] Define the Node data model and additive D1 migration.
- [ ] Implement secure Node registration and credential rotation/revocation (store only credential hashes).
- [ ] Implement authenticated heartbeat ingestion and last-seen tracking.
- [ ] Implement health/status evaluation with explicit stale/offline thresholds.
- [ ] Implement scoped Node list/detail/history APIs and enforce `nodes.view` / `nodes.manage`.
- [ ] Add Admin/Staff/Member UI views according to grants.
- [ ] Provide a lightweight Node Agent contract and deployment instructions; never expose agent secrets in the browser.
- [ ] Test replay, invalid credentials, stale heartbeat, revoked Node, and cross-scope access.

### 3. Support tickets
- [ ] Add additive ticket, message, and assignment tables.
- [ ] Implement Member ticket creation and own-ticket access.
- [ ] Implement Staff assigned-ticket queue and status transitions.
- [ ] Implement Admin/Owner assignment, priority, and escalation controls.
- [ ] Enforce `tickets.view` / `tickets.manage` and record sensitive actions in audit.
- [ ] Add UI for all applicable centers and tests for cross-member isolation.

### 4. Plans and billing foundation
- [ ] Finish plan management UI and enforce plan limits server-side.
- [ ] Define subscription lifecycle (trial/active/past-due/cancelled/expired).
- [ ] Define payment-provider integration only after provider and settlement model are confirmed in project configuration.
- [ ] Implement payment records, idempotent webhook processing, reconciliation, and audit.
- [ ] Do not invent a payment provider or mark payments as settled based on browser input.

### 5. Notifications and reporting
- [ ] Connect domain events to in-app notifications.
- [ ] Verify Telegram preferences and delivery behavior without breaking existing Telegram workflows.
- [ ] Add useful operational reports and CSV export with permission checks.
- [ ] Verify deduplication and retry behavior.

### 6. Beta readiness and release gate
- [ ] Add automated Worker syntax and regression tests for all workstreams.
- [ ] Add D1 migration validation against a disposable test database.
- [ ] Add end-to-end test scenarios for each role.
- [ ] Verify rate limits, input bounds, CORS, secrets handling, and error redaction.
- [ ] Document required Cloudflare bindings, secrets, Cron schedules, Pi Developer settings, and rollback steps.
- [ ] Deploy only after explicit release approval; do not reset or recreate the existing D1 database.
- [ ] Run the first Beta acceptance session and record findings before calling the product complete.

## Release safety rules

1. All schema changes must be additive and accompanied by a migration.
2. No migration is run against the existing D1 database until its current schema has been inspected and a backup/rollback plan is documented.
3. Never delete or recreate existing wallet/history tables or records.
4. No production Worker deployment, DNS change, secret rotation, or live payment action without explicit approval.
5. A mocked test is not described as a live D1 or end-to-end test.
6. A feature is complete only when its API, UI, authorization, migration, automated tests, and operational notes are all present.

## Current status

This checklist is newly established on the `feature/beta-completion-foundation` branch. Items remain unchecked until implementation and verification evidence exists.
