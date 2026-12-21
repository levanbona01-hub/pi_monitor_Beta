# v1.5 Requirements Traceability & Beta Scope Baseline

**Status:** Governing engineering checklist  
**Baseline:** Pi Monitor — Đặc tả tổng thể v1.5 (2026-12-11)  
**Repository:** `levanbona01-hub/pi_monitor_Beta`  
**Last reviewed:** 2026-12-13

This document is the persistent implementation and acceptance checklist for work in this repository. The complete organized master specification is [PI_MONITOR_SPEC_V1_5.md](PI_MONITOR_SPEC_V1_5.md). Use both documents together; the original source file is preserved separately in the user's Library and this organized copy retains the numbered requirements for reference.

## 1. Binding scope decision

The user has explicitly confirmed:

- All requirements concerning Pi Node monitoring and the Node architecture in **v1.5 sections 37 and 38 are deferred to a later development phase**.
- Node-related sections are not Beta acceptance blockers and must not be treated as missing work in the current Wallet-focused Beta.
- Do not implement Node registration, Node Agent, Node heartbeat/health monitoring, Node dashboards, Node failover, Node-source selection, or Node-specific infrastructure in this Beta.
- Do not let the deferral weaken or remove wallet security, wallet synchronization safety, authorization, data integrity, or the shared application foundations required by the in-scope wallet product.
- Revisit sections 37 and 38 only after the user authorizes the later Node phase.

This is a scope deferral, not a claim that sections 37 and 38 have been implemented.

## 2. How to use this checklist

For every feature, bug fix, pull request, release, and acceptance review:

1. Check the requirement against the original v1.5 specification and this traceability baseline.
2. Identify the exact requirement and affected component/API/UI/database migration.
3. Mark implementation status only with evidence: code location, migration (if applicable), automated test, and manual acceptance evidence.
4. Keep **Implemented**, **Tested**, and **Accepted in target environment** as separate states.
5. Never mark a feature complete solely because a related UI element exists or a unit test passes.
6. If a requirement is unclear or conflicts with this baseline, record the discrepancy and ask the user before changing scope.
7. Update this file and the completion plan in the same change whenever scope, status, or acceptance evidence changes.

### Status vocabulary

- `IN SCOPE — NOT STARTED`: required in the current phase, work not begun.
- `IN PROGRESS`: implementation underway.
- `IMPLEMENTED — NEEDS TEST`: code exists, evidence incomplete.
- `TESTED — NEEDS ACCEPTANCE`: automated/manual tests passed, target-environment acceptance remains.
- `ACCEPTED`: user acceptance evidence recorded.
- `DEFERRED — NODE PHASE`: explicitly excluded under sections 37/38.
- `BLOCKED`: cannot proceed; record the reason and required decision.

## 3. Beta scope map

### A. Wallet Monitor — IN SCOPE, highest priority

Track and verify the complete wallet lifecycle, not just the wallet list:

- Wallet registration, edit, enable/disable, duplicate prevention, search, sorting, pagination, detail view.
- PI available/locked/total balances, Token balances, claimables, account information.
- Wallet transaction/effect history, receive/send and asset filters, paging, transaction detail, related addresses.
- Full-history and bounded/partial-history modes, limits, cursor continuation, progress, retry/error state.
- Manual and scheduled synchronization as required by v1.5; visible run status, logs, timestamps, and recoverability.
- Duplicate/concurrent sync prevention, stale-lock recovery, safe retries, idempotent persistence.
- Wallet ownership/assignment and access isolation for Owner, Admin, Staff, and Member.
- Preserve wallet identity and all historical records; no destructive wallet deletion or database reset.
- Wallet data export/reporting and operational visibility wherever required by the original v1.5 specification.

### B. Notification Center — IN SCOPE

Verify the full event-to-delivery workflow:

