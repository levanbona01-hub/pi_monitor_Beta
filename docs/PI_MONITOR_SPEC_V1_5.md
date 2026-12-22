# PI MONITOR
# ĐẶC TẢ TỔNG THỂ SẢN PHẨM — PHIÊN BẢN 1.5

**Ngày đặc tả:** 11/12/2026  
**Bản sắp xếp:** 1.5-R1  
**Tài liệu nguồn:** `Pi_Monitor_Dac_Ta_Tong_The_v1.5.docx` (bản gốc được giữ nguyên trong Library).

> **Quyết định phạm vi của Owner:** Tất cả nội dung liên quan đến Pi Node, gồm mục 8, các yêu cầu Node rải rác trong những mục khác, và toàn bộ mục 37–38, được giữ lại làm đặc tả cho tương lai nhưng **hoãn triển khai đến giai đoạn Node**. Chúng không phải tiêu chí nghiệm thu Wallet Beta. Không bắt đầu phát triển Node khi chưa có xác nhận của Owner.
>
> **Phạm vi đợt triển khai đầu tiên:** ba nhóm được xác định tại mục 39: Wallet Monitor, Notification Center và Admin Configuration. Nền tảng bảo mật, định danh, phân quyền, audit, migration, idempotency, backup/recovery và các cơ chế dữ liệu cần thiết cho Wallet Beta vẫn thuộc phạm vi hiện tại.

## Quy ước và kiểm soát tài liệu

- Đây là tài liệu đặc tả yêu cầu, không phải bằng chứng tính năng đã được lập trình, triển khai, kiểm thử hoặc được Pi Network phê duyệt.
- Các nội dung “đề xuất/chưa chốt” không được coi là chính sách thương mại đã phê duyệt.
- Giá, giới hạn và quyền lợi phải cấu hình được; không hard-code giá trị thương mại.
- Không đưa ADMIN_KEY, API Secret, token, private key, passphrase hoặc thông tin xác thực vào tài liệu công khai hay mã phía trình duyệt.
- Bản R1 giữ nguyên số hiệu và nội dung các mục 1–39 để không mất tham chiếu. Chỉ chuẩn hóa cách trình bày, tiêu đề và chú thích phạm vi.
- Bản nguồn ghép nhiều phụ lục nên còn sót metadata/header/footer v1.2, v1.3 và v1.4. Bản này thống nhất nhận diện tài liệu là v1.5; các dấu cũ được xem là lịch sử biên soạn, không phải phiên bản đặc tả hiện hành.

## Mục lục và phân nhóm

1–4. **Định hướng sản phẩm và nền tảng:** tầm nhìn, hạ tầng, kiến trúc, Pi Authentication.  
5–6. **Trung tâm giao diện và quản trị:** Member Center, Admin Center, Staff Center, phân quyền.  
7–16. **Chức năng sản phẩm:** Wallet Monitor; Node Monitor (hoãn); tài nguyên dùng chung; gói dịch vụ; mua bổ sung; referral/điểm; thông báo; thanh toán; quảng cáo; sự cố.  
17–25. **Bảo mật và vận hành:** quyền riêng tư, backup/recovery, audit, báo cáo, API, UX/UI, lộ trình, nghiệm thu và nội dung cần chốt.  
26–36. **Phụ lục vận hành nâng cao:** Service Status, Staff Task, Fraud/Risk, Cost Control, Session Security, Release/Feature Flags, Data Rights, Disaster Recovery, Consent, QA và quy tắc ưu tiên.  
37–38. **Kiến trúc đa máy chủ và Node Mainnet:** hoãn toàn bộ sang giai đoạn Node.  
39. **Phạm vi triển khai đầu tiên:** Wallet Monitor, Notification Center và Admin Configuration.

---

## Nội dung đặc tả

## 1. Tầm nhìn và mục tiêu
Pi Monitor là nền tảng trực tuyến theo dõi Pi Network Wallet và Node, hướng tới mô hình dịch vụ nhiều thành
viên. Thành viên tự quản lý tài nguyên của mình; nhân viên xử lý các nhiệm vụ được giao; Owner/Admin quản
trị hệ thống, chính sách, nhân sự, vận hành và tuân thủ.

-        Giai đoạn 1: hoàn thiện Wallet Monitor và nền tảng dữ liệu/đồng bộ.
-        Giai đoạn 2: xác thực Pi, tài khoản thành viên, gói dịch vụ, đăng ký, phân quyền và vận hành đa thành viên.
-        Giai đoạn 3: Node Monitor, thông báo nâng cao, quảng cáo, thanh toán Pi, API đối tác và mở rộng hệ sinh
         thái.
-        Ưu tiên an toàn tài sản, quyền riêng tư, tính chính xác dữ liệu, khả năng khôi phục và minh bạch với người
         dùng.
## 2. Trạng thái hạ tầng hiện tại
    Thành phần                                                Thông tin đã xác nhận
                                                              pi-monitoring-api – Pi Monitoring API v2; bản production đã
    API Worker
                                                              triển khai trong lần kiểm tra trước.
                                                              pi-monitor-dashboard – giao diện dashboard đang chạy
    Dashboard Worker
                                                              trên Cloudflare Workers.
    D1                                                        pi-monitoring-db – cơ sở dữ liệu D1 của dự án.
                                                              Không đưa ADMIN_KEY, API Secret, token hoặc thông tin
    Lưu ý bảo mật                                             xác thực vào tài liệu, mã phía trình duyệt hay nội dung trao
                                                              đổi công khai.


Các thông tin hạ tầng trên phản ánh trạng thái đã ghi nhận trước đó. Cần kiểm tra lại trực tiếp trên Cloudflare
trước mỗi lần triển khai hoặc nâng cấp. Không được suy luận rằng các module thương mại, thành viên, Node,
thanh toán hay phân quyền đã hoàn thành chỉ vì API và dashboard cơ sở đang hoạt động.
## 3. Kiến trúc tổng thể
-        Frontend: giao diện Member Center, Staff Center và Admin Center; responsive cho Pi Browser, Android,
         iOS, máy tính bảng và desktop; có thể triển khai dạng PWA.
-        Backend: Cloudflare Workers cung cấp API, xác thực, phân quyền, nghiệp vụ, webhook, lịch chạy và điều
         phối tác vụ.

<PARSED TEXT FOR PAGE: 3 / 19>

-      Database: Cloudflare D1 cho dữ liệu quan hệ, cấu hình, thành viên, tài nguyên, đơn hàng, quyền lợi, điểm
       thưởng, ticket, nhật ký và trạng thái đồng bộ.
-      Tác vụ nền: scheduler/queue, retry có kiểm soát, chống xử lý trùng, hàng đợi lỗi và cơ chế khôi phục.
-      Tệp và báo cáo: lưu trữ phù hợp cho báo cáo xuất ra và bản sao lưu; chính sách lưu trữ phải được xác định
       theo mục đích và pháp luật.
-      Tách biệt môi trường Development, Staging và Production; migration có kiểm tra, sao lưu và phương án
       rollback.

Mọi quyền truy cập phải được kiểm tra ở backend. Việc ẩn nút hoặc menu ở frontend không được xem là biện
pháp bảo mật.
## 4. Mô hình tài khoản và xác thực Pi
-      Sử dụng Pi Authentication chính thức; backend xác minh access token qua Pi Platform API.
-      Pi UID là định danh ổn định; Pi username là tên hiển thị có thể thay đổi.
-      Không bắt buộc email, số điện thoại hoặc mật khẩu nếu không có nhu cầu hợp pháp và được phê duyệt.
-      Không bao giờ yêu cầu, lưu trữ hoặc xử lý passphrase/private key của người dùng.
-      Tài khoản mới mặc định ở gói FREE nếu chính sách phát hành được Owner xác nhận.
-      Chỉ một Pi UID được chỉ định làm Owner; nhân viên dùng tài khoản Pi riêng và được Owner cấp quyền.
-      Hỗ trợ chuyển nhượng Owner theo quy trình hai bên: Owner hiện tại khởi tạo bằng Pi UID; người nhận phải có tài khoản Pi đang hoạt động và tự xác thực/chấp thuận; yêu cầu hết hạn sau 24 giờ và chỉ có một yêu cầu chờ tại một thời điểm.
-      Chỉ khi người nhận chấp thuận mới chuyển quyền trong giao dịch D1 atomic; Owner cũ chuyển thành Admin, người nhận thành Owner; giữ ràng buộc một Owner và ghi audit log đầy đủ. Không chuyển quyền bằng cách sửa role thông thường.
## 5. Ba trung tâm giao diện
5.1 Member Center – giao diện thành viên
-      Tổng quan: gói hiện tại, thời hạn, trạng thái dịch vụ, số Wallet/Node đang sử dụng và thông báo.
-      Wallet: số dư, token, lockup, staking, claimable và lịch sử trong phạm vi dữ liệu nguồn hỗ trợ.
-      Node: trạng thái và chỉ số được Agent/nguồn dữ liệu cung cấp.
-      Gói dịch vụ: xem quyền lợi, giá, thời hạn, nâng cấp, gia hạn và mua bổ sung.
-      Giao dịch: đơn hàng, thanh toán, lịch sử, trạng thái chờ và yêu cầu hỗ trợ.
-      Giới thiệu & điểm thưởng: mã giới thiệu, tiến độ điều kiện, sổ điểm và đổi điểm.
-      Thông báo & báo cáo: cài đặt kênh, loại sự kiện, lịch và định dạng báo cáo.
-      Hỗ trợ: ticket riêng tư, tài liệu hướng dẫn, quản lý yêu cầu đóng/xóa tài khoản.

Địa chỉ Wallet lưu đầy đủ ở backend; giao diện hiển thị dạng rút gọn. Khi nhấn vào địa chỉ rút gọn, hệ thống sao
chép địa chỉ đầy đủ; không cần nút Copy riêng.

5.2 Admin Center – giao diện quản trị
    Nhóm menu                                               Chức năng chính
                                                            Dashboard, tình trạng Worker/D1, lịch đồng bộ, queue,
