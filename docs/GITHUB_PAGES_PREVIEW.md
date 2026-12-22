# GitHub Pages — Wallet Beta UI Preview

## Mục tiêu

Dùng GitHub Pages để phục vụ giao diện web thử nghiệm của Nexus Monitor Beta. Đây là hosting tĩnh cho frontend, không thay thế Cloudflare Worker API hoặc D1.

## Phạm vi triển khai

Workflow `.github/workflows/github-pages-preview.yml` chỉ đóng gói ba tệp giao diện cần thiết:
- `index.html` — lối vào mặc định.
- `Nexus_Monitor_Centers_v1.html` — giao diện đăng nhập và các trung tâm người dùng.
- `service-worker.js` — xử lý thông báo trình duyệt.

Không đưa Worker source, migrations, tài liệu nội bộ hoặc tệp kiểm thử vào Pages artifact.

## Luồng hoạt động

- Pull request vào `main`: chỉ chạy bước kiểm tra tệp giao diện, không xuất bản website.
- Push lên `main` hoặc chạy thủ công: kiểm tra và triển khai lên GitHub Pages.
- Địa chỉ dự kiến của project site: `https://levanbona01-hub.github.io/pi_monitor_Beta/`.

Địa chỉ chỉ hoạt động sau khi Repository Settings → Pages được đặt Build and deployment → Source = GitHub Actions và workflow deploy thành công.

## Giới hạn đăng nhập

Giao diện hiện gọi API tại `https://pi-monitoring-api.levanbona01.workers.dev` và dùng Pi SDK. Vì vậy:
- GitHub Pages chỉ phục vụ giao diện; xác thực Pi, phiên đăng nhập, dữ liệu Wallet và quyền truy cập vẫn do API/backend hiện tại xử lý.
- CORS của Worker hiện cho phép origin công khai; vẫn cần kiểm tra đăng nhập thực tế từ Pages.
- Cần đăng ký/cho phép domain GitHub Pages tương ứng trong cấu hình ứng dụng Pi Developer Portal nếu Pi yêu cầu domain được khai báo.
- Không dùng tài khoản thật hoặc thông tin nhạy cảm để thử trước khi xác minh domain, Pi SDK và API trên đúng origin Pages.
- Không triển khai Worker, không sửa D1, không thay đổi Production trong workflow này.

## Kiểm tra nghiệm thu

1. Website mở được và tự chuyển từ `index.html` sang giao diện trung tâm.
2. Trang đăng nhập hiển thị đúng trên desktop và điện thoại.
3. Pi Browser nhận Pi SDK trên origin GitHub Pages.
4. Đăng nhập Pi testnet đi tới Worker API và tạo phiên hợp lệ.
5. Vai trò Owner/Admin/Staff/Member hiển thị đúng theo dữ liệu API.
6. Đăng xuất, tải lại trang và kiểm tra lỗi CORS/session.