- Wallet PI and Token activity events and other in-scope operational/security events.
- In-app notification ownership, unread/read state, read-all, user preferences.
- Telegram integration, bot configuration, templates, formatting, routing, delivery result, retries, and error handling as specified.
- Deduplication/idempotency so repeated syncs or retries do not send duplicate notifications.
- Notification history and delivery status/reporting.
- Keep future channels (for example Push) behind explicit scope/configuration; do not claim them complete unless implemented and tested.

### C. Admin Configuration — IN SCOPE

Verify configuration and administration capabilities required by v1.5, including:

- Member lifecycle, role assignment, activation/suspension, and access review.
- Owner/Admin/Staff/Member authorization, wallet/member/team scope, grants/denies, expiry and precedence.
- Staff directory, teams, assignments, activation/revocation and audit trail.
- Plans/packages (FREE/BASIC/PREMIUM/VIP where specified), entitlements and server-side limits.
- Wallet/history limits and enforcement on APIs, not UI alone.
- Sync schedules and operational settings.
- Telegram/notification configuration and templates.
- System parameters, feature flags, configuration validation and change history.
- Plans/settings PR #47: `TESTED — NEEDS ACCEPTANCE`; Beta Wallet/RBAC CI and migration 0000–0006 smoke passed (80/80 JavaScript tests). Plan catalog and non-secret settings are API/UI-backed; payment, subscription activation and live acceptance remain incomplete.
- Audit log access, search/filtering and traceability — `IMPLEMENTED; CODE TESTS PASSED AT PRIOR CODE-IDENTICAL HEAD; CURRENT HEAD CI UNVERIFIED` on PR #65 (`fix/audit-log-search-filter-mainline-2026-12-13`): server-side `audit.view` default-deny, free-text and exact filters, UTC date validation, bounded descending-ID cursor pagination, before/after/request-ID detail display, permission-denial records for guarded Admin routes, and legacy ADMIN_KEY mutation audit coverage for active migrated Wallet/Plans/Settings routes. Automated tests and both workflows passed at code commit `93bccc2ee6b7d580ddf3038675966a5f3c63052f`; current HEAD `490bc58bdafb8f04a66bf48d935ed87165ecf304` changes only documentation. Current-HEAD runs `49100389138` and `49100389162` report `failure`, while the Jobs API shows both jobs `queued` with no steps/runner; log download returns `BlobNotFound` and retry is rejected with HTTP 403. Therefore current-HEAD CI is unverified, not a confirmed code-test failure or a verified green result; rerun when Actions execution is available. Legacy ADMIN_KEY audit view remains compatibility-only. Live D1/browser and Owner acceptance are not claimed.

Do not mark a configuration area complete if only its data model, placeholder card, or generic “COMING SOON” screen exists.

### D. Identity, security, data integrity and operations — IN SCOPE

- Pi Platform identity verification; trust only verified identity returned by Pi.
- Secure server-issued sessions, expiry, revocation and logout.
- Owner transfer with current-Owner initiation, recipient Pi re-authenticated acceptance, 24-hour expiry, one-pending-request constraint, atomic role transfer, previous Owner demoted to Admin, and audit evidence.
- Default-deny authorization on every protected route.
- Owner transfer core implementation is `TESTED — NEEDS ACCEPTANCE` on PR #46: Beta Wallet and RBAC CI passed, including Miniflare D1 lifecycle scenarios and migration 0005 SQLite smoke. The live D1 table `pi_owner_transfer_requests` was created and verified on 2026-12-12. The pending-request unique index is scoped to `current_owner_uid`, and API v2.5.0 checks pending requests for the current Owner only. PR #50 adds fresh Pi Platform token verification at the recipient's acceptance action (Dashboard Pi SDK re-authentication plus server-side UID match); both GitHub workflows passed with 80/80 tests each on 2026-12-13. PR #50 remains open/not merged; live Worker deployment and Pi Browser acceptance are still pending.
- Input validation, safe errors, rate limiting/CORS review and secret handling.
- Append-only/auditable records for sensitive administrative changes.
- Additive D1 migrations, backup/preflight, indexes, foreign-key integrity and rollback/forward-fix plan.
- No loss of existing wallet, history, effects, balances, sync, notification or audit data.
- Automated tests plus real target-environment smoke/acceptance evidence.