## 1. Tổng quan hệ thống
                                                            cảnh báo, thống kê.
                                                            Hồ sơ Pi, trạng thái tài khoản, khóa/mở khóa, hỗ trợ, yêu
## 2. Quản lý thành viên
                                                            cầu xuất/xóa dữ liệu.
                                                            Tài nguyên ví, xác thực, trạng thái theo dõi, lịch sử, chia sẻ
## 3. Quản lý Wallet
                                                            tài nguyên, cấu hình đồng bộ.
## 4. Quản lý Node                                         Node, Agent, định danh, kết nối, trạng thái và cảnh báo.
                                                            FREE/BASIC/PREMIUM/VIP, giá, thời hạn, quyền lợi, giới
## 5. Gói dịch vụ & quyền lợi
                                                            hạn, trạng thái bán.
                                                            Đơn hàng, thanh toán Pi, đối soát, giao dịch chờ, yêu cầu
## 6. Giao dịch & thanh toán
                                                            hoàn tiền.
                                                            Mã giới thiệu, điều kiện thưởng, sổ điểm, đổi điểm, chống
## 7. Giới thiệu & điểm thưởng
                                                            gian lận.
## 8. Thông báo & báo cáo                                  Telegram Bot, mẫu, Push, lịch gửi, báo cáo và lịch sử gửi.
                                                            Pi Ad Network, xác minh lượt xem, API đối tác, khóa API
## 9. Quảng cáo & đối tác
                                                            và Webhook.
<PARSED TEXT FOR PAGE: 4 / 19>

                                                               Phát hiện bất thường, đóng băng phạm vi ảnh hưởng, phê
## 10. Sự cố & khôi phục tự động
                                                               duyệt và khôi phục.
                                                               Nhân sự, phân quyền, audit log, dữ liệu cá nhân, lưu trữ và
## 11. Bảo mật & tuân thủ pháp luật
                                                               xóa dữ liệu.
                                                               Pi Auth, API, D1, lịch chạy, giới hạn, ngôn ngữ, múi giờ,
## 12. Cấu hình hệ thống
                                                               sao lưu/khôi phục.

**Quy tắc chế độ bảo trì (`maintenance_mode`):** Khi bật, hệ thống chặn đăng nhập mới và mọi API nghiệp vụ của Member/Staff. Owner và Admin vẫn được đăng nhập và sử dụng Admin Center, bao gồm quyền xem/thay đổi cấu hình để tắt bảo trì. Quyền RBAC thông thường của Admin vẫn được áp dụng; chế độ bảo trì không tự cấp thêm quyền. `/api/auth/me` vẫn hoạt động để giao diện nhận diện vai trò. Phiên Member/Staff không bị thu hồi; quyền truy cập được khôi phục sau khi tắt bảo trì. Tác vụ nền/Cron, Telegram/Web Push, health check công khai và cổng ADMIN_KEY chuyển tiếp không bị dừng bởi cờ này.


Admin Center cần tìm kiếm menu, thu gọn nhóm, thông báo quản trị, hướng dẫn ngay tại trang và lịch sử thao
tác. Những module chưa triển khai phải ghi rõ “Chưa triển khai” hoặc “Đang phát triển”, không mô phỏng như đã
hoạt động.

5.3 Staff Center – giao diện nhân viên
Staff Center là giao diện làm việc riêng, không phải bản sao Admin Center. Nhân viên chỉ nhìn thấy và thao tác
trong phạm vi quyền được backend cấp.

    Nhóm menu                                                  Chức năng chính
                                                               Việc mới, đang xử lý, hoàn thành, quá hạn và công việc
## 1. Tổng quan công việc
                                                               được giao.
                                                               Tra cứu giới hạn, xem thông tin được phép, tiếp nhận yêu
## 2. Hỗ trợ thành viên
                                                               cầu.
## 3. Hỗ trợ Wallet                                           Kiểm tra trạng thái ví, lịch sử đồng bộ, lỗi truy vấn.
## 4. Hỗ trợ Node                                             Kiểm tra kết nối, trạng thái, nhật ký và lỗi kỹ thuật.
## 5. Phiếu hỗ trợ                                            Nhận việc, phân loại, phản hồi, chuyển cấp và đóng ticket.
                                                               Tra cứu đơn hàng, tạo yêu cầu đối soát/hoàn tiền; không tự
## 6. Hỗ trợ giao dịch
                                                               phê duyệt nếu không được cấp quyền.
## 7. Thông báo & nội dung                                    Thông báo nội bộ và nội dung được phân công.
## 8. Trung tâm hướng dẫn                                     Quy trình, hướng dẫn lỗi, FAQ, đào tạo.
## 9. Hồ sơ nhân viên                                         Thông tin tài khoản, vai trò, quyền hạn và lịch sử công việc.


Trang đầu Staff Center là bảng công việc. Các số liệu hiển thị phải lấy từ dữ liệu thật; bản demo phải gắn nhãn
minh họa. Nhân viên có thể nhận việc, cập nhật tiến độ, trao đổi nội bộ, chuyển cấp và hoàn thành nhiệm vụ
theo quyền.

Vai trò gợi ý: hỗ trợ khách hàng, kỹ thuật Wallet, kỹ thuật Node, kế toán, kiểm duyệt, quản lý nhóm. Một nhân
viên có thể có nhiều vai trò; quyền nhỏ lẻ có thể cấp riêng. Không có quyền tự nâng cấp quyền hoặc xem dữ
liệu ngoài phạm vi được giao.

5.4 Hướng dẫn sử dụng tích hợp
Mỗi trang Member/Staff/Admin cần có mẫu hướng dẫn nhất quán, phù hợp vai trò:

-      Mục đích và phạm vi tính năng.
-      Hướng dẫn từng bước và giải thích từng trường dữ liệu.
-      Ví dụ thực tế, ảnh chụp màn hình hoặc video khi hữu ích.
-      Cảnh báo rủi ro và quyền cần có trước khi thao tác.
-      Lỗi thường gặp, nguyên nhân và cách khắc phục.
-      Lịch sử thay đổi hướng dẫn và phiên bản tương ứng với phiên bản tính năng.
-      Tìm kiếm tài liệu và hướng dẫn lần đầu khi mở tính năng.
## 6. Phân quyền và quản trị nhân sự
-      Owner quản lý tối cao; Admin được cấp quyền quản trị theo phạm vi.
-      Nhân viên có tài khoản Pi riêng; Owner/Admin cấp vai trò và quyền chi tiết.


<PARSED TEXT FOR PAGE: 5 / 19>

-     Không cho phép tự cấp quyền, tự phê duyệt thao tác của chính mình nếu cần nguyên tắc phân tách nhiệm
      vụ.
-     Quyền cần chia theo hành động: xem, tạo, sửa, giao việc, phê duyệt, xuất dữ liệu, khóa, xóa.
-     Phạm vi dữ liệu có thể theo ticket, nhóm, thành viên, tài nguyên hoặc chức năng.
-     Tác vụ nhạy cảm cần xác thực tăng cường, phê duyệt kép khi phù hợp và audit log.
-     Hỗ trợ từ xa chỉ theo từng phiên có sự đồng ý rõ ràng của thành viên, giới hạn phạm vi/thời lượng và có thể
      thu hồi.
## 7. Wallet Monitor
-     Theo dõi số dư PI, token, lockup, staking, claimable và lịch sử theo dữ liệu thực tế mà nguồn cung cấp.
-     Định danh token bằng asset ID, không chỉ ticker.
-     Không tự động claim, unstake, thay đổi lockup hoặc thực hiện giao dịch trên ví.
-     Hỗ trợ lịch sử toàn phần hoặc một phần theo quyền lợi/gói và khả năng nguồn dữ liệu.
-     Phân biệt rõ “đầy đủ trong giới hạn truy vấn” với “đã tải toàn bộ lịch sử có thể truy cập”.
-     Chuyển partial sang full phải tải phần còn thiếu; chuyển full sang partial không xóa lịch sử đã lưu.
-     Lỗi API tạm thời không đồng nghĩa địa chỉ ví không hợp lệ; giữ dữ liệu cũ và ghi trạng thái không khả dụng.
## 8. Node Monitor — HOÃN GIAI ĐOẠN NODE
-     Theo dõi trạng thái, kết nối mạng, đồng bộ blockchain và các chỉ số CPU/RAM/disk/Docker nếu Agent hỗ
      trợ.
-     Agent có định danh xác thực ổn định, khóa riêng, cơ chế thu hồi và luân chuyển thông tin xác thực.
-     Không yêu cầu mở quyền truy cập từ xa thường trực; hỗ trợ kỹ thuật phải có chấp thuận rõ ràng.
-     Offline hoặc lỗi API không được tự động kết luận Node không hợp lệ.
## 9. Tài nguyên dùng chung và giới hạn
-     Dùng Shared Resource Registry nếu nguồn dữ liệu hỗ trợ: một Wallet/Node được quản lý như tài nguyên
      chung, nhiều thành viên có quan hệ đăng ký riêng.
-     Sự kiện được phát hiện một lần và phân phối cho thành viên đủ điều kiện.
-     Thành viên ngừng theo dõi chỉ xóa quan hệ của thành viên đó; không xóa tài nguyên nếu người khác còn
      đăng ký.
-     Nếu không còn người đăng ký, chuyển trạng thái inactive/orphan/pending cleanup; không xóa ngay.
-     Khi vượt giới hạn sau khi hạ gói, khóa tài nguyên vượt giới hạn theo chính sách đã công bố; không xóa dữ
      liệu.

                                                Wallet bổ sung tối                           Node bổ sung tối đa
    Gói                  Wallet gồm sẵn                               Node gồm sẵn
                                                đa (đề xuất)                                 (đề xuất)
    FREE                 2                      0                     0                      0
    BASIC                5                      5                     1                      1
    PREMIUM              20                     30                    3                      7
    VIP                  50                     150                   10                     40


Các con số trên là phương án đã thảo luận, chưa được chốt làm giá trị thương mại cuối cùng. Owner phải cấu
hình được giới hạn và chính sách. Không hard-code các giá trị này.


