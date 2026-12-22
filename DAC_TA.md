# ĐẶC TẢ PI MONITOR

**Tên dễ nhớ:** ĐẶC TẢ  
**Repository:** `levanbona01-hub/pi_monitor_Beta`  
**Đặc tả nền:** Pi Monitor — Đặc tả tổng thể sản phẩm v1.5  
**Bản sắp xếp:** 1.5-R1

> Đây là trang mở nhanh. Khi cần phát triển, sửa lỗi, kiểm tra hoặc nghiệm thu Pi Monitor, hãy đọc đặc tả tổng thể và checklist bên dưới trước khi làm.

## Tài liệu chính

1. **[Đặc tả tổng thể Pi Monitor v1.5](docs/PI_MONITOR_SPEC_V1_5.md)** — nội dung đặc tả đã được sắp xếp, giữ nguyên số mục để đối chiếu bản gốc.
2. **[Checklist đối chiếu và nghiệm thu](docs/V1_5_REQUIREMENTS_TRACEABILITY.md)** — ghi phạm vi, trạng thái, bằng chứng code/test và các điểm còn thiếu.

## Phạm vi đã được Owner xác nhận

- **Hoãn toàn bộ Pi Node** sang giai đoạn phát triển sau.
- **Hoãn toàn bộ mục 37 và mục 38** của đặc tả v1.5 sang giai đoạn sau.
- Không triển khai các chức năng Node, Node Agent, heartbeat/health, Node dashboard, lựa chọn Node nguồn, failover/failback hoặc kiến trúc đa máy chủ phục vụ Node trong Wallet Beta.
- Giữ nguyên các yêu cầu Wallet và các nền tảng dùng chung cần thiết như Pi Authentication, RBAC, bảo mật, audit, đồng bộ Wallet, tính toàn vẹn dữ liệu, migration và backup/recovery.
- Quy trình chuyển nhượng Owner là yêu cầu nền tảng của Wallet Beta: người nhận phải xác thực Pi và chấp thuận; chỉ chuyển quyền khi giao dịch D1 atomic thành công, Owner cũ thành Admin và có audit log.
- Mục 37–38 và các yêu cầu Node được bảo lưu trong đặc tả để dùng ở giai đoạn sau; **hoãn không có nghĩa là xóa hoặc đã hoàn thành**.
- Không tự ý đưa Node trở lại phạm vi phát triển nếu chưa có xác nhận mới của Owner.

## Quy trình bắt buộc mỗi lần làm việc

1. Mở trang **ĐẶC TẢ** này.
2. Đọc yêu cầu liên quan trong đặc tả tổng thể v1.5.
3. Đối chiếu checklist và trạng thái hiện tại trong repository.
4. Xác định rõ yêu cầu, file/API/UI/migration liên quan trước khi sửa.
5. Có kiểm thử và bằng chứng trước khi đánh dấu hoàn thành.
6. Cập nhật checklist/đặc tả khi có thay đổi phạm vi hoặc trạng thái.
7. Không coi giao diện hiển thị, dữ liệu minh họa hoặc một test đơn lẻ là bằng chứng nghiệm thu đầy đủ.

## Quy tắc bảo vệ dữ liệu và triển khai

- Không reset, xóa hoặc tạo lại D1 đang sử dụng.
- Không xóa dữ liệu Wallet/lịch sử hiện có để xử lý lỗi.
- Không triển khai production hoặc chạy migration thật khi chưa có preflight, backup và phê duyệt.
- Không ghi ADMIN_KEY, token, API secret, private key hoặc passphrase vào tài liệu/mã nguồn.
- Phân biệt rõ: đã lập trình, đã kiểm thử và đã được Owner nghiệm thu.

**Chỉ dẫn:** Khi người thực hiện quên yêu cầu, hãy mở file `DAC_TA.md` này và làm theo các tài liệu được liên kết. Đây là điểm vào nhanh, không thay thế nội dung chi tiết của đặc tả v1.5.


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


## Quy tắc Wallet Sync đã xác nhận — 2026-12-22