## 4. Explicitly deferred: v1.5 sections 37 and 38

**Status: DEFERRED — NODE PHASE. Do not implement in Wallet Beta.**

The following are outside the current Beta scope because they concern Pi Node monitoring and Node infrastructure (see the full preserved requirements in the master specification):

- Multi-server processing/ownership architecture for Node workloads, Node server registry and Node agents.
- Node leases/heartbeats/fencing/checkpoint handoff where used for Node processing.
- Pi Mainnet Node registration, credentials, heartbeat, health/ledger freshness, status history and dashboards.
- Primary/standby Node source selection, priority, health checks, automatic failover/failback and Node reconciliation.
- Node-specific APIs, permissions, database tables/migrations, UI, deployment and tests.

Important distinction: wallet-level D1 sync locking and stale-lock recovery are in-scope wallet correctness mechanisms. They do not mean the multi-server Node architecture in section 37 has been delivered.

No Node-related item should be added to the current Beta completion percentage or release blockers. Preserve the deferred requirements for a separate later-phase plan.

## 5. Current known baseline (2026-12-12)

The repository currently contains a wallet-focused Beta candidate with:

- Wallet list/detail, PI and Token/claimable views, transaction history and filters.
- Manual sync, stored sync status/logs, bounded history enrichment, per-wallet atomic sync lock and stale-lock recovery.
- Pi Platform authentication, Owner/Admin/Staff/Member RBAC, member-wallet assignments, Staff teams/assignments, grants/denies and audit records.
- In-app notification center with per-user ownership, read/read-all and preferences.
- Additive D1 migrations and read-only D1 preflight documentation.
- 78 passing JavaScript tests reported by the latest CI baseline, including isolated Miniflare D1 integration scenarios and SQLite migration smoke checks.

This baseline is **not** proof that every v1.5 requirement is complete. Known outstanding wallet-phase work includes the exhaustive route-by-route authorization matrix, complete end-to-end role scenarios, full browser testing, notification event/delivery/deduplication verification, Admin Configuration completeness, and target Cloudflare D1/Pi Browser acceptance. Check the current completion plan and CI before relying on these statements.

No production Worker deployment or live D1 migration is implied by this document.

## 6. Mandatory review cadence

Review this document:

- Before starting every new feature or bug-fix branch.
- When preparing every pull request: include a “v1.5 traceability” section identifying requirement IDs/areas, files changed, tests, and remaining gaps.
- Before merging a pull request that changes scope, permissions, migrations, wallet sync, notifications, or admin configuration.
- At the end of each development milestone.
- Before any Beta release/installation and again after target-environment acceptance.

At each review, update the date and record:
- Requirement/area.
- Status.
- Code/API/UI/migration evidence.
- Automated test evidence.
- Manual/target-environment evidence.
- Remaining gap, blocker, or explicit deferral.

## 7. Pull request checklist

Every PR that changes product behavior must answer:

- [ ] Which v1.5 in-scope requirement(s) does this implement or fix?
- [ ] Does it preserve the user's explicit deferral of sections 37 and 38?
- [ ] Are API, UI, authorization, validation and data migration all addressed where relevant?
- [ ] Are tests added/updated and CI results checked?
- [ ] Is existing wallet/history data preserved?
- [ ] Are documentation and this traceability record updated if status/scope changed?
- [ ] Are unimplemented items clearly marked rather than presented as complete?

## 8. Change control

Only the user can approve a scope change that brings section 8, sections 37/38, or other deferred Node work into a development phase. Until then, treat this file as the standing scope instruction for all contributors and automated coding work in this repository.

When this checklist and a later user-approved written scope decision differ, record the newer decision here with date and rationale; do not silently discard history.