<PARSED TEXT FOR PAGE: 6 / 19>
## 10. Gói dịch vụ, quyền lợi và đăng ký
-   Các gói dự kiến: FREE, BASIC, PREMIUM, VIP. Giá và quyền lợi phải cấu hình động.
-   Tách trạng thái hiển thị/ẩn, làm mờ hoặc không cho mua, hiệu lực cấp quyền, và bật/tắt bán.
-   Ngừng bán không tự hủy quyền lợi của thành viên đã thanh toán; quyền lợi tiếp tục đến hết hạn theo điều
    khoản.
-   Không xóa vật lý gói đã có đăng ký; lưu snapshot phiên bản gói tại thời điểm mua.
-   Gia hạn cùng gói khi còn hạn có thể cộng nối thời gian vào ngày hết hạn; nếu đã hết hạn thì tính từ ngày
    kích hoạt.
-   Nâng cấp có thể quy đổi giá trị thời gian còn lại thành số ngày tương đương của gói mới theo chính sách
    công khai.
-   Trước khi xác nhận nâng cấp phải hiển thị gói hiện tại, ngày hết hạn, giá trị còn lại, giá mới, số ngày quy
    đổi, thời hạn mới và số Pi/điểm phải trả.
-   Thao tác thất bại hoặc bị hủy không được làm mất quyền lợi cũ; mọi quy đổi phải idempotent và có audit.

Chính sách giá, thời hạn, giới hạn cộng dồn, làm tròn, cặp nâng cấp và thời điểm áp dụng do Owner cấu hình.
Thay đổi mẫu gói không tự động cắt giảm quyền lợi đã kích hoạt.
## 11. Mua bổ sung Wallet/Node
-   Cho phép mua bổ sung riêng thay vì bắt buộc nâng cấp gói, trong hạn mức từng gói.
-   Có thể bán theo đơn vị hoặc gói số lượng; hiển thị rõ số lượng, giá và thời hạn.
-   Quyền bổ sung gắn với thời hạn gói chính và hết hạn cùng gói chính theo chính sách đã thống nhất.
-   Giá có thể tính theo thời gian còn lại, ví dụ: giá tháng × số ngày còn lại / 30 × số lượng; đây là công thức đề
    xuất, cần cấu hình và công bố.
-   Khi gia hạn/nâng/hạ gói, bảo toàn giá trị đã thanh toán theo chính sách; cho thành viên xem trước và đồng ý
    trước khi chuyển đổi.
-   Khi gói chính hết hạn, quyền bổ sung tạm ngừng nhưng dữ liệu không bị xóa; xử lý giá trị/thời hạn còn lại
    theo chính sách công bố.
## 12. Giới thiệu và điểm thưởng
-   Mỗi tài khoản có mã giới thiệu riêng; mỗi người được giới thiệu chỉ có một người giới thiệu; cấm tự giới
    thiệu.
-   Điều kiện thưởng đã thảo luận: thành viên mới tích lũy 5 ngày hoạt động hợp lệ và hoàn thành 10 lượt xem
    quảng cáo được xác minh.
-   Khi đủ điều kiện: người giới thiệu nhận 1 điểm; thành viên mới nhận 5 điểm; mỗi lượt đủ điều kiện chỉ ghi
    nhận một lần.
-   Một ngày hoạt động chỉ ghi nhận tối đa một lần cho mỗi thành viên; phải định nghĩa hoạt động hợp lệ, không
    tính mở trang nhàn rỗi.
-   Lượt quảng cáo phải được xác minh server-side từ nguồn quảng cáo; không thưởng theo click/reload.
-   Điểm có sổ cái bất biến; không sửa số dư trực tiếp. Đổi điểm phải trừ đúng một lần và kích hoạt quyền lợi
    nguyên tử; nếu kích hoạt lỗi phải hoàn điểm.

Mức điểm đổi gói, thời hạn và điều kiện đều phải cấu hình động. Ví dụ 30 điểm đổi BASIC chỉ là phương án đã
nêu, chưa phải giá trị bất biến.
## 13. Thông báo, Telegram và báo cáo
-   Kênh: thông báo trong ứng dụng, Push và Telegram; thành viên chọn loại thông báo và kênh.

<PARSED TEXT FOR PAGE: 7 / 19>

-   Tắt thông báo không làm dừng đồng bộ Wallet/Node.
-   Hỗ trợ gửi tức thời, gom nhóm (mặc định đề xuất 5 phút, Owner cấu hình) và báo cáo tổng hợp hằng ngày.
-   Một Telegram Bot dùng chung; token chỉ lưu phía máy chủ. Thành viên liên kết Chat ID bằng mã một lần,
    thời hạn ngắn và có giới hạn thử.
-   Template Designer có phiên bản, xem trước, gửi thử, rollback, biến được allowlist và escape an toàn.
-   Thành viên có thể thiết kế lịch báo cáo, tài nguyên, kênh, định dạng. Báo cáo cũ lưu snapshot.
-   Queue gửi có retry/backoff, dead-letter queue, chống gửi trùng và không bắn dồn thông báo sau khi hệ
    thống phục hồi.
## 14. Thanh toán Pi và hoàn tiền
-   Dùng Pi SDK và Pi Platform API chính thức; Testnet trước, Mainnet chỉ sau khi đáp ứng quy trình/phê duyệt
    của Pi.
-   Luồng: chọn gói → hiển thị điều khoản/giá → SDK tạo payment → backend approve → người dùng ký →
    backend complete/verify → chỉ kích hoạt khi xác minh thành công.
-   Lưu PaymentID, TxID, order ID, idempotency key và trạng thái đối soát; có xử lý pending/retry/recovery.
-   Không tuyên bố đã được Pi phê duyệt Mainnet nếu chưa có xác nhận thực tế.
-   Không giả định Pi Platform có API hoàn tiền tự động. Chỉ thực hiện qua cơ chế chính thức được hỗ trợ; nếu
    không có, tạo hồ sơ hoàn tiền thủ công và theo dõi đến khi xác minh.
-   Trước hoàn tiền: xác minh giao dịch gốc, người nhận, số tiền, PaymentID/TxID, số tiền đủ điều kiện, địa chỉ
    hoàn, trạng thái hoàn trước đó và phê duyệt.
-   Không đánh dấu hoàn tất chỉ vì cập nhật database; chỉ hoàn tất khi giao dịch hoàn thực tế được xác minh.
    Không retry mù khi trạng thái giao dịch chưa rõ.
## 15. Quảng cáo
-   Ưu tiên Pi Ad Network chính thức nếu được chấp thuận và khả dụng.
-   Không cam kết quyền truy cập hoặc doanh thu quảng cáo trước khi có phê duyệt.
-   Rewarded Ad phải xác minh server-side theo adId và trạng thái cấp thưởng hợp lệ; mỗi adId chỉ thưởng một
    lần.
-   Điểm thưởng quảng cáo tách biệt với quyền lợi đã mua bằng Pi; có cơ chế chống gian lận.
## 16. Incident Management & Automatic Recovery
Đây là module độc lập để phòng ngừa, phát hiện, khoanh vùng và khôi phục sự cố trước/sau khi phát hành thay
đổi hoặc giao dịch.

-   Trước phát hành: kiểm tra giá, thời hạn, quyền lợi, giới hạn; so sánh phiên bản; mô phỏng ảnh hưởng; cảnh
    báo, yêu cầu phê duyệt hoặc từ chối.
-   Sau sự cố: đóng băng đúng phạm vi sản phẩm/giao dịch bị ảnh hưởng; xác định thành viên và giao dịch liên
    quan; đối soát thanh toán/quyền lợi; tính tác động; tạo phương án và theo dõi xử lý.
-   Mức độ: thấp (tự sửa an toàn), trung bình (chặn lan rộng và báo Owner), cao (đóng băng phạm vi liên quan,
    chờ duyệt), nghiêm trọng (có thể dừng thương mại theo ngưỡng Owner cấu hình).
-   Phân biệt giao dịch chưa thanh toán, đã thanh toán chưa kích hoạt, đã thanh toán đã kích hoạt và nghi ngờ
    gian lận.
-   Không tự động tước quyền lợi đã thanh toán do lỗi cấu hình. Chuyển đổi/hoàn tiền/khôi phục phải theo
    chính sách, có phê duyệt và/hoặc sự đồng ý thành viên.
-   Mỗi hành động idempotent; giữ bằng chứng, nhật ký và trạng thái; retry an toàn; không xóa dữ liệu để xử lý
    sự cố.


<PARSED TEXT FOR PAGE: 8 / 19>

Admin Incident Center cần có danh sách sự cố, giao dịch/thành viên bị ảnh hưởng, hàng đợi phê duyệt, yêu cầu
hoàn tiền, phương án chuyển đổi/khôi phục, tác động và nhật ký.
## 17. Bảo vệ dữ liệu cá nhân và tuân thủ pháp luật
Tuân thủ pháp luật là yêu cầu kiến trúc bắt buộc, không phải tùy chọn có thể tắt trong Admin. Tại thời điểm tài
liệu này được cập nhật, cần đối chiếu Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị định
356/2025/NĐ-CP có hiệu lực từ 01/01/2026 cùng các quy định liên quan.

-   Thu thập tối thiểu dữ liệu cần thiết: Pi UID, tên hiển thị, trạng thái tài khoản, gói/đăng ký, quan hệ
    Wallet/Node, bằng chứng giao dịch, quyền lợi/điểm, tùy chọn thông báo, hỗ trợ và bảo mật.
-   Tách dữ liệu cá nhân khỏi dữ liệu vận hành, tài nguyên dùng chung và hồ sơ giao dịch/kế toán.
-   Mỗi mục dữ liệu phải có mục đích, căn cứ xử lý, thời hạn lưu trữ và chủ thể chịu trách nhiệm.
-   Quy trình yêu cầu quyền dữ liệu phải xác minh danh tính, ghi nhận thời điểm/nội dung, phân loại yêu cầu,
    thời hạn phản hồi/thực hiện và ngoại lệ pháp lý.
