# v1.5 Requirements Traceability & Beta Scope Baseline

**Status:** Governing engineering checklist  
**Baseline:** Pi Monitor — Đặc tả tổng thể v1.5 (2026-12-11)  
**Repository:** `levanbona01-hub/pi_monitor_Beta`  
**Last reviewed:** 2026-12-22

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
- Plans/settings PR #47 and follow-up runtime work are merged into `main`: plan catalog, Admin CRUD, Member read-only catalog, non-secret settings, RBAC/audit, `default_history_limit`, canonical `notification_batch_minutes_default`, `app_name`, `support_url`, maintenance mode and Wallet Sync global interval consumers are implemented and CI-tested. Legacy `default_sync_interval` and `notification_digest_minutes` writes are rejected while existing values are preserved. Payment/checkout and automatic subscription entitlement activation remain unimplemented; live Cloudflare acceptance remains pending.
- Audit log access, search/filtering and traceability.

#### Admin runtime defaults — merged and CI-tested (PR #81)
- Wallet creation reads `default_history_limit` when no per-wallet override is supplied; explicit override takes precedence. The configured value is constrained to 1–100,000, and partial-history mode retains the 1,000-effect cap.
- Admin Configuration writes `notification_batch_minutes_default`, the canonical key consumed by Notification Center (1–60 minutes). Existing `notification_digest_minutes` values are retained without migration or reinterpretation.
- `app_name` is consumed by login and authenticated Center headers plus browser title; `support_url` is shown in Support Center. Public config exposes only these two safe values and validates HTTPS.
- Global automatic Wallet Sync uses `wallet_sync_global_interval_minutes`; maintenance mode is enforced by the Worker. Legacy `default_sync_interval` and `notification_digest_minutes` writes are rejected; existing stored values remain unchanged.
- PR #81 merge commit 2a0f9e800f81abd7eebc4fbad03d323d12a21fb6; exact-head Beta Wallet 50992131901 PASS and RBAC Team 50992131889 PASS. Cloudflare target acceptance remains pending.

Do not mark a configuration area complete if only its data model, placeholder card, or generic “COMING SOON” screen exists.

### D. Identity, security, data integrity and operations — IN SCOPE

- Pi Platform identity verification; trust only verified identity returned by Pi.
- Secure server-issued sessions, expiry, revocation and logout.
- Owner transfer with current-Owner initiation, recipient Pi re-authenticated acceptance, 24-hour expiry, one-pending-request constraint, atomic role transfer, previous Owner demoted to Admin, and audit evidence.
- Default-deny authorization on every protected route.
- Owner transfer implementation is `TESTED — NEEDS ACCEPTANCE` in `main`: PR #46 delivered the workflow and PR #50 (merged to main) added fresh Pi Platform re-authentication at recipient acceptance. PR #50 exact-head Beta Wallet and RBAC workflows each passed 80/80 tests. Issue #48 records that the live D1 table `pi_owner_transfer_requests` and its indexes were created/checked; exact migration-ledger application status is not established by that journal. Live Worker deployment/version and Pi Browser acceptance remain pending.
- Input validation, safe errors, Pi login rate limiting (10 attempts/10 minutes per trusted CF-Connecting-IP), CORS review, no-store/nosniff/no-referrer headers and secret handling. PR #83 adds migration 0016 and D1 preflight QUERY 14; Cloudflare WAF/edge configuration still requires target verification.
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

## 5. Current known baseline (2026-12-13)

The repository currently contains a wallet-focused Beta candidate with:

