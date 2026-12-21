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
- PR #51 (draft, branch `feature/notification-center-telegram`): Telegram one-time Chat ID linking with webhook-secret verification; separate additive outbox (legacy `telegram_queue` untouched); event idempotency; server-only Bot secrets; member channel/event/Wallet-resource preferences; instant, fixed-window batch and timezone-aware daily digest schedules; immutable daily report snapshots; versioned templates with allowlist/escaping, preview, test-send to the signed-in admin's own linked Chat ID, and rollback; bounded grouped sender, retry/backoff, dead-letter and 48-hour stale-queue suppression; delivery reporting and read-only D1 Query 8. Status: `TESTED — NEEDS ACCEPTANCE` on PR #51 (both CI workflows 82/82, 0 failed; migration smoke passes). Not merged, deployed, or applied to live D1.
- PR #52 (stacked on PR #51): added deduplicated `security.alert` producers for member role/status changes and Owner-transfer request/completion, plus versioned-safe Telegram template seeds in additive migration 0009. Miniflare test verifies private UID ownership, deduplication, critical severity and opt-in Telegram outbox enqueue. CI/merge status must be checked on the latest PR head. Owner-triggered system announcements are now implemented through a permission-checked API and Dashboard composer; fan-out is limited to active accounts, stored per UID, audited, and Telegram delivery respects channel/event preferences. PR #53 adds Web Push subscriptions and RFC 8291 encrypted delivery, VAPID, device-level registration, bounded outbox/retry, 48-hour suppression, service worker and push-only daily digests. Status is `TESTED — NEEDS ACCEPTANCE`: both latest CI workflows pass 95/95 tests with 0 failures, including VAPID signature verification, RFC 8291 client-side decryption, retries, 404/410 cleanup of all queued rows for an expired subscription, push-only daily digest through the Telegram-disabled/no-token scheduled path, recovery of missing channel outbox rows for an existing daily snapshot, and migration smoke 0000–0010. Migration 0010 is not applied to live D1; VAPID/Cron and Pi Browser/HTTPS device acceptance remain pending. Broader security event coverage and real Cloudflare webhook/Cron acceptance remain pending.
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
- Audit log access, search/filtering and traceability.

#### Admin runtime defaults — rebuilt on Support Ticket base
- Wallet creation reads `default_history_limit` when no per-wallet override is supplied; explicit override takes precedence. The configured value is constrained to 1–100,000, and partial-history mode retains the 1,000-effect cap.
- Admin Configuration writes `notification_batch_minutes_default`, the canonical key consumed by Notification Center (1–60 minutes). Existing `notification_digest_minutes` values are retained without migration or reinterpretation.
- This branch is rebuilt from the current Support Ticket Center base; exact-head Beta Wallet/RBAC CI passed (106/106 tests in each workflow, migration smoke passed); independent code/security review is pending because the Codex review quota was exhausted. `maintenance_mode`, `default_sync_interval`, and `support_url` remain persistence-only.

Do not mark a configuration area complete if only its data model, placeholder card, or generic “COMING SOON” screen exists.

### D. Identity, security, data integrity and operations — IN SCOPE

- Pi Platform identity verification; trust only verified identity returned by Pi.
- Secure server-issued sessions, expiry, revocation and logout.
- Owner transfer with current-Owner initiation, recipient Pi re-authenticated acceptance, 24-hour expiry, one-pending-request constraint, atomic role transfer, previous Owner demoted to Admin, and audit evidence.
- Default-deny authorization on every protected route.
- Owner transfer implementation is `TESTED — NEEDS ACCEPTANCE` on PR #46: Beta Wallet and RBAC CI passed, including Miniflare D1 lifecycle scenarios and migration 0005 SQLite smoke. The live D1 table `pi_owner_transfer_requests` was created and verified on 2026-12-12. The pending-request unique index is scoped to `current_owner_uid`, and API v2.5.0 now checks pending requests for the current Owner only. Live Worker deployment and Pi Browser acceptance are still pending.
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
- Main baseline and open PRs must be distinguished: PR #51 currently passes 82/82 JavaScript tests in both CI workflows and SQLite migration smoke for migrations 0000–0008; these results apply to the PR branch, not yet to `main` or live Cloudflare D1.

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