-   Yêu cầu xóa hợp lệ không bị trì hoãn chỉ vì chính sách ân hạn tài khoản 30 ngày. Ân hạn khôi phục tài
    khoản và yêu cầu xóa dữ liệu theo luật là hai quy trình khác nhau.
-   Khi xóa tài khoản, dừng hoạt động/marketing, thu hồi phiên, xử lý quan hệ Wallet/Node; không xóa tài
    nguyên chung nếu còn thành viên khác sử dụng.
-   Chỉ giữ lại dữ liệu thực sự phải lưu theo nghĩa vụ pháp lý hoặc căn cứ hợp lệ; thông báo cho người dùng dữ
    liệu nào được giữ, lý do và thời hạn.
-   Xóa/anonymize an toàn dữ liệu không còn mục đích; xử lý bản sao lưu và bên xử lý dữ liệu theo quy trình.
-   Có trung tâm Data Privacy & Retention Compliance theo dõi yêu cầu, hạn xử lý, căn cứ giữ lại, xác nhận
    bên xử lý, backup, nhật ký xóa và cập nhật pháp luật.

Các mốc thời hạn xử lý yêu cầu theo quy định cần được pháp chế rà soát và cấu hình chính xác theo từng loại
yêu cầu. Nghị định 356/2025/NĐ-CP quy định các mốc riêng cho yêu cầu xóa và các yêu cầu khác; không áp
dụng một thời hạn chung cho mọi trường hợp.

Trước khi phát hành thương mại, cần luật sư/chuyên gia pháp lý rà soát thông báo quyền riêng tư, điều khoản,
thỏa thuận xử lý dữ liệu, chuyển dữ liệu xuyên biên giới, hồ sơ đánh giá tác động và nghĩa vụ tổ chức. Tài liệu
này là đặc tả sản phẩm, không thay thế tư vấn pháp lý.
## 18. Sao lưu, khôi phục, nhật ký và vận hành
-   Sao lưu D1 và cấu hình theo lịch; kiểm tra khả năng khôi phục định kỳ.
-   Có quy trình backup/restore, migration, rollback và nhật ký người thực hiện.
-   Ghi audit log cho hành động quản trị, thay đổi quyền, giao dịch, dữ liệu cá nhân và thao tác nhạy cảm.
-   Không cho phép nhân viên xóa log bảo mật; log phải có quyền truy cập và thời hạn lưu phù hợp.
-   Theo dõi health check Worker, API, D1, queue, scheduler, nguồn dữ liệu và dung lượng.
-   Retry exponential backoff; phân loại lỗi tạm thời/vĩnh viễn; idempotency và chống starvation trong queue.
-   Không xóa lịch sử Wallet/Node chỉ để tiết kiệm dung lượng; cần chính sách lưu trữ minh bạch.
## 19. Báo cáo và phân tích
-   Thống kê thành viên, gói, đăng ký, gia hạn, giao dịch, quảng cáo, tài nguyên, chi phí và hiệu quả vận hành.
-   Tách rõ Pi đã nhận, Pi đang chờ, giao dịch lỗi, điểm thưởng và nghĩa vụ hoàn tiền.
-   Xuất PDF/XLSX/CSV; báo cáo theo Wallet/Node, khoảng thời gian và múi giờ.
-   Có báo cáo hiệu suất nhân viên: số ticket, thời gian phản hồi, tỷ lệ giải quyết, công việc quá hạn; không
    dùng số liệu thiếu ngữ cảnh để đánh giá tự động.

<PARSED TEXT FOR PAGE: 9 / 19>
## 20. API đối tác, Webhook và tích hợp
-      Developer/Partner API có sandbox, API key, scope, rate limit, thời hạn và khả năng thu hồi.
-      Webhook ký số, HTTPS, retry, idempotency và nhật ký gửi/nhận.
-      Không để secret trong frontend; hỗ trợ luân chuyển khóa và cảnh báo sử dụng bất thường.
## 21. Các nguyên tắc UX/UI
-      Giao diện tiếng Việt mặc định, hỗ trợ tiếng Anh; chọn múi giờ theo người dùng.
-      Thiết kế responsive, tối ưu Pi Browser và màn hình điện thoại.
-      Menu rõ ràng theo vai trò; Member, Staff và Admin có điều hướng riêng.
-      Có trạng thái loading/empty/error/success rõ ràng; không hiển thị số liệu giả như dữ liệu thật.
-      Mỗi thao tác nguy hiểm có giải thích tác động, xác nhận và nhật ký.
-      Có tìm kiếm, bộ lọc, phân trang, trạng thái và hướng dẫn ngữ cảnh.
-      Khả năng truy cập: tương phản, kích thước chữ, vùng chạm và thông báo lỗi dễ hiểu.
## 22. Lộ trình triển khai đề xuất
    Giai đoạn                             Phạm vi                                   Điều kiện hoàn thành
                                          Kiểm tra Worker API, Dashboard, D1        Có sơ đồ hiện trạng, rủi ro và kế
## 0. Rà soát nền tảng
                                          schema, secrets, logs, backup.            hoạch migration.
                                          Pi Auth, member profile, session,         Xác thực và kiểm tra quyền phía
## 1. Nền tảng tài khoản
                                          RBAC, audit log.                          server.
                                          Đăng ký ví, registry, sync, lịch sử,      Dữ liệu có nguồn, trạng thái chính xác,
## 2. Wallet Monitor
                                          trạng thái và giới hạn.                   không trùng.
                                          Member Center, Staff Center, Admin        Điều hướng theo vai trò, responsive,
## 3. Ba trung tâm giao diện
                                          Center; menu và hướng dẫn.                không lộ chức năng chưa có.
                                          Plans, entitlements, subscription, add-   Giao dịch/quyền lợi idempotent, có
## 4. Gói và thương mại
                                          on, referral/points.                      snapshot và audit.
                                          Notification Center, Telegram, ticket,    Retry, chống trùng, quyền truy cập
## 5. Thông báo và hỗ trợ
                                          report designer.                          đúng.
                                          Agent, registry, trạng thái, metrics,
## 6. Node Monitor                                                                 Agent xác thực và có kiểm soát quyền.
                                          cảnh báo.
                                          Pi SDK/API, đối soát, refund case,        Testnet kiểm thử; chỉ bật Mainnet/ads
## 7. Thanh toán/quảng cáo
                                          rewarded ads.                             khi được phép.
                                          Incident Center, privacy lifecycle,       Kiểm thử kịch bản và pháp chế rà
## 8. Sự cố và tuân thủ
                                          retention, recovery.                      soát.
                                          Load/security tests, backup restore,      Đạt tiêu chí nghiệm thu và có kế
## 9. Phát hành
                                          monitoring, rollback.                     hoạch vận hành.
## 23. Tiêu chí nghiệm thu tối thiểu
-      Không có quyền truy cập chéo giữa các thành viên.
-      Staff không thể vượt quyền bằng cách gọi trực tiếp API.
-      Không lưu hoặc hiển thị passphrase/private key/secret.
-      Không kích hoạt quyền lợi trước khi thanh toán được xác minh.
-      Không xử lý trùng giao dịch, điểm thưởng, sự kiện hoặc thông báo.
-      Không xóa dữ liệu lịch sử khi khóa tài nguyên hoặc hạ gói.
-      Yêu cầu dữ liệu cá nhân có trạng thái, thời hạn, căn cứ và nhật ký.
-      Có thể phục hồi dữ liệu từ bản sao lưu đã kiểm thử.
-      Mọi module chưa triển khai được đánh dấu minh bạch.
-      Có tài liệu hướng dẫn theo từng vai trò và từng tính năng.


<PARSED TEXT FOR PAGE: 10 / 19>
## 24. Các nội dung còn cần chốt trước thương mại
-   Giá Pi, thời hạn, giới hạn cuối cùng của từng gói và giá mua bổ sung.
-   Chính sách BASIC có thời hạn; FREE vĩnh viễn hay có điều kiện.
-   Mức đổi điểm, cách tính ngày hoạt động và múi giờ ghi nhận.
-   Tần suất đồng bộ, độ sâu lịch sử và quota theo gói.
-   Chính sách chuyển đổi khi nâng/hạ gói và giới hạn cộng dồn.
-   Phạm vi quyền chi tiết cho từng vai trò nhân viên và quy trình phê duyệt.
-   Nhà cung cấp lưu trữ/tệp, thời hạn backup và chính sách xóa.
-   Điều khoản thương mại, quyền riêng tư, xử lý dữ liệu và quy trình hoàn tiền được pháp chế rà soát.
-   Tình trạng phê duyệt thực tế của Pi Platform, Pi Ad Network và khả năng API tại thời điểm tích hợp.
## 25. Ghi chú quan trọng
Đặc tả này tổng hợp định hướng và các quyết định đã trao đổi đến ngày 11/12/2026. Nó không chứng minh tính
năng đã được lập trình, triển khai, kiểm thử hoặc được Pi Network phê duyệt. Khi bắt đầu xây dựng, cần kiểm
tra mã nguồn và cấu trúc D1 hiện tại, lập kế hoạch migration an toàn, rồi triển khai theo từng giai đoạn.

Các yêu cầu pháp luật là ràng buộc bắt buộc. Không được dùng cấu hình Admin để vô hiệu hóa quyền dữ liệu
cá nhân hoặc nghĩa vụ pháp lý. Các chính sách giá/quyền lợi chưa chốt phải để ở trạng thái cấu hình chờ xác
nhận.


<PARSED TEXT FOR PAGE: 11 / 19>


PHỤ LỤC BỔ SUNG – PHIÊN BẢN 1.3
Ngày cập nhật: 11/12/2026. Phụ lục này mở rộng đặc tả v1.2 bằng các yêu cầu vận hành, bảo mật, kiểm soát
chất lượng và quản lý dịch vụ. Các hạng mục vẫn là yêu cầu thiết kế, không khẳng định đã được triển khai.
## 26. Trung tâm trạng thái dịch vụ (Service Status Center)
-   Có trang trạng thái tổng quan cho Member, Staff và Admin với mức thông tin khác nhau.
-   Theo dõi riêng trạng thái Pi Authentication, API, Wallet Sync, Node Agent, thông báo, Telegram, thanh toán,
    D1 và các dịch vụ nền.
