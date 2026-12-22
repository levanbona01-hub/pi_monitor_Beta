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
- [x] **ADMIN_KEY Admin Center — IMPLEMENTED / TESTED on PR #88 candidate:** valid Worker Secret resolves to a shared Admin actor (`uid=null`) with Admin-scoped Center access; Owner-only permission grants/Owner transfer remain Pi Owner-only; personal Telegram/Web Push linking and personal notification preferences are not available to the shared key. Exact-head CI must remain green after final changes; merge and Cloudflare Beta acceptance are separate gates.

### 3. Staff and Admin Center

- [x] Complete staff directory, staff activation, assignments with expiry/revocation, team membership, and team-scoped wallet access.
- [x] Complete Owner permission grant/revoke UI with supported scope, expiry, effect (allow/deny), and reason.
- [x] Complete member administration and explicit Member wallet assignment workflows.
- [x] Complete audit log search/filtering and permission-checked access. Key permission/wallet/assignment operations write audit records; append-only guards and atomic audit tests are included. Live Pi Browser acceptance remains pending.
- [x] **Admin runtime settings — IMPLEMENTED, CI PASSED:** `default_history_limit` is consumed by Wallet creation; `notification_batch_minutes_default` is consumed by Notification Center; `app_name` is applied to login/authenticated headers and browser title; `support_url` is shown in Support Center. Legacy `default_sync_interval` and `notification_digest_minutes` writes are rejected; existing stored values are preserved. Cloudflare target acceptance remains pending.
- [x] **Plans & system settings — IMPLEMENTED, CI PASSED:** Pi-authenticated plan catalog and Admin CRUD, member read-only catalog, settings persistence, RBAC and audit are on main. Wallet/history limits and canonical notification batch setting have runtime consumers; Member Wallet and history limits are enforced server-side with D1 triggers; global Wallet Sync interval and maintenance mode have dedicated runtime consumers. Checkout/payment and automatic subscription entitlement activation remain unimplemented and are deferred pending an explicit payment/settlement design. Live D1/Pi Browser acceptance remains pending.

### 4. Notifications and reports

- [x] Connect wallet/sync/security domain events to deduplicated in-app notifications; event ownership and deduplication are covered by Notification Center tests.
- [x] Verify per-user notification ownership, read/read-all, and preferences against Miniflare D1.
- [x] Preserve existing Telegram queue and delivery behavior. New Telegram outbox is separate; legacy telegram_queue remains untouched and migration/notification tests cover the boundary.
- [x] Add wallet/operational reports with permission-checked CSV/XLSX export and per-Wallet authorization checks.
- [x] Verify notification retry, deduplication, and error handling with delivery/outbox tests; live Telegram/Web Push delivery acceptance remains pending.

### 5. Support and service foundation

- [x] Complete Support Ticket Center: additive ticket/message/event/SLA schema, member-owned access, scoped Staff queue, Admin escalation, audit, idempotency, failure recovery, SLA policy CRUD, deadline calculation, waiting_member pause/resume, overdue evaluation, Center UI and exact-head CI. Live Cloudflare acceptance remains pending.
- [x] Enforce plan limits server-side: Member Wallet assignments/account Sync cannot exceed wallet_limit; plan downgrade and plan wallet_limit reduction are blocked until excess Wallet links are removed; D1 triggers backstop concurrent writes; Member history API is capped by history_limit without deleting stored history. D1 preflight QUERY 15 reports pre-existing over-limit Members. Existing excess links are preserved and require Admin cleanup; automatic selection/locking policy is not invented.
- [ ] Define subscription lifecycle and payment records only where specified.
- [ ] Do not invent a payment provider or treat browser-submitted payment claims as settled. Payment-provider integration remains gated on an explicit provider/settlement definition in project configuration.
- [ ] Keep Node-related plan limits/registry metadata dormant; no Node runtime features in this Beta.

### 6. Security, test and release readiness

- [x] Complete source-level route-by-route API security review and CI hardening: auth/session/maintenance gates, role/scope checks, input validation, Pi login rate limit, CORS behavior and safe error responses. Cloudflare WAF/edge settings and independent penetration review remain pending.
- [x] Add tests for wallet CRUD, history paging/enrichment, duplicate sync locking, core role/scope isolation, grants/denies, and additive migration behavior.
- [x] Add D1 coverage for notification ownership/read/preferences, account-status transitions, expired sessions, Owner protection/bootstrap-once, team-scope grants/denies/expiry, and wallet history preservation.
- [x] Add Pi Platform verification tests for trusted identity fields and invalid-token rejection.
- [ ] Expand the remaining route-by-route matrix for all role/scope/expiry/deny combinations and add full browser end-to-end role scenarios.
- [x] Add isolated Miniflare D1 integration tests for migrations and Worker wallet/RBAC routes. A live remote Cloudflare D1 preflight is still required before release.
- [ ] Add end-to-end role scenarios for Owner, Admin, Staff, and Member.
- [ ] Verify no credentials, Pi access tokens, passphrases, private keys, or secrets are stored or exposed.
- [x] Document Cloudflare bindings, secrets, Cron responsibilities/recommended cadence, Pi Developer settings, migration 0000–0017, D1 preflight and Beta smoke test in `docs/BETA_INSTALLATION.md`; dashboard Cron verification, a verified rollback procedure and real D1 dry-run remain open.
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