- **Refresh** chỉ đọc dữ liệu Wallet/lịch sử đã có trong D1; không gọi Pi API, không tạo tác vụ đồng bộ, không ảnh hưởng cooldown. Không tự động làm mới/polling mỗi 15 giây khi thành viên đăng nhập.
- **Sync** là thao tác cấp tài khoản: một lần bấm yêu cầu đồng bộ tất cả địa chỉ ví thuộc tài khoản; không có nút Sync riêng cho từng ví.
- Owner/Admin bật/tắt Global Automatic Wallet Sync và đặt chu kỳ chung theo phút cho toàn bộ Wallet đang bật (1–1.440 phút; giá trị khởi tạo 5 phút, có thể tùy chỉnh).
- Global ON: Free chỉ có Refresh; paid có thêm Sync thủ công. Global OFF: tất cả gói có Sync thủ công; không tạo lịch tự động mới và các Wallet global còn queued được bỏ qua (Wallet đang chạy được phép hoàn tất). Manual jobs vẫn tiếp tục.
- Cooldown N giây được Owner/Admin thiết lập riêng theo từng gói trong trang quản trị; mặc định FREE 60 giây, BASIC 30 giây, PREMIUM 15 giây và có thể tùy chỉnh. Giới hạn áp dụng theo tài khoản, lấy N theo gói hiện hành; không áp dụng riêng từng ví.
- Bắt buộc kiểm soát ở server: gói/quyền lợi, cooldown atomic, rate limit, hàng đợi, concurrency và chống tác vụ trùng. Không xem việc ẩn nút trên giao diện là kiểm soát quyền.
- **Trạng thái:** Đã hoàn tất code và test tự động trên nhánh `feature/admin-runtime-settings-sla-2026-12-22`.
- Exact-head CI: Beta Wallet run `50989277069` PASS (134/134 tests); RBAC Team run `50989277179` PASS (134/134 tests). Cả hai chạy trên exact head `b8e0ca6c78120e338709029f54b0aef081abb8d1`; migration smoke 0000–0014, indexes, foreign keys và bảo toàn Wallet/history đều PASS.
- Independent security review và xác minh Cron Trigger vẫn pending. Chưa merge, chưa deploy Worker và chưa chạy migration D1 thật.
- `plan_code` của thành viên mặc định FREE; Owner/Admin có thể gán gói đang active. Thanh toán Pi và tự động kích hoạt thuê bao chưa được triển khai.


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
- Exact-head CI PR #83: Beta Wallet run `50995371586` PASS; RBAC Team run `50995371886` PASS. Full automated tests, syntax, D1 migration smoke 0000–0016 và Beta scope đều PASS.
- Báo cáo rà soát tĩnh theo nhóm route: `docs/API_SECURITY_AUDIT.md`. Không phát hiện lỗ hổng truy cập chéo tài khoản hoặc vượt quyền đã xác nhận trong các route được rà soát; đây không phải chứng nhận pentest độc lập.
- Còn chờ trước Beta acceptance: xác minh Cron Trigger trong Cloudflare Dashboard; kiểm tra Cloudflare WAF/edge rate limit; backup và áp dụng migration 0000–0016 lên test D1 sau khi Owner cho phép; deploy Worker vào Beta và chạy smoke test; Codex/đánh giá bảo mật độc lập chưa có bằng chứng PASS.
- Không deploy Worker, không áp dụng migration lên D1 thật, không thay secret, không thay đổi Cloudflare Dashboard hay Production.


## Xác nhận CI main sau cập nhật nhật ký — 2026-12-22 UTC

- Sau khi cập nhật báo cáo bảo mật và traceability, commit tài liệu mới nhất trên main đã chạy lại CI: Beta Wallet run `50995680329` SUCCESS; RBAC Team run `50995680402` SUCCESS.
- Cả hai hoàn tất syntax, automated tests, SQLite migration smoke 0000–0016 và Beta scope checks.
- GitHub hiện không còn Pull Request đang mở trong repository tại thời điểm kiểm tra. Các PR #79–#83 đã tích hợp.
- Trạng thái main: CI xanh; không đồng nghĩa đã deploy hoặc nghiệm thu Cloudflare Beta.


## Xác nhận CI sau sửa D1 preflight — 2026-12-22 UTC

- Commit tài liệu/test cuối `7a45cff4bc2ed7fc217b042b3769d95811079f5f` đã chạy thành công cả hai workflow main: Beta Wallet run `50996811424` SUCCESS; RBAC Team run `50996811428` SUCCESS.
- Worker/Web Push syntax, automated tests, migration smoke 0000–0016, D1 preflight 14 queries và Beta scope checks đều PASS.
- PR #79–#83 đã đóng/merge; không còn PR mở tại lần kiểm tra gần nhất.
- Chưa có Worker deploy hoặc migration lên Cloudflare D1. Main xanh không được hiểu là Beta/Production đã nghiệm thu.


## Trạng thái repository xác minh sau PR #84 — 2026-12-22 UTC