-   Phân biệt trạng thái đang hoạt động, suy giảm, gián đoạn, bảo trì theo kế hoạch và chưa khả dụng.
-   Thông báo bảo trì cần có thời gian dự kiến, phạm vi ảnh hưởng, cập nhật tiến độ và thông báo khi khôi
    phục.
-   Không công bố thông tin nội bộ nhạy cảm, địa chỉ hạ tầng hoặc chi tiết có thể hỗ trợ tấn công.
-   Lưu lịch sử sự cố và thời gian gián đoạn để phục vụ báo cáo độ tin cậy.
## 27. Quản lý công việc và bàn giao nhân viên
-   Ticket/công việc có mã duy nhất, người phụ trách, nhóm, mức ưu tiên, hạn xử lý, trạng thái và lịch sử trao
    đổi.
-   Hỗ trợ phân công, nhận việc, chuyển người xử lý, chuyển cấp, tạm dừng có lý do và đóng việc.
-   Có quy trình bàn giao ca: việc đang mở, việc sắp quá hạn, sự cố đang theo dõi và ghi chú bàn giao.
-   Định nghĩa SLA theo loại yêu cầu và mức ưu tiên; thời gian chờ người dùng hoặc bên thứ ba phải được
    phân biệt với thời gian xử lý nội bộ.
-   Đánh giá hiệu suất dựa trên nhiều chỉ số và bối cảnh; không tự động kỷ luật hoặc kết luận chất lượng chỉ từ
    một chỉ số.
-   Nhân viên chỉ được xem ticket và dữ liệu trong phạm vi được phân công hoặc quyền được cấp.
## 28. Trung tâm chống gian lận và quản trị rủi ro
-   Theo dõi dấu hiệu bất thường trong đăng ký, đăng nhập, giới thiệu, tích điểm, quảng cáo, thanh toán, hoàn
    tiền và sử dụng API.
-   Có điểm/rủi ro và quy tắc phát hiện có thể cấu hình, nhưng quyết định ảnh hưởng quyền lợi cần quy trình
    kiểm tra và khiếu nại phù hợp.
-   Phát hiện trùng lặp adId, giới thiệu vòng tròn, tự giới thiệu, tạo nhiều tài khoản bất thường, lặp yêu cầu và
    hành vi tự động hóa đáng ngờ.
-   Không kết luận gian lận chỉ dựa trên một tín hiệu như IP dùng chung hoặc thiết bị dùng chung; cần kết hợp
    ngữ cảnh và bằng chứng.
-   Hành động có mức độ: ghi nhận, yêu cầu xác minh bổ sung, giới hạn tạm thời, chuyển kiểm duyệt hoặc
    khóa theo thẩm quyền.
-   Mọi hạn chế phải có lý do, thời điểm, người/quy tắc thực hiện, bằng chứng và quy trình xem xét lại.
-   Không lưu fingerprint hoặc dữ liệu theo dõi vượt quá mức cần thiết và căn cứ pháp lý.
## 29. Trung tâm kiểm soát chi phí và hạn mức hạ tầng
-   Theo dõi mức sử dụng Workers requests, CPU/duration, D1 reads/writes/storage, lưu trữ, băng thông và
    dịch vụ Cloudflare liên quan khi có số liệu khả dụng.
-   Hiển thị số liệu theo ngày/tháng, xu hướng, mức dự kiến và ngưỡng cảnh báo.
-   Cấu hình cảnh báo khi gần chạm quota hoặc có mức tăng đột biến.

<PARSED TEXT FOR PAGE: 12 / 19>

-   Phân tích chi phí theo module hoặc loại tác vụ khi dữ liệu đo lường cho phép; không phân bổ chi phí ước
    tính như hóa đơn thực tế.
-   Có giới hạn an toàn cho tác vụ nặng, đồng bộ lịch sử sâu, xuất báo cáo và API đối tác.
-   Không tự động xóa dữ liệu lịch sử hoặc tắt quyền lợi đã thanh toán chỉ để giảm chi phí; ưu tiên cảnh báo,
    điều tiết tác vụ và phê duyệt.
## 30. Quản lý phiên đăng nhập và bảo mật tài khoản
-   Cho phép người dùng xem các phiên đang hoạt động và thu hồi phiên không còn sử dụng nếu Pi
    Authentication và kiến trúc session hỗ trợ.
-   Có thời hạn phiên, chính sách hết hạn, thu hồi token/session và xử lý đăng xuất toàn bộ thiết bị.
-   Phát hiện đăng nhập bất thường theo tín hiệu phù hợp; tránh thu thập quá mức dữ liệu thiết bị.
-   Các hành động nhạy cảm có thể yêu cầu xác thực lại hoặc bước xác nhận tăng cường.
-   Không lưu access token lâu hơn mức cần thiết; bảo vệ token bằng cơ chế phía máy chủ và không ghi token
    vào log.
## 31. Quản lý phiên bản, phát hành và Feature Flags
-   Quản lý phiên bản API, database schema, frontend và tài liệu hướng dẫn.
-   Có feature flags để bật/tắt tính năng theo môi trường, nhóm thử nghiệm hoặc tỷ lệ người dùng khi phù hợp.
-   Tách cấu hình thử nghiệm khỏi production; không để dữ liệu test trộn với dữ liệu thật.
-   Phát hành theo từng bước, có health check và tiêu chí tự dừng khi lỗi vượt ngưỡng.
-   Có rollback ứng dụng và migration tương thích; rollback không được làm mất giao dịch hoặc dữ liệu đã ghi
    nhận hợp lệ.
-   Thay đổi tính năng ảnh hưởng quyền lợi thành viên phải có đánh giá tác động, thông báo và phê duyệt theo
    chính sách.
## 32. Cổng dữ liệu cá nhân: xem, xuất và kiểm tra tính toàn vẹn
-   Thành viên có thể gửi yêu cầu xem hoặc xuất dữ liệu cá nhân theo quy định và phạm vi dữ liệu được phép
    cung cấp.
-   Tệp xuất phải xác minh người yêu cầu, giới hạn thời gian tải, bảo vệ khi truyền và tự hết hạn.
-   Ghi nhận ai yêu cầu, thời điểm tạo, phạm vi dữ liệu, trạng thái hoàn thành và thời điểm hết hạn tệp.
-   Không đưa dữ liệu của thành viên khác, bí mật hệ thống hoặc dữ liệu bên thứ ba không được phép vào tệp
    xuất.
-   Có kiểm tra tính toàn vẹn dữ liệu, phát hiện bản ghi thiếu/trùng và đối chiếu tổng số giữa các bảng quan
    trọng.
-   Yêu cầu xuất dữ liệu và yêu cầu xóa dữ liệu là hai quy trình riêng; việc xuất không thay thế hoặc trì hoãn
    nghĩa vụ xử lý yêu cầu xóa.
## 33. Kế hoạch dự phòng thảm họa và mục tiêu khôi phục
-   Xác định RPO (mức mất dữ liệu tối đa chấp nhận được) và RTO (thời gian khôi phục mục tiêu) theo từng
    nhóm dịch vụ.
-   Có lịch sao lưu, lưu bản sao ở vị trí phù hợp, kiểm tra khả năng đọc và kiểm thử khôi phục định kỳ.
-   Có runbook cho mất Worker, lỗi migration, lỗi D1, lộ secret, hỏng queue, gián đoạn Pi API và sự cố nhà
    cung cấp.
-   Phân định người có quyền kích hoạt chế độ khẩn cấp, người phê duyệt và kênh thông báo.
-   Diễn tập khôi phục theo kịch bản; lưu kết quả, thời gian thực tế, vấn đề và hành động khắc phục.

<PARSED TEXT FOR PAGE: 13 / 19>

-   Không tuyên bố có khả năng khôi phục nếu chưa thử nghiệm thành công.
## 34. Quản lý điều khoản, thông báo và bằng chứng đồng ý
-   Quản lý phiên bản Điều khoản sử dụng, Chính sách quyền riêng tư, chính sách thanh toán, hoàn tiền,
    quảng cáo và quy định cộng đồng.
-   Lưu phiên bản tài liệu, thời điểm có hiệu lực, ngôn ngữ, nội dung hoặc mã băm nội dung và bằng chứng
    đồng ý phù hợp.
-   Khi thay đổi trọng yếu, thông báo rõ nội dung thay đổi và yêu cầu xác nhận lại nếu pháp luật/chính sách yêu
    cầu.
-   Không gộp sự đồng ý bắt buộc với đồng ý tùy chọn; không dùng giao diện gây nhầm lẫn hoặc ép đồng ý
    không cần thiết.
-   Cho phép người dùng xem lại tài liệu đã áp dụng cho tài khoản/giao dịch của họ.
-   Việc rút lại đồng ý và yêu cầu xóa phải được xử lý theo căn cứ pháp lý tương ứng; không giả định mọi hoạt
    động xử lý đều chỉ dựa trên consent.
## 35. Trung tâm kiểm thử, bảo đảm chất lượng và nghiệm thu
-   Có bộ kiểm thử đơn vị, tích hợp, API, phân quyền, giao dịch, đồng bộ, thông báo và xử lý lỗi.
-   Kiểm thử tenant isolation: thành viên A không thể đọc/sửa dữ liệu thành viên B bằng UI hoặc gọi API trực
    tiếp.
-   Kiểm thử idempotency và retry cho thanh toán, điểm thưởng, sự kiện, thông báo, webhook và hoàn tiền.
-   Kiểm thử bảo mật: xác thực, phân quyền, rate limiting, injection, lộ secret, cấu hình CORS, upload và
    session.
-   Kiểm thử tải và giới hạn tài nguyên; đo tác động của tác vụ đồng bộ sâu và báo cáo lớn.
-   Có checklist nghiệm thu theo vai trò và theo module; lưu kết quả, lỗi còn tồn tại và người chấp nhận rủi ro.
-   Không phát hành tính năng thanh toán/hoàn tiền/điểm thưởng nếu các kịch bản lỗi, retry và đối soát chưa
    đạt.