## Current integration status snapshot — 2026-12-21 UTC

This section is a dated repository snapshot. Recheck exact PR heads and workflow runs before any merge or release decision.

- `main` is at `72571e79e5c812d1ff4b5da079fe6dd366289cec`. The documentation-only PR #57 is merged.
- Current-main baseline validation: temporary PR #68 was based directly on this commit with one harmless marker file. Beta Wallet and RBAC Team workflows both passed on exact validation head `01c9384dcaa27664188797e1e9740d3e7780b76f`; PR #68 was closed unmerged. This validates CI on the current main code tree, not live D1 or browser acceptance.
- PR #66 is the combined Notification Center, Telegram, Web Push, wallet CSV/XLSX export and Admin Audit Log integration candidate. Its current pre-rebase head is `d6cfdf3844a7a84ead4812c7539cb7d3dfc72103`; both exact-head CI workflows passed. It remains Draft/Open; Code Review and independent Security Review must complete on the final rebased head before merge.
- PR #64 and #65 contain the component feature/audit work represented in PR #66. Keep them unmerged separately to avoid duplicate changes; PR #66 is the single integration candidate.
- PR #55 Support Ticket Center remains Draft/Open on `feature/support-ticket-center`, based on the older Notification Center feature branch. Latest head `89a2fd7e6f4b2b41b8bc61130e28526d9c29ab5e` has Beta Wallet and RBAC Team CI passing. Code Review and independent Security Review are requested; do not merge until they finish and its base dependency is reconciled with current main.
- PR #62 Admin runtime defaults remains Draft/Open and stacked on the older Notification Center branch. Reconcile it only after #55 is accepted, preserving its Admin default-consumer changes and rerunning exact-head CI.
- PR #63 Owner-approved repository maintenance is open at `8196bfbf7da0c2b1b5a360818c917f40620483f9`. The workflow is preflight-only, but repository-side branch protection/ruleset requirements could not be verified through the GitHub integration; this remains an Owner-side prerequisite.
- No Cloudflare Worker deployment, live D1 migration/query, secrets change, webhook/Cron setup, Pi Network change, or production acceptance occurred. Pi Node and v1.5 sections 37–38 remain deferred.


## Trạng thái repository đã xác minh — 2026-12-22 (sau PR #75)

Snapshot này thay thế các mô tả trạng thái PR/nhánh cũ ở những mục snapshot trước ngày 2026-12-22. Nội dung đặc tả chức năng và phạm vi Wallet Beta không thay đổi.

