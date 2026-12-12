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