- Main HEAD: `4c46b5eebb33e52eda6ec3fead706ba0566e04e5` (PR #84 đã merge).
- Exact-main CI: Beta Wallet run `51001994513` PASS; RBAC Team run `51001994639` PASS trên cùng SHA.
- PR #84 bổ sung giới hạn Wallet/history theo plan, D1 triggers, migration 0017 và preflight QUERY 15–16. Migration smoke trong CI đã chạy đến 0017; chưa có xác nhận áp dụng trên Cloudflare D1 thật.
- Không có PR đang mở tại thời điểm kiểm tra.
- Scheduled Worker source gọi Wallet Sync scheduler, SLA, enrichment, Telegram/Web Push outbox và cleanup login throttle; trạng thái Cron Trigger trong Cloudflare Dashboard chưa được xác minh.
- Còn trước Beta acceptance: backup/preflight và migration D1 Beta (chỉ sau Owner approval), xác minh Cron/WAF, triển khai và smoke test Worker/UI trong Beta, independent Codex/security review, hoàn tất ma trận route RBAC/scope/deny/expiry và ghi nhận Owner acceptance.
- Không deploy Worker, không chạy migration D1 thật, không thay secrets hoặc Cloudflare settings; không có thao tác Production.
- Pi Node và mục 37–38 tiếp tục hoãn. Thanh toán Pi/auto subscription activation chưa hoàn tất.


## Giao diện Wallet Beta — checkpoint 2026-12-22 UTC

- PR #88 đã được Owner hợp nhất vào `main`, merge commit `990f6e454a319a1e5b8ab2ec238aae6435fead12`; PR #86 đã đóng với trạng thái không merge vì nội dung được thay thế/tích hợp trong #88.
- Bắt đầu làm mới giao diện trên branch riêng `feature/cloudflare-beta-ui-refresh-2026-12-22`, không sửa trực tiếp `main`.
- File giao diện: `Nexus_Monitor_Centers_v1.html`. Thay đổi hiện tại: thiết kế lại trang đăng nhập, hệ thống màu/kiểu hiển thị, header, responsive layout và điều hướng nhóm theo vai trò cho Member Center, Staff Center và Admin Center; giữ nguyên API handlers, ID form/control, RBAC và các luồng Wallet/Notification/Ticket/SLA/Reports hiện có.
- Phạm vi hiển thị bám theo Wallet Beta; không đưa Pi Node hoặc mục 37–38 vào menu/đợt nghiệm thu này. ADMIN_KEY vẫn là Admin actor dùng chung; Owner-only controls vẫn chỉ xuất hiện cho Owner.
- Commit giao diện hiện tại: `c8a543a82c1cdb8644a82bd878842d8b7df5b28f`. CI và kiểm thử trên exact head chưa được xác nhận tại thời điểm ghi mục này; sẽ cập nhật sau khi mở PR.
- Chưa deploy Worker/UI lên Cloudflare, chưa chạy migration D1 thật, chưa đổi secrets/Cron/WAF và không thao tác Production.
- Việc tiếp theo: kiểm tra diff và test, mở PR vào main, chờ CI xanh và Owner review/merge; sau đó Owner có thể thử nghiệm trên Cloudflare Beta theo `docs/BETA_INSTALLATION.md`.


### Bổ sung UI health và kiểm thử hồi quy — 2026-12-22 UTC

- Trang Tổng quan bổ sung kiểm tra trực tiếp `GET /api/health`; chỉ hiển thị phiên bản Worker và trạng thái D1 khi phản hồi thật xác nhận. Khi lỗi/không có phản hồi, giao diện hiển thị “Chưa xác minh”, không giả lập trạng thái hoạt động.
- UI ghi rõ Cron Trigger/WAF không thể suy ra từ health endpoint; phải kiểm tra trực tiếp trong Cloudflare Dashboard.
- Bổ sung test `Wallet Beta UI groups role navigation and reports live Worker/D1 health without inventing Cron status` trong `tests/d1-integration.test.mjs`, đồng thời giữ test parse JavaScript inline hiện có.
- Commit mới nhất tại checkpoint: `c8ec206499a8b159737ca1573dab959953a358ff`. Cần chờ và xác minh CI trên đúng head này.


## Kết quả kiểm thử PR #89 — 2026-12-22 UTC

- PR #89 UI Wallet Beta: branch `feature/cloudflare-beta-ui-refresh-2026-12-22`; code/test head đã kiểm tra `fd2c964e93139b4dc97cb3424b8a692a1ed131cd`.
- Beta Wallet run `51019578300`: SUCCESS — 151/151 passed, 0 failed; migration smoke 0000–0017, indexes, foreign keys và bảo toàn Wallet/history PASS.
- RBAC Team run `51019577955`: SUCCESS — 151/151 passed, 0 failed; migration smoke PASS.
- GitHub Pages UI Preview `51019577935`: SUCCESS; deploy job SKIPPED theo thiết kế PR.
- PR #89 vẫn OPEN, chưa merge; Owner giữ quyền quyết định.
- Chưa triển khai Cloudflare, chưa chạy migration D1 thật, chưa đổi secrets/Cron/WAF và không chạm Production. Cloudflare browser acceptance còn chờ Owner thử nghiệm.
- Giao diện có health panel cho Worker/D1 dựa trên response thật; Cron/WAF không được suy diễn từ endpoint này.