- `main` HEAD: `cd5d205c355c6a7d3d14a59d37511d559ffabb41` (PR #75 đã merge).
- PR #66, #72, #76, #78 và #75 đã merge vào main. Các workflow Beta Wallet/RBAC exact-head đã PASS cho #66, #72, #76, #78 theo các run đã ghi trong nhật ký GPT #54 và Developer #58.
- Không có Pull Request đang mở tại thời điểm truy vấn ngày 2026-12-22.
- GitHub trả về 66 nhánh. Đây mới là số lượng nhánh, chưa phải kết quả phân loại hoàn chỉnh từng nhánh.
- So sánh một nhóm nhánh tích hợp/feature với main cho thấy nhiều nhánh đã diverged hoặc behind; không được merge lại nguyên trạng. Cần tiếp tục đối chiếu từng nhánh với PR/commit và xác định phần thay đổi độc nhất.
- Hai cặp nhánh có cùng HEAD SHA, do đó nội dung hiện tại giống nhau: `feature/staff-team-rbac-ui-v1` / `feature/staff-team-rbac-v1`; `fix/admin-settings-runtime-consumers-2026-12-13` / `fix/admin-settings-runtime-consumers-v2-2026-12-21`. Đây là ứng viên trùng cần xác nhận trước khi xóa, chưa có nhánh nào bị xóa.
- `main` có thuộc tính GitHub branch `protected=false`. Quyền connector không đọc được Branch Protection/Rulesets chi tiết (API trả 403); vì vậy chưa kết luận được có ruleset tương đương hay không. Cần Owner kiểm tra Settings trực tiếp trước khi coi main đã được bảo vệ.
- Run #12 của workflow Owner-approved repository maintenance trên main đã được Owner phê duyệt; cả hai jobs đều completed/success. Workflow chỉ chạy preflight, không merge PR hoặc xóa nhánh.
- Check-runs truy vấn trên HEAD main hiện có hai check runs thuộc Run #12, cả hai SUCCESS. Chưa có bằng chứng rằng các workflow Beta Wallet/RBAC được chạy lại trực tiếp trên chính HEAD #75; các PASS của PR #66/#72/#76/#78 là kết quả exact-head trước/sát thời điểm merge tương ứng, không thay thế kiểm tra mới trên HEAD hiện tại.
- Codex final consolidated code/security review vẫn PENDING; không ghi nhận Codex PASS.
- Không có bằng chứng mới về Cloudflare Worker deployment, live/Production D1 migration hoặc mutation, Pi Browser acceptance, secret changes hay Pi Network operation. Không thực hiện các thao tác này trong lần rà soát.

### Các việc còn mở — Wallet Beta

1. Chạy Beta Wallet và RBAC Team workflows trên đúng HEAD hiện tại của main và lưu run URL/SHA.
2. Hoàn tất inventory 66 nhánh: phân loại merged/superseded/duplicate/unique-ahead/stale; xác định PR/commit nguồn và phần diff độc nhất. Chỉ xóa nhánh sau khi xác nhận Owner.
3. Đồng bộ các phần checklist và completion plan còn chứa snapshot cũ (#51/#55/#56/#62/#63/#66 đang mở) với thực tế hiện tại; các snapshot cũ được giữ như lịch sử, không dùng làm trạng thái hiện hành.
4. Rà soát route-by-route authentication/authorization, role/scope/deny/expiry; kiểm tra bảo mật và dữ liệu nhạy cảm.
5. Xác nhận runtime consumers cho các Admin settings, Support Ticket SLA và các giới hạn cấu hình.
6. Hoàn tất D1 migration/schema reconciliation và backup/rollback preflight. Không chạy migration trên D1 thật nếu chưa có backup và Owner approval.
7. Hoàn tất browser/Pi Browser và target Cloudflare acceptance; chỉ sau đó mới đánh giá Beta release readiness.
8. Nhận Codex consolidated review trên đúng commit cuối cùng; không coi CI PASS là thay thế independent code/security review.

Pi Node và các mục 37–38 của v1.5 tiếp tục DEFERRED theo quyết định Owner; không tính vào tiến độ hoặc blocker của Wallet Beta.

 
## Trạng thái xác minh bổ sung — 2026-12-22 (CI mainline và rà soát nhánh)

- Đã cập nhật `.github/workflows/beta-wallet-checks.yml` và `.github/workflows/rbac-team-checks.yml` để cả hai workflow chạy khi có push lên `main`; trước đó push lên main không kích hoạt hai workflow này.
- Commit kiểm tra cuối: `4987768cd02a6940c965a936ef146a10bb37402a`.
- Beta Wallet checks: PASS, run `50972316427`; RBAC team checks: PASS, run `50972316391`. Cả hai run cùng xác nhận đúng HEAD trên; các bước cú pháp, automated tests, Miniflare/D1 và migration smoke test đều thành công.
- Rà soát nhánh: 66 nhánh tổng cộng (bao gồm main), 65 nhánh còn lại có 63 SHA duy nhất do có 2 cặp trùng HEAD. So sánh 63 SHA duy nhất với main: 61 nhánh phân kỳ, 2 nhánh chỉ đứng sau main; không có nhánh nào đồng nhất hoàn toàn với main hoặc chỉ đi trước main. Không có PR đang mở.
- Hai cặp cùng HEAD:
  - `feature/staff-team-rbac-ui-v1` và `feature/staff-team-rbac-v1` (cùng SHA `fd62465c83bbde3cef36d5e2198c2ebcbb4476c6`).
  - `fix/admin-settings-runtime-consumers-2026-12-13` và `fix/admin-settings-runtime-consumers-v2-2026-12-21` (cùng SHA `c42403e225cdf7d26a09b240af2f5ba6b311e332`).
- Có 50 nhánh thỏa điều kiện sàng lọc ban đầu để chạy owner-approved delete preflight: HEAD hiện tại trùng HEAD của một PR đã merge và không có PR đang mở dùng nhánh làm head. Đây mới là danh sách ứng viên; chưa chạy preflight hàng loạt và chưa xóa nhánh nào. 15 nhánh còn lại cần phân tích riêng.
- Rà soát tĩnh bước đầu API v2.5.0: các route `/api/center/*` được kiểm tra đều có Pi session guard; các route quản trị dùng kiểm tra quyền Admin/Owner theo nhóm; các legacy Admin routes nằm sau cổng `authorize(request, env)` dùng ADMIN_KEY. Đây chưa phải kết luận hoàn tất audit từng quyền/scope/deny/expiry.
- Chưa chạy Codex consolidated review; chưa triển khai Worker hoặc thực hiện migration trên D1 thật/Production. Pi Node và mục 37–38 tiếp tục nằm ngoài phạm vi Beta.
- Việc tiếp theo: hoàn tất audit route-by-route và runtime consumers; phân loại 15 nhánh chưa đủ điều kiện; chạy owner-approved preflight cho từng nhánh ứng viên trước khi Owner quyết định xóa; chạy Codex review trên commit hoàn thiện cuối.



## Cập nhật nghiệm thu chế độ bảo trì — 2026-12-22

- Quy tắc đã chốt: Owner/Admin tiếp tục đăng nhập và sử dụng Admin Center khi `maintenance_mode` bật; Member/Staff bị chặn đăng nhập mới và mọi API nghiệp vụ Center. RBAC của Admin vẫn được kiểm tra như bình thường.
- Backend áp dụng kiểm tra tập trung cho `/api/center/*`; API đăng nhập Pi từ chối Member/Staff trong thời gian bảo trì. `/api/auth/me` vẫn đọc được danh tính; session không bị thu hồi và tự hoạt động lại khi tắt bảo trì.
- Không dừng Cron, Telegram/Web Push, health check hoặc legacy ADMIN_KEY routes.
- Test mới: `tests/maintenance-mode-access.test.mjs`. Beta Wallet run `50973883048` và RBAC Team run `50973883032` đều PASS trên cùng commit `a4ef323db92a3bc32b2f2833f2ba48f6d02e4669`.
- Các setting `app_name`, `default_sync_interval`, `support_url`, `notification_digest_minutes` vẫn chưa có runtime consumer; không đánh dấu hoàn tất. Không deploy Worker hoặc thay đổi D1 thật.


## Wallet Sync — yêu cầu Owner xác nhận ngày 2026-12-22

Yêu cầu đã chốt, cần triển khai và kiểm thử trên nhánh feature:
- Refresh chỉ đọc dữ liệu Wallet/history hiện có trong D1; tuyệt đối không gọi Pi API, tạo sync job hoặc tiêu thụ cooldown. Không polling/auto-refresh mỗi 15 giây khi thành viên đăng nhập.
- Sync là nút cấp tài khoản, đồng bộ tất cả Wallet thuộc tài khoản; không đặt nút riêng từng ví.
- Owner/Admin có công tắc Global Automatic Wallet Sync và chu kỳ tự động chung cho toàn bộ Wallet enabled.
- Global ON: Free chỉ Refresh; paid có Sync thủ công. Global OFF: mọi gói có Sync thủ công, không có lịch tự động.
- Cooldown N giây được cấu hình riêng cho từng gói trong trang Admin và áp dụng theo tài khoản. Mặc định: FREE 60 giây, BASIC 30 giây, PREMIUM 15 giây; Owner/Admin có thể tùy chỉnh từng gói. Server xác định gói hiện hành, enforce cooldown atomic, rate limit, queue/concurrency và chống job trùng.
- **Trạng thái triển khai:** IMPLEMENTED + AUTOMATED TESTS PASS trên `feature/admin-runtime-settings-sla-2026-12-22`; còn independent security review, Cron Trigger verification và Owner acceptance. Đã thêm migration 0014, account-level queue/cooldown API, global scheduler handler (interval configured in minutes), Admin configuration, member plan assignment và Member Refresh/Sync UI; đã bỏ browser polling.
- `pi_auth_members.plan_code` mặc định FREE. Owner/Admin có thể gán một gói đang active; checkout/thanh toán và subscription activation tự động vẫn ngoài phạm vi đã hoàn thành, nên chưa được coi là entitlement thương mại tự động.
- Exact-head CI: Beta Wallet run `50989277069` PASS (134/134 tests); RBAC Team run `50989277179` PASS (134/134 tests). Cả hai chạy trên exact head `b8e0ca6c78120e338709029f54b0aef081abb8d1`; migration smoke 0000–0014, indexes, foreign keys và bảo toàn Wallet/history đều PASS.
- Còn lại: independent code/security review và xác minh Cron Trigger. Không chạy migration D1 thật hoặc deploy Worker khi chưa có Owner approval.


## Trạng thái repository đã xác minh sau tích hợp PR #79 và #80 — 2026-12-22 UTC

- PR #79 (kiểm thử Pi login trong maintenance) đã squash-merge: `1f1b78c1de5e49a3b0e537f49faee48804b1d791`.
- PR #80 (account-level Wallet Sync, plan cooldown, global scheduler, migration 0014) đã được xử lý xung đột với #79 bằng cách giữ bộ test maintenance mới nhất trên main và bổ sung migration fixtures 0013–0014; commit sửa trên branch là `de74ea28e0b054d167c93b7f03b07c5fc4b9230a`.
- PR #80 đã squash-merge: `2713172c204b8bdfdcb6abd53c157e4cbe539bae`.
- Exact-head CI trên commit PR #80 `de74ea28e0b054d167c93b7f03b07c5fc4b9230a`: Beta Wallet run `50990575302` PASS; RBAC Team run `50990575351` PASS. Cả hai hoàn tất cú pháp Worker/Web Push, automated tests, isolated Miniflare D1, migration smoke 0000–0014 và scope checks.
- GPT đã rà soát tĩnh các đường chính của Wallet Sync: Pi session + member role guard, entitlement từ active plan, cooldown UPSERT có điều kiện, shared D1 lease, chặn per-Wallet member Sync, queue xử lý tối đa 3 items mỗi Cron invocation và migration additive. Đây là GPT static review, không phải Codex review độc lập.
- Chưa có bằng chứng Codex consolidated review PASS. Cron Trigger trên Cloudflare chưa được xác minh; migration 0014 chưa chạy trên D1 thật; Worker chưa deploy. Không thực hiện thao tác production.
- Các hạng mục vẫn mở: runtime consumers cho `app_name` và `support_url`; quyết định chuẩn hóa/xóa cấu hình legacy `default_sync_interval` và `notification_digest_minutes`; hoàn thiện Support Ticket SLA (policy CRUD/API, deadline, pause/resume, overdue, UI và tests); audit bảo mật route-by-route; Cloudflare Beta test và Owner acceptance.
- Không dispatch GitHub Agent/Codex vì không có công cụ dispatch khả dụng trong phiên này; không ghi nhận giả rằng Agent đã nhận task.


## Cập nhật hoàn thành các hạng mục Beta — 2026-12-22 UTC

### Đã tích hợp lên main
- PR #79 Maintenance Pi login regression test — merge commit `1f1b78c1de5e49a3b0e537f49faee48804b1d791`.
- PR #80 Account-level Wallet Sync, plan cooldown, global scheduler và migration 0014 — merge commit `2713172c204b8bdfdcb6abd53c157e4cbe539bae`. Exact-head Beta Wallet `50990575302` PASS; RBAC Team `50990575351` PASS.
- PR #81 Admin Runtime Settings — merge commit `2a0f9e800f81abd7eebc4fbad03d323d12a21fb6`. Exact-head Beta Wallet `50992131901` PASS; RBAC Team `50992131889` PASS. `app_name` is used in login/authenticated headers and browser title; `support_url` is displayed in Support Center; public config exposes only these two safe fields; legacy `default_sync_interval` and `notification_digest_minutes` writes are rejected while stored values are retained.
- PR #82 Support Ticket SLA — merge commit `7b56d4aa9dbbb02ae4e47ebb9103d9a419a6f457`. Exact-head Beta Wallet `50993986553` PASS; RBAC Team `50993986602` PASS. Includes Owner/Admin SLA policy CRUD/audit, category/priority targets, response/resolution deadlines, waiting_member pause/resume, reopen reset, overdue evaluator, Cron/API invocation, UI controls and migration 0015.

### Migration and test status
- Additive migration sequence now reaches 0015. Migration 0015 adds `sla_paused_at`; existing ticket rows, Wallets and history are preserved.
- D1 integration fixtures in tests were aligned through migration 0015. SQLite migration smoke checks 0000–0015, indexes, foreign keys and preservation checks PASS on PR #82 exact head.
- Exact-head CI for PR #82 ran full automated tests, syntax checks and migration smoke in both Beta Wallet and RBAC workflows; both PASS.

### Remaining before Cloudflare Beta
- Perform route-by-route API security audit: RBAC permissions/scopes, account isolation, session expiry, rate limits, maintenance-mode behavior, Admin endpoints and Wallet Sync endpoints; fix any findings and run exact-head CI.
- Inspect actual deployment configuration and verify Cloudflare Cron Trigger schedule against Worker scheduled handler. Repository root currently has no Wrangler configuration file, so dashboard-side configuration still needs verification.
- Prepare test D1 backup and migration preflight; apply migrations to test D1 only after Owner authorizes the Cloudflare test operation.
- Deploy to Cloudflare Beta and smoke-test authentication, RBAC, maintenance mode, Wallet Sync, notifications, Support Ticket SLA and recovery. No Production deployment or live D1 migration has occurred.
- Codex independent review has not been verified; GPT static review is not represented as Codex approval.


## Cập nhật bảo mật API và migration 0016 — 2026-12-22 UTC

- PR #83 đã squash-merge vào main, commit `c581112fa69568e01a362e2f8af43e37b9b92c4a`.
- Thêm giới hạn đăng nhập Pi tối đa 10 lần / 10 phút / IP Cloudflare tin cậy (CF-Connecting-IP); chỉ lưu SHA-256 hash, không dùng X-Forwarded-For từ client; Worker Cron dọn dữ liệu cũ.
- Thêm migration 0016 tạo bảng và index rate limit. D1_PREFLIGHT có QUERY 14 kiểm tra hai đối tượng này; migration smoke kiểm tra đến 0016.
- API trả lỗi 500 chung, ghi chi tiết giới hạn ở server log; JSON có Cache-Control no-store, nosniff và no-referrer; /api/health không còn liệt kê tên bảng; JSON sai định dạng trả 400.
- Exact-head CI PR #83: Beta Wallet run `50995371586` PASS; RBAC Team run `50995371886` PASS. Full automated tests, syntax, D1 migration smoke 0000–0017 và Beta scope đều PASS.
- Báo cáo rà soát tĩnh theo nhóm route: `docs/API_SECURITY_AUDIT.md`. Không phát hiện lỗ hổng truy cập chéo tài khoản hoặc vượt quyền đã xác nhận trong các route được rà soát; đây không phải chứng nhận pentest độc lập.
- Còn chờ trước Beta acceptance: xác minh Cron Trigger trong Cloudflare Dashboard; kiểm tra Cloudflare WAF/edge rate limit; backup và áp dụng migration 0000–0017 lên test D1 sau khi Owner cho phép; deploy Worker vào Beta và chạy smoke test; Codex/đánh giá bảo mật độc lập chưa có bằng chứng PASS.
- Không deploy Worker, không áp dụng migration lên D1 thật, không thay secret, không thay đổi Cloudflare Dashboard hay Production.


## Xác nhận CI main sau cập nhật nhật ký — 2026-12-22 UTC

- Sau khi cập nhật báo cáo bảo mật và traceability, commit tài liệu mới nhất trên main đã chạy lại CI: Beta Wallet run `50995680329` SUCCESS; RBAC Team run `50995680402` SUCCESS.
- Cả hai hoàn tất syntax, automated tests, SQLite migration smoke 0000–0017 và Beta scope checks.
- GitHub hiện không còn Pull Request đang mở trong repository tại thời điểm kiểm tra. Các PR #79–#83 đã tích hợp.
- Trạng thái main: CI xanh; không đồng nghĩa đã deploy hoặc nghiệm thu Cloudflare Beta.


## Xác nhận CI sau sửa D1 preflight — 2026-12-22 UTC

- Commit tài liệu/test cuối `7a45cff4bc2ed7fc217b042b3769d95811079f5f` đã chạy thành công cả hai workflow main: Beta Wallet run `50996811424` SUCCESS; RBAC Team run `50996811428` SUCCESS.
- Worker/Web Push syntax, automated tests, migration smoke 0000–0017, D1 preflight 14 queries và Beta scope checks đều PASS.
- PR #79–#83 đã đóng/merge; không còn PR mở tại lần kiểm tra gần nhất.
- Chưa có Worker deploy hoặc migration lên Cloudflare D1. Main xanh không được hiểu là Beta/Production đã nghiệm thu.


## Trạng thái nghiệm thu mới nhất sau PR #84 — 2026-12-22 UTC

- PR #84 — Enforce Member plan Wallet and history limits — đã merge vào `main`; merge commit `4c46b5eebb33e52eda6ec3fead706ba0566e04e5`. Migration additive `0017_enforce_member_plan_wallet_limits.sql` và D1 preflight QUERY 15–16 hiện nằm trong main.
- Exact-main CI trên đúng SHA merge: Beta Wallet run `51001994513` SUCCESS; RBAC Team run `51001994639` SUCCESS. Cả hai workflow đều hoàn tất trên `4c46b5eebb33e52eda6ec3fead706ba0566e04e5`.
- Beta Wallet CI bao gồm automated tests, syntax checks, Miniflare/D1 integration, SQLite migration smoke đến 0017 và Beta scope checks. Đây là kiểm thử tự động trong CI, không chứng minh migration đã chạy trên Cloudflare D1.
- PR đang mở: không có tại lần truy vấn. Main hiện trỏ đúng merge commit nêu trên.
- Đã rà soát tĩnh lại Worker v2.5.0: scheduled handler gọi cleanup login throttle, SLA evaluation, account/global Wallet Sync scheduler, enrichment, Telegram outbox và Web Push outbox. Mã nguồn không chứa bằng chứng Cron Trigger đã được cấu hình trong Cloudflare Dashboard. Vì scheduler kiểm tra due time theo phút, cần xác minh trigger thực tế chạy mỗi phút hoặc tần suất phù hợp đã được Owner phê duyệt.
- Các route `/api/center/*` có kiểm tra Pi session tại handler; các nhóm quản trị có kiểm tra role/permission theo route hoặc helper; legacy `/api/admin/*` đi sau cổng `authorize(request, env)` dùng ADMIN_KEY. Đây là rà soát tĩnh theo source, chưa phải penetration test độc lập và chưa đóng toàn bộ ma trận route/role/scope/deny/expiry.
- D1 migration 0000–0017 đã được CI smoke test; vẫn chưa xác minh schema/migration ledger của D1 Cloudflare thật. QUERY 15 phải trả zero rows và QUERY 16 phải xác nhận đủ năm triggers sau khi migration 0017 được áp dụng lên D1 Beta.
- Các blocker trước Owner Beta acceptance: (1) backup + preflight D1 Beta; (2) xác minh Cron Trigger và Cloudflare WAF/edge rate limiting; (3) deploy Worker/UI lên môi trường Beta và chạy Pi Browser smoke/recovery; (4) independent Codex/security review trên đúng commit cuối; (5) rà soát runtime/feature behavior và ghi nhận kết quả nghiệm thu.
- Không deploy Worker, không áp dụng migration D1 thật, không sửa secrets/Cloudflare Dashboard, không tác động Production trong lần cập nhật này. Mọi thao tác Cloudflare và D1 thật vẫn chờ Owner phê duyệt.
- Pi Node và mục 37–38 của v1.5 tiếp tục DEFERRED; thanh toán Pi/auto subscription activation cũng chưa nằm trong phần entitlement đã hoàn tất.


## Cập nhật Admin Center và feature flags — PR #88 — 2026-12-22 UTC

- PR #88: [Complete ADMIN_KEY Admin Center access and feature flags](https://github.com/levanbona01-hub/pi_monitor_Beta/pull/88).
- Trạng thái tại thời điểm ghi: OPEN, chưa merge; base `main` SHA `4798b6a152deca783261f6f3344ba7e8a9527db9`; candidate HEAD `b20179f9d1bb5e1547e01d4ceb3d78b1b56e2b3f`.
- Exact-head Beta Wallet run `51012325773`: SUCCESS; RBAC Team run `51012325975`: SUCCESS. GitHub Pages UI Preview run `51012325725` đang pending tại thời điểm cập nhật.
- ADMIN_KEY được nhận diện thành Admin actor riêng (`uid=null)); có Admin-scoped quyền với plans/settings, members/plan assignment, Member Wallet access, Wallet list/detail/sync-status/sync/enrichment, staff directory/assignments/teams, ticket/SLA, notification templates/announcements/delivery history, audit và Wallet reports.
- Owner-only permission grants và Owner transfer vẫn yêu cầu Pi Owner thật; Owner-transfer navigation được ẩn khỏi Admin. ADMIN_KEY là danh tính chia sẻ, audit ghi role Admin nhưng không thể quy hành động về một Pi UID cá nhân. Phiên ADMIN_KEY không hiển thị các thao tác đăng ký Telegram/Web Push cá nhân.
- Đã bổ sung feature flags server-side trong `app_settings`: `support_tickets`, `wallet_reports`, `staff_team_management`, `scheduled_wallet_sync`, `telegram_delivery`, `web_push_delivery`. Giá trị mặc định và hành vi gate được mô tả trong `docs/BETA_INSTALLATION.md`; thay đổi được ghi audit. Không cần migration mới.
- D1 integration mở rộng để kiểm thử quyền ADMIN_KEY trên các nhóm API, Owner-only boundary, Wallet, plan assignment, team/assignment, SLA, notification, reports, feature flags và audit deduplication. UI inline JavaScript được parse trong test.
- PR chưa được merge. Không deploy Worker, không chạy migration trên Cloudflare D1, không thay secrets/config Cloudflare, không tác động Production. Chờ Pages Preview hoàn tất và Owner tự quyết định merge.


## ADMIN_KEY Admin Center and server-side feature flags — PR #88 candidate (2026-12-22)

- The ADMIN_KEY candidate provides Admin-scoped access to plans, settings, members, Member Wallet assignment, Wallet management/sync status/sync/enrichment, Staff directory/assignments/teams, Support Tickets/SLA, notification templates/announcements/delivery history, audit and Wallet CSV/XLSX reports.
- The shared key actor has no Pi UID. Audit records preserve `actor_role='admin'` and `actor_uid=NULL`; this cannot provide person-level attribution. Prefer individual Pi Admin accounts when that attribution is required.
- Owner-only permission grants, Admin-role promotion/demotion and Owner transfer remain unavailable to ADMIN_KEY. Personal Telegram/Web Push subscriptions and personal notification preferences are not available to this shared identity.
- Feature flags are stored in `app_settings` and enforced server-side for Support Tickets, Wallet reports, Staff team management, scheduled global Wallet Sync, Telegram delivery and Web Push delivery. Defaults and effects are documented in `docs/BETA_INSTALLATION.md`; Web Push defaults OFF.
- PR #88 current candidate HEAD at this checkpoint: `5e3a26596834cd0ca8b136b26463ce59a5496682`. Exact-head Beta Wallet run `51016672215` PASS; RBAC run `51016672159` PASS; Pages validate run `51016672164` PASS; deployment job `51016672164` skipped because this is a PR validation workflow. These checks are CI evidence only; the PR is not merged and no Cloudflare deployment/D1 migration occurred.
- The UI avoids issuing per-user notification/Telegram/Push requests from the shared-key session while continuing to load Admin notification templates and delivery history. Regression assertions are included in the UI integration test.


## UI refresh trước Cloudflare Beta — 2026-12-22 UTC

- Nền tảng backend/Admin access: PR #88 đã merge vào main (merge commit `990f6e454a319a1e5b8ab2ec238aae6435fead12`). PR #86 đã đóng, không merge.
- Đang làm mới giao diện Wallet Beta trên branch riêng `feature/cloudflare-beta-ui-refresh-2026-12-22`; không sửa trực tiếp main.
- Phần đã thay đổi trên branch: login screen; visual system; app header; responsive layout; role-based grouped navigation. Các trang nghiệp vụ và API handlers hiện có được giữ lại để tránh làm sai lệch luồng D1/API đã kiểm thử.
- Giao diện giữ ba trung tâm theo role (Member, Staff, Admin), Wallet-first; không đưa Pi Node/sections 37–38 vào Beta. ADMIN_KEY vẫn là Admin actor không có quyền Owner-only.
- Source commit: `c8a543a82c1cdb8644a82bd878842d8b7df5b28f`. CI pending; chưa tuyên bố UI đã nghiệm thu.
- Gate tiếp theo: kiểm tra diff, mở PR, chạy Pages validate + Beta Wallet + RBAC checks trên exact head, xử lý lỗi nếu có, sau đó chờ Owner merge.
- Cloudflare: chưa deploy UI/Worker; D1 migrations 0000–0017 chưa được áp dụng vào D1 thật; chưa xác minh Cron Trigger/WAF/secrets trên Dashboard. Chỉ thử nghiệm sau khi Owner thực hiện các bước trong `docs/BETA_INSTALLATION.md`; không thay đổi Production.


### UI runtime health và regression test — 2026-12-22 UTC

- Thêm runtime health panel ở Overview; dùng `GET /api/health` không gửi session/ADMIN_KEY, chỉ phản ánh Worker version và D1 connectivity thực tế. Không hiển thị trạng thái Cron/WAF giả định.
- Thêm UI regression test cho role navigation, health endpoint, D1 status và Wallet Beta scope.
- Latest commit: `c8ec206499a8b159737ca1573dab959953a358ff`; chờ CI exact-head.


### Kết quả CI UI Wallet Beta — 2026-12-22 UTC

- PR #89 code/test head `fd2c964e93139b4dc97cb3424b8a692a1ed131cd` đã PASS Beta Wallet run `51019578300` (151/151), RBAC Team run `51019577955` (151/151) và Pages UI Preview run `51019577935`.
- SQLite migration smoke 0000–0017, indexes, foreign keys và bảo toàn Wallet/history PASS trong Beta Wallet; RBAC migration smoke PASS.
- Pages deployment job được SKIPPED đúng thiết kế PR; không có Cloudflare deployment.
- PR #89 vẫn chờ Owner review/merge. Cloudflare Worker/D1/Cron/WAF chưa được xác minh live; không có thao tác Production.
- Nếu có commit tài liệu sau exact-head này, phải kiểm tra lại CI trên head cuối cùng trước khi merge.


## Web Push ECDH TypeScript diagnostics cleared — 2026-12-22

- Đã xử lý lỗi TypeScript trong `web-push.mjs` tại hàm `encryptWebPushPayload`. Nguyên nhân là bộ type definitions của môi trường Editor không nhận diện một số kiểu WebCrypto (`EcKeyGenParams`, `Algorithm`) và khai báo overload của `generateKey`/`exportKey` quá rộng.
- Bản sửa dùng `const subtle=/** @type {any} */ (crypto.subtle)` và gọi các phương thức WebCrypto qua `subtle`, loại bỏ các annotation kiểu không được nhận diện, đồng thời giữ nguyên luồng ECDH P-256, xuất public key, derive shared secret và quy trình mã hóa Web Push.
- Người dùng đã lấy lại toàn bộ mã nguồn từ Raw GitHub; xác nhận các thông báo đỏ trong Editor đã hết.
- Trạng thái hiện tại: mã nguồn đã cập nhật trên GitHub `main`; người dùng chuẩn bị tự nhấn Deploy trên Cloudflare. **Chưa xác nhận Worker đã deploy hoặc kiểm thử runtime sau deploy.** Sau deploy cần kiểm tra Worker deployment thành công và thực hiện smoke test Web Push theo cấu hình VAPID/D1; không kết luận tính năng gửi Push hoạt động chỉ dựa trên việc hết diagnostics.

## Cloudflare Editor module-resolution deployment fix prepared — 2026-12-22

- Investigated the Cloudflare deployment failure shown by the user: `Module not found: file:///bundle/notification-center.mjs`.
- Verified that the canonical API entry point imports four sibling ES modules using relative paths and that the four module files exist in the repository root.
- The repository did not previously contain a `worker.js` entry-point file, while the Cloudflare Dashboard Editor screenshot showed `worker.js` as the active entry tab.
- Added root-level `worker.js` as an exact copy of `PiMonitor_API_v2_5_0_dev.js`, preserving its four relative module imports. This gives the Dashboard Editor a correctly named entry-point source without changing API behavior.
- Updated `docs/BETA_INSTALLATION.md` with the Dashboard Editor mapping and exact module filenames.
- Commits: `aa4f14a` (add `worker.js`), `8944ec9` (installation instructions).
- **Not deployed:** repository changes do not automatically update the Cloudflare Editor. User must replace the Editor's `worker.js` content with the new repository `worker.js`, ensure the four exact sibling module filenames are present, then click Deploy. Runtime, D1 binding, secrets, and cron behavior remain unverified until deployment and smoke tests succeed.