### Wallet CSV export — PR #53
- Added authenticated `GET /api/center/reports/export-options`, `GET /api/center/reports/wallet-history.csv` and `GET /api/center/reports/wallet-history.xlsx`, plus a Dashboard Reports page with CSV/XLSX selection.
- Export requires `reports.view`, `reports.export` and Wallet visibility. Owner is global; Admin requires explicit global report grants and Wallet visibility grants; Staff is limited to assigned/team scopes; Member requires report grants and is restricted to linked Wallets. Requested Wallet IDs outside the permitted scope return 403.
- Date boundaries are computed from IANA local midnight (including DST), max 366 days, 10,000 rows and 500 Wallets per export. CSV uses UTF-8 BOM/CRLF, quoted fields, formula-injection neutralization and audit records with only scope/date/count metadata.
- CI on PR #53 tested code head `1ba90108708fab607a3d5e8d985f054258c6cdb1`: Beta Wallet run `49058599041` and RBAC Team run `49058599051`, both 95/95 tests, 0 failed; migration smoke 0000–0010 passed. Tests cover Member/Staff/Admin/Owner scope, denied cross-wallet access, matching wallet-scoped Admin deny precedence, timezone boundaries, formula injection, audit, Push-only daily digest, recovery of a missing daily-digest outbox row and multi-row 404/410 dead-letter cleanup.
- Status: `TESTED — NEEDS ACCEPTANCE`; PR #53 is Draft/OPEN, not merged or deployed. PDF export and Node-specific reports remain outstanding; CSV/XLSX are implemented, but the full PDF/XLSX/CSV requirement is not yet complete.


## 9. Support Ticket Center — current implementation checkpoint (2026-12-13)

**Scope:** v1.5 Member Center support requests and Staff Center ticket handling (sections 5.1 and 5.3), with backend RBAC, audit and data-integrity requirements. PR #55 is OPEN/DRAFT and based on PR #53's feature branch; implementation revision: `d4450ce3f530d064bfc2bc261203eb7f716d23c5`. This work is not in `main` and is not target-environment accepted.

- `migrations/0011_support_tickets.sql`: additive ticket, message and event tables, indexes and append-only triggers.
- `migrations/0011_support_tickets.sql`: new message table includes a nullable idempotency key; `migrations/0012_support_ticket_message_idempotency.sql` adds its unique index. Existing messages remain valid with NULL keys.
- Ticket create, reply/internal-note, status/assignment update, event and audit writes now use atomic D1 batches. Create applies the five-active-ticket cap inside its conditional INSERT; replies are idempotent per ticket/author and updates use optimistic ticket-version checks.
- GET list filters authorization scope in SQL before LIMIT: Owner/Admin authorized global view, Member requester-only, Staff allow grants across global/ticket/member-assignment/team scopes with active expiry/team checks and deny precedence. Exact total count and stable ID cursor pagination replace the former global 500-row prefetch. Dashboard exposes load-more and sends retry-stable idempotency keys; CORS allows that request header.
- Tests in `tests/support-tickets-api.test.mjs` cover role/scope behavior, internal-note confidentiality, append-only records, failure-injected audit rollback for create/reply/update, idempotent reply retry, concurrent five-ticket cap, concurrent duplicate create, older-than-500 Staff ticket visibility, deny precedence and cursor pagination. `tests/migration-smoke.py` now applies 0000–0012; D1 preflight Query 10 checks the new idempotency column/index.
- Status: **IMPLEMENTED — NEEDS TEST**. Exact-head Beta Wallet run `49075722021` and RBAC run `49075722016` are QUEUED. Re-review and test verification remain pending; no test pass is claimed. No live D1, Worker deployment, Cloudflare or Pi Browser acceptance has been performed.