## 36. Quy tắc ưu tiên bổ sung khi triển khai
-   Bảo mật, quyền riêng tư, phân quyền và audit phải được xây dựng từ nền tảng, không để đến giai đoạn
    cuối.
-   Service Status, cost monitoring, backup/restore và observability cần có trước khi mở rộng số lượng thành
    viên.
-   Staff task management và SLA nên triển khai trước khi đội ngũ hỗ trợ tăng quy mô.
-   Fraud/risk rules cần có kiểm duyệt thủ công, bằng chứng và cơ chế khiếu nại; tránh tự động khóa nhầm.
-   Feature flags và release/rollback phải đi cùng quy trình Dev/Staging/Production.
-   Mọi chỉ số chi phí, trạng thái dịch vụ và hiệu suất phải phân biệt số liệu thực, số liệu ước tính và dữ liệu
    minh họa.


<PARSED TEXT FOR PAGE: 14 / 19>


                      1.4

## 37. Kiến trúc đa máy chủ, nhân bản triển khai và liên thông dữ liệu — HOÃN GIAI ĐOẠN NODE
Trạng thái: Đã thống nhất yêu cầu thiết kế. Nội dung này là đặc tả định hướng, chưa
phải xác nhận rằng các chức năng đã được triển khai.
### 37.1. Mục tiêu và mô hình vận hành
Pi Monitor được thiết kế theo mô hình Multi-Server, Single Platform, Shared Data: nhiều máy chủ xử lý cùng
phục vụ một nền tảng thống nhất; thành viên dùng chung tài khoản, quyền lợi và dữ liệu logic. Khi cần mở rộng,
Owner có thể nhân bản mã nguồn và thiết lập triển khai sang máy chủ/cụm xử lý mới mà không phải di chuyển
toàn bộ hệ thống hiện hữu.

Các máy chủ mới tham gia cùng một hệ thống, không tạo ra các “bản Pi Monitor độc lập” có dữ liệu thành viên
tách rời. Người dùng không cần biết Wallet/Node đang được máy chủ nào xử lý.
### 37.2. Nhân bản mã nguồn và cấu hình máy chủ
-   Cho phép Owner tạo máy chủ/cụm xử lý mới từ một bản phát hành đã được kiểm thử: API Worker,
    Dashboard/static assets và các dịch vụ/phân hệ được phép triển khai.
-   Đóng gói phiên bản mã nguồn, schema/migration, cấu hình không bí mật, feature flags và manifest phụ
    thuộc; ghi nhận mã phiên bản và checksum để xác minh bản triển khai.
-   Máy chủ mới phải có Server ID duy nhất, môi trường (Dev/Staging/Production), trạng thái đăng ký và thông
    tin sức khỏe riêng.
-   Không sao chép nguyên trạng secret, API token, khóa ký, ADMIN_KEY hoặc thông tin xác thực. Secret phải
    được cấp riêng qua cơ chế secret management an toàn; không hiển thị lại cho Dashboard hoặc ghi vào log.
-   Triển khai mới ở trạng thái Standby/Unassigned trước; chạy health check, kiểm tra kết nối dữ liệu, quyền
    truy cập, phiên bản schema và bài kiểm tra chống ghi trùng rồi mới cho phép nhận việc.
-   Hỗ trợ nâng cấp theo đợt, canary/staged rollout, rollback mã nguồn và cấu hình về phiên bản tương thích
    trước đó.
### 37.3. Lớp dữ liệu dùng chung và nguyên tắc liên thông
-   Tất cả máy chủ truy cập một lớp dữ liệu dùng chung có thẩm quyền (authoritative data layer) thông qua
    API/dịch vụ dữ liệu được kiểm soát; không tự ý tạo bản dữ liệu độc lập rồi đồng bộ hai chiều không kiểm
    soát.
-   Dữ liệu logic dùng chung gồm tài khoản/Pi UID, gói và quyền lợi, đăng ký dịch vụ, Wallet/Node registry,
    quan hệ thành viên–tài nguyên, trạng thái đồng bộ, lịch sử, giao dịch, điểm thưởng, thông báo, audit và các
    dữ liệu liên quan.
-   Có thể triển khai lớp dữ liệu trên một cơ sở dữ liệu dùng chung hoặc phân vùng/shard theo nhu cầu mở
    rộng; dù triển khai vật lý theo cách nào vẫn phải có định danh toàn cục, quy tắc ghi có thẩm quyền và giao
    dịch nhất quán.
-   Không coi mỗi máy chủ xử lý là một bản sao dữ liệu chủ. Cache hoặc bản đọc phụ (nếu có) chỉ là bản phục
    vụ hiệu năng, phải có chính sách hết hạn/đối soát và không được tự trở thành nguồn dữ liệu chuẩn.
-   Mọi thay đổi dữ liệu quan trọng phải có nguồn phát sinh, thời điểm, phiên bản và audit; API phải xác thực
    máy chủ, giới hạn quyền theo scope và giới hạn tốc độ.

<PARSED TEXT FOR PAGE: 15 / 19>
### 37.4. Định danh toàn cục và chống trùng
-   Wallet được chuẩn hóa địa chỉ và định danh duy nhất toàn hệ thống; Node dùng định danh ổn định đã xác
    thực. Nhiều thành viên có thể đăng ký theo dõi cùng một tài nguyên nhưng chỉ tham chiếu đến một tài
    nguyên chung khi nguồn dữ liệu cho phép.
-   Các sự kiện, giao dịch, lần đồng bộ, thông báo, webhook và tác vụ phải có khóa idempotency/unique key
    phù hợp; ràng buộc duy nhất phải được thực thi ở lớp dữ liệu, không chỉ ở giao diện.
-   Khi hai máy chủ đồng thời nhận cùng yêu cầu, lớp dữ liệu phải chọn một thao tác hợp lệ; yêu cầu còn lại
    nhận kết quả đã xử lý hoặc trạng thái đang xử lý, không tạo bản ghi/tác vụ trùng.
-   Có quy trình đối soát định kỳ phát hiện tài nguyên, sự kiện hoặc trạng thái bị lệch; xử lý bằng quy tắc xác
    định, lưu bằng chứng và không âm thầm ghi đè dữ liệu.
### 37.5. Phân công máy chủ phụ trách Wallet/Node
Mỗi Wallet/Node có một máy chủ phụ trách đồng bộ chính tại một thời điểm. Sau khi được phân công cho
Server A, các chu kỳ tiếp theo tiếp tục do Server A thực hiện; không luân phiên A/B/C ở từng chu kỳ. Máy chủ
phụ trách là chủ thể thực thi tác vụ, không phải nơi duy nhất lưu dữ liệu.

-   Khi tạo tài nguyên mới, bộ điều phối chọn máy chủ dựa trên sức khỏe, tải, năng lực, giới hạn tài nguyên,
    khu vực/độ trễ và chính sách Owner; ghi nhận assignment_id, server_id, thời điểm và lý do phân công.
-   Phân công ổn định (sticky assignment): giữ máy chủ hiện tại qua các chu kỳ đồng bộ để tận dụng
    cursor/checkpoint, cache và trạng thái xử lý, giảm tải lại lịch sử và API requests.
-   Mỗi quyền phụ trách có Lease/heartbeat với thời hạn; chỉ máy chủ giữ Lease hợp lệ mới được thực hiện tác
    vụ ghi cho tài nguyên đó. Gia hạn Lease có kiểm soát.
-   Khi Lease hết hạn hoặc máy chủ mất kết nối, bộ điều phối xác minh trạng thái trước khi cấp Lease mới. Có
    cơ chế fencing token/assignment version tăng dần để máy chủ cũ dù phục hồi cũng không thể ghi tiếp bằng
    quyền đã hết hiệu lực.
-   Chuyển giao chỉ xảy ra khi máy chủ lỗi/quá tải/bảo trì, Owner yêu cầu hoặc chính sách tự động được phê
    duyệt kích hoạt. Việc chuyển giao phải có log, lý do, máy chủ cũ/mới và checkpoint bàn giao.
-   Máy chủ tiếp nhận đọc trạng thái đồng bộ gần nhất từ lớp dữ liệu dùng chung, kiểm tra cursor/checkpoint và
    tiếp tục phần còn thiếu; chỉ tải lại lịch sử khi cần thiết hoặc khi nguồn dữ liệu không cho phép tiếp tục an
    toàn.
-   Khi máy chủ cũ phục hồi, không tự giành lại tài nguyên. Bộ điều phối chỉ phân công lại theo chính sách và
    sau khi bảo đảm không còn Lease hợp lệ ở máy chủ mới.
-   Áp dụng cùng nguyên tắc cho Wallet và Node; tác vụ Node có thể có thêm yêu cầu về Agent identity và xác
    thực riêng.
### 37.6. Phân phối tải và khả năng chịu lỗi
-   Bộ điều phối theo dõi số tài nguyên được giao, hàng đợi, độ trễ, tỷ lệ lỗi, CPU/request usage và giới hạn
    nền tảng có thể đo được.
-   Wallet/Node mới được phân bổ cho máy chủ phù hợp; tài nguyên đang hoạt động không bị chuyển qua lại
    liên tục. Có ngưỡng chống dao động (hysteresis/cooldown) trước khi tái cân bằng.
-   Khi máy chủ quá tải hoặc lỗi, tạm ngừng giao việc mới; ưu tiên chuyển giao có kiểm soát và tiếp tục từ
    checkpoint. Không tạo hai tiến trình đồng bộ đồng thời cho cùng tài nguyên.
-   Có hàng đợi trung tâm hoặc cơ chế điều phối tương đương, retry exponential backoff, dead-letter queue,
    phân loại lỗi tạm thời/vĩnh viễn và cơ chế chống starvation.
-   Mất kết nối với lớp dữ liệu dùng chung thì máy chủ phải ngừng các thao tác ghi không thể xác minh an toàn;
    không tự chuyển sang ghi dữ liệu cục bộ rồi tự hợp nhất sau.
### 37.7. Trung tâm quản lý đa máy chủ dành cho Owner/Admin
-   Danh sách Server ID, tên, môi trường, phiên bản mã nguồn/schema, vai trò, trạng thái, thời điểm heartbeat
    và sức khỏe.