- Wallet list/detail, PI and Token/claimable views, transaction history and filters.
- Manual sync, stored sync status/logs, bounded history enrichment, per-wallet atomic sync lock and stale-lock recovery.
- Pi Platform authentication, Owner/Admin/Staff/Member RBAC, member-wallet assignments, Staff teams/assignments, grants/denies and audit records.
- In-app notification center with per-user ownership, read/read-all and preferences.
- Additive D1 migrations and read-only D1 preflight documentation; PR #60 (merged to main) removed the long compound-SELECT patterns that had failed in the Cloudflare D1 Console.
- Wallet sync now replaces account, token, claimable and balance-history snapshots atomically; PR #59 is merged to main and exact-head CI included rollback fault-injection and chunking tests.
- Legacy Wallet hard-delete is disabled in main by PR #61; legacy DELETE returns 405 in automated tests and history/queue preservation is covered. Live Worker version/behavior still needs target verification.
- Owner transfer recipient acceptance now requires fresh Pi authentication in main (PR #50).
- Mainline Notification Center remains the in-app foundation. Telegram/security-event/Web Push/CSV-XLSX work from PRs #52/#53 is currently merged only into the open PR #51 feature branch, not main. PDF export remains outstanding in that workstream.
- Draft PR #55 contains Support Ticket Center; open PR #56 contains audit-log search/filtering; Draft PR #62 contains Admin runtime defaults; Draft PR #63 contains the Owner-approved maintenance workflow. None is merged to main.
- Automated evidence is commit-specific. Consult the current Beta Wallet and RBAC workflow runs for the exact commit SHA; historical test totals in this traceability document must not be treated as current CI evidence. Miniflare D1 and SQLite migration smoke do not equal live Cloudflare D1 or browser acceptance.

This baseline is **not** proof that every v1.5 requirement is complete. Known outstanding wallet-phase work includes the exhaustive route-by-route authorization matrix, complete end-to-end role scenarios, full browser testing, notification event/delivery/deduplication verification, Admin Configuration completeness, and target Cloudflare D1/Pi Browser acceptance. Check the current completion plan and CI before relying on these statements.

No production Worker deployment or live D1 migration is implied by this document.

### Live repository/acceptance snapshot (2026-12-13 UTC)

- Main HEAD: `78d56143f6a01181ff64fb03ba061c311a16224b`.
- Mainline merged PRs relevant to this review: #50, #59, #60, #61. PRs #52 and #53 were merged into PR #51's feature branch only.
- Open PRs: #51, #55, #56, #57, #62, #63. See the completion plan for the dated dependency and CI snapshot; always re-fetch exact head SHAs before relying on it.
- No Cloudflare Worker upgrade, live D1 migration, Owner bootstrap, PI_SANDBOX/PI_NETWORK change, or Pi Browser acceptance is evidenced by these repository changes.
- D1 status is sourced only from Issue #48; no new D1 action was performed during this review.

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


## 9. Notification Center, delivery and report export — PR #66 integration candidate

**Scope:** in-app notifications, Telegram delivery, Web Push delivery, daily report snapshots and wallet CSV/XLSX export.

- Notification ownership, wallet scope and current member event/channel preferences must be enforced both when displaying notifications and when claiming/delivering Telegram or Web Push jobs. Saved report reads must revalidate the requesting member's current wallet access and report preferences.
- Telegram uses one-time Pi-session linking, webhook-secret verification, versioned allowlisted templates, a separate idempotent outbox, bounded retries and dead-letter handling. The legacy `telegram_queue` is not modified.
- Web Push uses validated HTTPS provider endpoints, VAPID configuration, device subscriptions and a bounded retryable outbox. Global Push defaults OFF.
- CSV/XLSX exports require the relevant report permissions and current Wallet visibility; CSV neutralizes spreadsheet formula injection. Date ranges use IANA timezone boundaries and bounded row/wallet counts.
- Additive migrations: 0007 Telegram delivery, 0008 notification delivery settings/report snapshots, 0009 security notification templates, 0010 Web Push delivery. Run D1 Query 8 and Query 9 only after the matching migrations; no live D1 migration is evidenced.
- PR #66 pre-rebase exact head `d6cfdf3844a7a84ead4812c7539cb7d3dfc72103` passed both Beta Wallet and RBAC Team workflows. Its final rebased head must rerun both workflows and complete Code Review plus independent Security Review.
- Status: **IMPLEMENTED IN OPEN INTEGRATION CANDIDATE — REVIEW / REBASE / OWNER ACCEPTANCE PENDING**. PR #66 remains Draft/Open and is not merged or deployed. PDF export and full browser/target-environment acceptance remain outstanding.

## 10. Admin Audit Log — PR #66 integration candidate

- Provides scoped audit search, filters, validated UTC date ranges and keyset cursor pagination.
- Audit events cover denied Owner-only and wallet-scoped operations, including legacy Admin-key wallet creation snapshots. Denial writes use a bounded deduplication window; audit mutation paths must remain atomic with the protected operation.
- Exact-head CI passed on the pre-rebase integration head. Final exact-head review must recheck authorization/default-deny, cross-account confidentiality, sensitive before/after fields, concurrent denial deduplication, filters/cursors and XSS/output escaping.
- Status: **IMPLEMENTED IN OPEN INTEGRATION CANDIDATE — INDEPENDENT SECURITY REVIEW / OWNER ACCEPTANCE PENDING**.


## Support Ticket Center — rebuilt integration branch (2026-12-22)

- Support Ticket work is being ported from PR #55 onto a clean branch based on post-#66 main; do not import the old divergent branch history.
- Additive migrations 0011–0012, scoped ticket API, Member/Staff/Admin views, idempotency, append-only messages/events, audit atomicity, active-ticket quota and cursor pagination are the intended feature scope.
- Status remains IMPLEMENTED/TESTED only after the new exact-head Beta Wallet and RBAC Team workflows pass. Independent final consolidated review and Owner acceptance remain separate gates. No live D1, deployment or Pi Browser acceptance is implied.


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


## Wallet Sync — implementation và automated tests đã hoàn tất trên feature branch

- Refresh chỉ đọc Wallet/history đã lưu trong D1; không gọi Pi API, không tạo job, không ảnh hưởng cooldown. Không tự Refresh/polling mỗi 15 giây trong phiên đăng nhập.
- Sync là thao tác cấp tài khoản: một lần bấm yêu cầu đồng bộ tất cả Wallet thuộc tài khoản, không có nút Sync riêng từng ví.
- Owner/Admin bật/tắt Global Automatic Wallet Sync và cấu hình chu kỳ chung theo phút (1–1.440 phút; giá trị khởi tạo 5 phút, có thể thay đổi).
- Khi global sync ON: Free chỉ Refresh; paid có thêm Sync thủ công. Khi OFF: mọi gói có Sync thủ công; không chạy lịch tự động.
- Cooldown N giây được cấu hình riêng theo từng gói trong Admin, áp dụng theo tài khoản. Mặc định: FREE 60 giây, BASIC 30 giây, PREMIUM 15 giây; Owner/Admin có thể tùy chỉnh từng gói. Server lấy gói hiện hành và enforce cooldown atomic; không áp dụng từng ví.
- Server-side enforcement bắt buộc: entitlement, cooldown atomic, rate limit, queue/concurrency, idempotency và trạng thái đồng bộ. UI không phải lớp bảo vệ duy nhất.
- Trạng thái: **IMPLEMENTED ON FEATURE BRANCH — EXACT-HEAD CI PASS; INDEPENDENT SECURITY REVIEW / CRON VERIFICATION / OWNER ACCEPTANCE PENDING**.
- Đã thêm migration `0014_wallet_sync_account_control.sql`: `plan_code` mặc định FREE, cooldown theo gói (FREE 60s/BASIC 30s/PREMIUM 15s), account cooldown state, sync jobs/items, dedupe active wallet và worker lease.
- Đã thêm API `/api/center/wallet-sync` GET/POST; POST xếp hàng tất cả Wallet đang bật thuộc tài khoản, cooldown atomic theo gói, chặn Free Sync khi global auto ON; member không còn được gọi endpoint sync từng ví.
- Đã thêm scheduled queue processor tuần tự có worker lease; Admin UI có công tắc global auto, chu kỳ chung và cooldown cho từng gói; Member UI có Refresh đọc dữ liệu đã lưu và Sync cấp tài khoản. Đã bỏ browser polling trạng thái đồng bộ.
- Member `plan_code` mặc định FREE; Owner/Admin có thể gán gói đang active trong trang Quản lý thành viên. Thanh toán/kích hoạt thuê bao tự động vẫn chưa triển khai.
- Exact-head CI: Beta Wallet run `50989277069` PASS (134/134 tests); RBAC Team run `50989277179` PASS (134/134 tests). Cả hai chạy trên exact head `b8e0ca6c78120e338709029f54b0aef081abb8d1`; migration smoke 0000–0014, indexes, foreign keys và bảo toàn Wallet/history đều PASS.
- Cron Trigger vẫn cần xác minh trong Cloudflare; chưa deploy Worker, chưa áp dụng migration lên D1 thật. Independent security review vẫn pending.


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


## E. ADMIN_KEY Admin Center and feature flags — PR #88 candidate

**Status: IMPLEMENTED / TESTED on candidate branch; merge and target acceptance pending.**

- Admin Center routes: `/api/center/admin/settings`, plans, members, Member Wallet access, Staff directory/assignments/teams, Support Ticket/SLA, notification templates/announcements/delivery history, audit and Wallet reports; Wallet list/detail/sync-status/sync/enrichment paths explicitly recognize the shared ADMIN_KEY actor where required.
- ADMIN_KEY resolves only server-side to `role='admin'`, `uid=null`, and an explicit internal marker. It is not a Pi identity and is never embedded in frontend code or stored in D1.
- Owner-only permission grants, Admin role promotion/demotion, and Owner transfer require a real Pi Owner session. Personal Telegram/Web Push linking and personal notification preferences are excluded from shared-key sessions.
- Six server-enforced flags gate Support Tickets, Wallet reports, Staff team management, scheduled Wallet Sync, Telegram delivery and Web Push delivery. Safe boolean states only are exposed through public config; changes are audited.
- Candidate test evidence at exact HEAD `5e3a26596834cd0ca8b136b26463ce59a5496682`: Beta Wallet run `51016672215` PASS, RBAC run `51016672159` PASS, Pages validate run `51016672164` PASS. These tests are not Cloudflare acceptance.
- The UI does not issue personal notification/Telegram/Push queries for ADMIN_KEY; it still loads Admin notification templates and delivery history. The candidate matrix is `docs/ADMIN_CENTER_API_MATRIX.md`.


## UI Wallet Beta — cập nhật 2026-12-22 UTC

| Yêu cầu giao diện | Áp dụng trong bản làm mới | Trạng thái |
|---|---|---|
| Tách Member Center / Staff Center / Admin Center theo vai trò | Điều hướng được nhóm theo vai trò; backend vẫn là nguồn quyết định quyền | Implemented trên branch, chờ CI |
| Không lộ chức năng chưa có hoặc chức năng ngoài phạm vi | Không thêm Node vào điều hướng Wallet Beta; feature flags tiếp tục ẩn Tickets/Reports khi tắt | Implemented trên branch, chờ CI |
| Wallet Monitor và dữ liệu thực | Giữ API hiện hữu, dữ liệu tải từ Worker/D1; không thêm dữ liệu giả | Giữ nguyên luồng hiện có |
| Notification Center, Support Ticket/SLA, Admin configuration, audit và reports | Giữ nguyên trang/handlers/API; cập nhật hệ thống giao diện và điều hướng | Implemented trên branch, chờ CI |
| Responsive và thao tác trên màn hình nhỏ | Sidebar chuyển thành điều hướng cuộn ngang; bảng có vùng cuộn; form/card thích ứng | Implemented trên branch, chờ CI |
| Quyền đặc quyền | Owner transfer chỉ hiển thị với Owner; ADMIN_KEY vẫn dùng quyền Admin, không nhận quyền Owner | Giữ nguyên quy tắc đã kiểm thử ở PR #88 |

**Bằng chứng source:** branch `feature/cloudflare-beta-ui-refresh-2026-12-22`, commit `c8a543a82c1cdb8644a82bd878842d8b7df5b28f`, file `Nexus_Monitor_Centers_v1.html`. Chưa có CI exact-head hoặc Cloudflare browser acceptance tại checkpoint này.


- Bổ sung runtime health panel trên trang Tổng quan: gọi `GET /api/health` thực tế; hiển thị Worker version và D1 status chỉ theo payload trả về; lỗi hiển thị chưa xác minh.
- UI không giả định Cron Trigger/WAF hoạt động; ghi rõ hai phần này cần kiểm tra Cloudflare Dashboard.
- Bổ sung test tự động xác nhận role navigation groups, Worker health request, D1 response binding, Beta label và không quảng bá Node trong Wallet Beta.
- Latest branch commit tại checkpoint: `c8ec206499a8b159737ca1573dab959953a358ff`; CI exact-head đang chờ cập nhật.


## PR #89 UI validation — 2026-12-22 UTC

- Exact code/test head: `fd2c964e93139b4dc97cb3424b8a692a1ed131cd`.
- Beta Wallet run `51019578300`: PASS, 151/151 tests, 0 failed; migrations 0000–0017 SQLite smoke, indexes, foreign keys, Wallet/history preservation PASS.
- RBAC Team run `51019577955`: PASS, 151/151 tests, 0 failed; migration smoke PASS.
- Pages UI Preview run `51019577935`: PASS; deploy job skipped for PR validation.
- PR #89 remains unmerged pending Owner approval. No Cloudflare live acceptance/deployment or D1 migration has occurred.
- Any documentation-only follow-up commit after this test head requires exact-head CI recheck before merge.