<PARSED TEXT FOR PAGE: 16 / 19>

-   Thống kê Wallet/Node được phân công, hàng đợi, tác vụ thành công/thất bại, mức sử dụng và cảnh báo
    theo máy chủ.
-   Tác vụ thêm máy chủ, đăng ký, kiểm tra, kích hoạt nhận việc, tạm ngừng, bảo trì, gỡ khỏi cụm và thu hồi
    credential.
-   Xem lịch sử nhân bản, triển khai, nâng cấp, rollback, phân công và chuyển giao Wallet/Node.
-   Phân quyền thao tác riêng; thao tác nhạy cảm cần xác nhận bổ sung, audit đầy đủ và có thể yêu cầu phê
    duyệt kép.
### 37.8. Bảo mật, khôi phục và kiểm thử
-   Mỗi máy chủ có danh tính máy riêng, credential riêng, scope tối thiểu, khả năng thu hồi và xoay vòng; giao
    tiếp mã hóa qua HTTPS/TLS.
-   Không để máy chủ xử lý có quyền sửa tùy ý cấu hình Owner, thanh toán, quyền lợi hoặc dữ liệu không
    thuộc phạm vi được giao.
-   Sao lưu và khôi phục phải được kiểm thử; kiểm tra checksum, số lượng bản ghi, quan hệ khóa và đối soát
    trước/sau thay đổi lớn.
-   Kiểm thử bắt buộc: hai máy chủ cùng nhận một Wallet; Lease hết hạn; máy chủ cũ phục hồi; mất kết nối dữ
    liệu; retry; chuyển giao giữa chu kỳ; cập nhật phiên bản lệch; dữ liệu sự kiện đến trễ; chống ghi trùng và
    tenant isolation.
-   Ghi nhận RPO/RTO mục tiêu theo từng lớp dữ liệu và chứng minh bằng diễn tập; không tuyên bố có dự
    phòng/khôi phục nếu chưa thử nghiệm.
### 37.9. Nguyên tắc triển khai phù hợp Cloudflare
Ở giai đoạn hiện tại, các “máy chủ” có thể là nhiều deployment/Worker hoặc cụm dịch vụ Cloudflare độc lập về
xử lý nhưng cùng gọi lớp dữ liệu và bộ điều phối có thẩm quyền. D1 hiện tại có thể được nhiều Worker bind tới
cùng database trong cùng môi trường tài khoản; tuy nhiên cần đánh giá giới hạn thông lượng, mô hình
transaction, quota và điểm nghẽn trước khi tăng tải. Durable Objects, hàng đợi và các dịch vụ lưu trữ khác chỉ
được chọn sau khi kiểm chứng yêu cầu nhất quán, vị trí dữ liệu, chi phí và giới hạn thực tế.

Không mặc định D1 là cơ sở dữ liệu multi-master hoặc tự động đồng bộ nhiều bản ghi ghi độc lập. Nếu quy mô
vượt khả năng một database, cần thiết kế sharding/partitioning có định tuyến và khóa duy nhất toàn cục, hoặc
chuyển lớp dữ liệu sang dịch vụ phù hợp; không được triển khai nhiều database độc lập rồi coi việc đồng bộ
cuối kỳ là đủ để bảo đảm không trùng.
### 37.10. Quy tắc nghiệm thu
-   Tạo được máy chủ mới từ phiên bản phát hành và cấu hình chuẩn mà không sao chép secret cũ.
-   Tất cả máy chủ hiển thị cùng một tài khoản, quyền lợi và dữ liệu logic thống nhất.
-   Một Wallet/Node chỉ có một máy chủ giữ quyền đồng bộ hợp lệ tại một thời điểm.
-   Chu kỳ tiếp theo tiếp tục trên máy chủ đã được phân công, không luân phiên vô cớ.
-   Chuyển giao sang máy chủ khác tiếp tục từ checkpoint, không mất lịch sử và không tạo bản ghi/tác vụ
    trùng.
-   Khi máy chủ cũ phục hồi, fencing token/Lease ngăn máy chủ cũ ghi trái phép.
-   Owner có thể xem, điều khiển và audit toàn bộ máy chủ từ một trung tâm quản trị.
### 37.11. Quyết định kiến trúc đã thống nhất
Chọn mô hình một nền tảng Pi Monitor thống nhất, nhiều máy chủ xử lý, lớp dữ liệu dùng chung có thẩm quyền.
Wallet/Node được phân công ổn định cho một máy chủ phụ trách; tiếp tục đồng bộ tại máy chủ đó qua các chu
kỳ. Chỉ chuyển giao khi cần thiết, có Lease/fencing, checkpoint và audit. Đây là nguyên tắc nền tảng cho mở
rộng hệ thống, không phải tính năng phụ.


<PARSED TEXT FOR PAGE: 17 / 19>
## 38. Kết nối nhiều Node Mainnet và đồng bộ sổ cái dự phòng — HOÃN GIAI ĐOẠN NODE
Mục tiêu: Pi Monitor hỗ trợ kết nối nhiều Pi Mainnet Node/Horizon endpoint để lấy dữ liệu ledger. Khi nguồn
Node chính mất kết nối, chậm bất thường hoặc không còn đáp ứng tiêu chí tin cậy, hệ thống có thể tự động
chuyển sang Node dự phòng đủ điều kiện. Đây là dự phòng nguồn dữ liệu blockchain, khác với cơ chế phân
công máy chủ xử lý Wallet/Node tại Phân hệ 37.
### 38.1. Phạm vi hỗ trợ và lộ trình
-   Kiến trúc phải hỗ trợ ba phạm vi: (A) đồng bộ dữ liệu liên quan đến các Wallet được Pi Monitor quản lý; (B)
    tiếp nhận và xây dựng kho dữ liệu toàn bộ sổ cái Mainnet trong phạm vi nguồn Node cung cấp; (C) vận
    hành kết hợp A và B.
-   Giai đoạn triển khai đầu tiên chỉ thực hiện phạm vi A để kiểm soát chi phí, dung lượng và độ phức tạp. B và
    C được hỗ trợ về mặt kiến trúc, triển khai sau khi có đánh giá năng lực Node, lưu trữ, băng thông và xử lý.
-   Connector phải tách biệt với nghiệp vụ Wallet, Notification Center và Dashboard. Thay đổi nguồn Node
    không làm phát sinh một bộ Wallet Monitor hoặc database nghiệp vụ độc lập.
### 38.2. Kiến trúc Node chính và nhiều Node dự phòng
-   Cho phép Owner đăng ký một Node nguồn chính và nhiều Node dự phòng; không giới hạn cứng số lượng
    Node trong mã nguồn. Số lượng thực tế phụ thuộc tài nguyên và cấu hình vận hành.
-   Mỗi Node có định danh, endpoint, loại giao diện, môi trường (Testnet/Mainnet), trạng thái, thứ tự ưu tiên,
    thông tin phiên bản/khả năng tương thích và trạng thái kiểm tra sức khỏe.
-   Owner có thể thêm, sửa, tạm ngưng, kích hoạt, loại bỏ Node và sắp xếp thứ tự ưu tiên. Thông tin xác
    thực/secret phải được lưu ở kho bí mật phù hợp, không hiển thị trong Dashboard hoặc log.
-   Ưu tiên đọc dữ liệu qua giao diện Horizon/API được Node hỗ trợ. Không truy cập hoặc ghi trực tiếp vào
    PostgreSQL nội bộ của Node, không mở cổng quản trị Core/Horizon Admin/database ra Internet công cộng.
### 38.3. Health Check và tiêu chí đủ điều kiện
-   Kiểm tra định kỳ khả năng kết nối, phản hồi API, trạng thái Horizon/Core nếu được cung cấp, ledger mới
    nhất, độ trễ so với mạng và khả năng truy vấn dữ liệu cần thiết.
-   Một Node chỉ đủ điều kiện làm nguồn chính khi kết nối ổn định, dữ liệu hợp lệ và ledger height nằm trong
    ngưỡng độ trễ do Owner cấu hình.
-   Phân biệt lỗi kết nối tạm thời, giới hạn tốc độ, lỗi xác thực, Node đang bắt kịp mạng và dữ liệu không hợp lệ.
    Không coi một lỗi truy vấn đơn lẻ là bằng chứng Node hỏng vĩnh viễn.
-   Có ngưỡng liên tiếp, thời gian cooldown và hysteresis để tránh chuyển qua lại liên tục giữa các Node.
### 38.4. Tự động chuyển đổi (Automatic Failover)
## 1. Khi Node chính không đạt tiêu chí sức khỏe trong khoảng thời gian/ngưỡng cấu hình, bộ điều phối đánh
   dấu nguồn suy giảm hoặc không khả dụng.
## 2. Lần lượt kiểm tra các Node dự phòng theo thứ tự ưu tiên; chỉ chọn Node có dữ liệu ledger đủ mới và đáp
   ứng điều kiện tương thích.
## 3. Trước khi tiếp nhận, kiểm tra ledger height, checkpoint hiện tại, khả năng truy xuất khoảng ledger còn thiếu
   và tính liên tục của dữ liệu.
## 4. Ghi nhận quyết định chuyển nguồn, nguyên nhân, Node cũ/mới, ledger checkpoint, thời điểm và kết quả
   kiểm tra vào audit log.
## 5. Nếu không có Node dự phòng đủ điều kiện, tạm dừng ingest mới; giữ nguyên dữ liệu và checkpoint, phát
   cảnh báo, tiếp tục kiểm tra để phục hồi.
### 38.5. Checkpoint, bắt kịp dữ liệu và chống trùng
-   Duy trì checkpoint theo từng luồng dữ liệu/mạng, gồm ledger cuối cùng đã xử lý thành công và trạng thái
    hoàn tất từng bước ingest.


<PARSED TEXT FOR PAGE: 18 / 19>

-   Khi đổi Node, tiếp tục từ checkpoint đã xác nhận; truy vấn bù khoảng dữ liệu còn thiếu trước khi đánh dấu
    luồng đã bắt kịp.
-   Dùng khóa định danh ổn định và unique constraint cho ledger, transaction, operation/effect và event. Ví dụ
    khóa có thể kết hợp network, transaction hash, ledger sequence và operation index tùy loại dữ liệu.
-   Xử lý theo nguyên tắc idempotent: Node gửi lại dữ liệu hoặc job chạy lại không được tạo bản ghi, thông báo
    hay tác động số dư trùng.
-   Không giả định ledger height giống nhau đồng nghĩa toàn bộ nội dung dữ liệu đã giống nhau; cần kiểm tra
    tính đầy đủ của các trang/kết quả truy vấn và đối soát dữ liệu.
### 38.6. Chuyển về Node chính (Failback)
-   Node chính khi phục hồi không tự động giành lại vai trò nguồn đang hoạt động.
-   Chỉ cho phép failback khi Node chính ổn định qua thời gian kiểm tra, bắt kịp ledger cần thiết và vượt qua
    kiểm tra dữ liệu.
-   Owner có thể chọn tự động failback có điều kiện hoặc yêu cầu phê duyệt thủ công. Mọi lần failback đều phải
    audit và giữ nguyên checkpoint.
### 38.7. Đối soát và cảnh báo
-   Sau khi chuyển nguồn, đối chiếu ledger checkpoint, transaction/effect đã nhận, số lượng bản ghi và dữ liệu
    Wallet liên quan trong phạm vi có thể kiểm chứng.
-   Phát hiện khoảng ledger thiếu, dữ liệu đến muộn, xung đột hoặc sai khác thì đưa vào hàng đợi đối soát;
    không âm thầm ghi đè dữ liệu đã xác nhận.
-   Thông báo cho Owner khi chuyển Node, không có Node khả dụng, Node có độ trễ cao, phát hiện khoảng dữ
    liệu thiếu hoặc đối soát thất bại.
### 38.8. Phân biệt Node nguồn dữ liệu và máy chủ xử lý Pi Monitor
Node Mainnet A/B/C là các nguồn cung cấp dữ liệu blockchain. Server/Worker A/B/C tại Phân hệ 37 là các máy
chủ xử lý tác vụ của Pi Monitor. Hai lớp này độc lập: đổi Node nguồn không đồng nghĩa chuyển máy chủ phụ
trách Wallet; chuyển máy chủ phụ trách Wallet cũng không bắt buộc đổi Node nguồn. Cả hai lớp phải dùng
checkpoint, quyền sở hữu tác vụ và cơ chế chống ghi trùng phù hợp.
### 38.9. Yêu cầu nghiệm thu
-   Owner thêm được nhiều Node, đặt thứ tự ưu tiên và theo dõi sức khỏe từng Node.
-   Khi Node chính mất kết nối, hệ thống tự chọn Node dự phòng đủ điều kiện theo chính sách đã cấu hình.
-   Node dự phòng chậm hơn ngưỡng không được chọn làm nguồn hoạt động.
-   Sau khi chuyển nguồn, hệ thống tiếp tục từ checkpoint, truy vấn bù dữ liệu thiếu và không tạo giao dịch/sự
    kiện/thông báo trùng.
-   Khi mọi Node không khả dụng, dữ liệu đã lưu không bị xóa; ingest tạm dừng an toàn và có cảnh báo.
-   Node chính phục hồi không tự giành quyền nếu chưa qua kiểm tra failback.
-   Có audit log đầy đủ cho health check, failover, failback, đối soát và thao tác quản trị.
-   Kiểm thử được mất mạng, timeout, Node chậm ledger, Node trả dữ liệu thiếu, gửi lại dữ liệu, khởi động lại
    Worker và khôi phục sau gián đoạn.
### 38.10. Quyết định đã thống nhất
Chốt mô hình một Node chính và nhiều Node dự phòng; tự động chuyển theo thứ tự ưu tiên khi nguồn chính
gặp sự cố; kiểm tra độ mới và tính đầy đủ của ledger trước khi sử dụng; giữ checkpoint, chống trùng, đối soát
sau chuyển đổi; Node chính phục hồi chỉ được nhận lại vai trò khi đạt điều kiện an toàn. Kiến trúc hỗ trợ A/B/C
nhưng triển khai A trước.


<PARSED TEXT FOR PAGE: 19 / 19>
## 39. Phạm vi ưu tiên của đợt triển khai đầu tiên
Đợt triển khai đầu tiên tập trung hoàn thiện ba nhóm chức năng:

-   Wallet Monitor: quản lý Wallet, số dư/tài sản, lịch sử giao dịch, trạng thái đồng bộ, lịch đồng bộ và phân
    công xử lý.
-   Notification Center: sự kiện PI/Token, trạng thái đồng bộ, Telegram trước; chuẩn bị nền tảng Push và thông
    báo trong ứng dụng; mẫu, tùy chọn, chống trùng và lịch sử gửi.
-   Admin Configuration: thành viên/vai trò/trạng thái, gói và giới hạn, lịch đồng bộ, cấu hình thông báo, tham số
    hệ thống, feature flags và lịch sử thay đổi.

Các phân hệ Node Monitor đầy đủ, kho dữ liệu toàn bộ ledger Mainnet, Incident Management nâng cao, thanh
toán Pi, quảng cáo, referral, Staff Center và phân tích nâng cao được triển khai ở giai đoạn sau. Tuy nhiên, định
danh, phân quyền, event contract, audit, migration, checkpoint, idempotency, backup/recovery và lớp kết nối dữ
liệu phải được thiết kế nền tảng từ đầu để tránh phải viết lại.


## Wallet Sync — quy tắc làm mới, đồng bộ và cooldown theo gói (Owner xác nhận 2026-12-22)

### Phân biệt Refresh và Sync
- **Refresh / Làm mới** chỉ đọc dữ liệu Wallet và lịch sử đã được lưu trong D1 Database để hiển thị lại. Refresh không gọi Pi API, không tạo sync job, không thay đổi checkpoint và không tiêu thụ cooldown.
- Không tự động Refresh mỗi 15 giây khi thành viên đang đăng nhập; không dùng polling trình duyệt để kích hoạt đồng bộ.
- **Sync / Đồng bộ** là yêu cầu phía máy chủ tạo tác vụ cập nhật dữ liệu Wallet. Đây là thao tác cấp tài khoản, không phải thao tác trên từng địa chỉ ví; giao diện không có nút Sync riêng cho từng ví.

### Chế độ đồng bộ toàn hệ thống
- Owner/Admin có thể bật hoặc tắt Global Automatic Wallet Sync và cấu hình chu kỳ chung theo **phút** trong trang quản trị (1–1.440 phút). Giá trị khởi tạo hiện tại là 5 phút; Owner/Admin có thể thay đổi.
- Khi bật: máy chủ tự đồng bộ toàn bộ Wallet đang được bật theo chu kỳ phút cố định chung do Owner/Admin cấu hình. Member dùng Refresh để đọc dữ liệu đã lưu; gói Free không có Sync thủ công. Gói trả phí có thêm Sync thủ công cấp tài khoản.
- Khi tắt: không tạo lịch đồng bộ tự động mới; các Wallet global còn queued được bỏ qua, Wallet đang chạy tại thời điểm tắt được phép hoàn tất. Tất cả gói được phép yêu cầu Sync thủ công, tuân theo cooldown của gói tương ứng.
- Nút Sync của tài khoản tạo một yêu cầu cho toàn bộ địa chỉ ví thuộc tài khoản đó. Server phải kiểm tra quyền lợi gói, trạng thái Wallet, cooldown, rate limit, hàng đợi, concurrency và chống tạo job trùng.

### Cooldown theo tài khoản và cấu hình riêng từng gói
- Owner/Admin thiết lập giá trị cooldown N **theo giây** riêng cho từng gói trong trang quản trị; mỗi gói có giá trị độc lập, có thể tùy chỉnh và được lưu trong D1. Giá trị mặc định: **FREE = 60 giây, BASIC = 30 giây, PREMIUM = 15 giây**. Đây là giá trị khởi tạo, không phải giới hạn cố định.
- Cooldown được áp dụng **theo tài khoản**: một tài khoản chỉ được gửi yêu cầu Sync tiếp theo khi đã hết N giây của gói mà tài khoản đang sử dụng. Không áp dụng riêng từng ví.
- Khi một tài khoản nhấn Sync, server xác định gói/quyền lợi hiện hành ở phía server, lấy N giây tương ứng từ cấu hình quản trị (fallback theo mặc định của gói nếu cần khởi tạo) và kiểm tra/cập nhật thời điểm yêu cầu gần nhất theo cách atomic để chặn yêu cầu đồng thời hoặc lặp.
- Thay đổi gói hoặc cấu hình N không được làm mất dấu thời điểm Sync gần nhất; mọi quyết định cho phép/từ chối phải dựa trên gói và cấu hình hiện hành tại thời điểm yêu cầu.
- UI hiển thị thời gian còn lại, trạng thái hàng đợi/đang chạy, lần đồng bộ gần nhất và kết quả gần nhất; không hiển thị dữ liệu giả hoặc coi yêu cầu được xếp hàng là đã đồng bộ thành công.

### Điều kiện nghiệm thu
- Refresh chỉ đọc D1; test xác nhận không gọi Pi API, không tạo job và không thay đổi cooldown.
- Không có polling 15 giây hoặc tự Sync từ trình duyệt.
- Sync thủ công là một nút cấp tài khoản và bao gồm tất cả Wallet đang bật/được phép thuộc tài khoản.
- Cooldown của hai gói có thể cấu hình N khác nhau; hai tài khoản thuộc hai gói được áp dụng đúng N riêng.
- Cùng một tài khoản không thể vượt cooldown bằng cách gửi đồng thời nhiều request hoặc chia request theo từng Wallet.
- Chế độ ON/OFF và quyền Sync Free/paid được kiểm tra ở server, không chỉ ẩn/hiện nút trên UI.
- Global automatic sync chỉ xử lý Wallet được bật; hàng đợi/concurrency/idempotency bảo vệ khỏi tác vụ trùng và quá tải.
