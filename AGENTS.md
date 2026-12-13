# Hướng dẫn AI hỗ trợ dự án

## 1. Bối cảnh dự án

Đây là dự án website thương mại điện tử của sinh viên Nhóm 7,
kinh doanh sản phẩm móc len handmade cho một cửa hàng.

Định hướng ban đầu gồm mua hàng có sẵn, đặt làm theo mẫu
và tạo giỏ quà theo ngân sách.

## 2. Phạm vi

Chỉ triển khai các chức năng đã được nhóm thống nhất
trong REQUIREMENTS.md.

Các nội dung chưa được ghi là yêu cầu đã chốt trong REQUIREMENTS.md
không được tự ý triển khai.
Không tự ý thêm chức năng hoặc chọn công nghệ thay nhóm.

Công nghệ đã thống nhất: Frontend (HTML5, CSS3, JavaScript thuần,
Tailwind CSS), Backend (Node.js, Express.js), cơ sở dữ liệu
(PostgreSQL, thư viện `pg`), quản lý mã nguồn (Git, GitHub).
Xem REQUIREMENTS.md, mục 6.

### Phạm vi riêng của bài tập Buổi 2

Buổi 2 chỉ xây dựng giao diện bằng HTML5 và CSS3 thuần. Không thêm
JavaScript, Tailwind CSS hoặc framework CSS khác, backend, cơ sở dữ liệu,
đăng nhập thật, giỏ hàng hoạt động hoặc thanh toán. Công nghệ của toàn
đồ án ở trên không phải công nghệ đã triển khai trong bản Buổi 2.
Giữ các thao tác chưa có xử lý ở mức giao diện minh họa và mô tả rõ
giới hạn trong README.


### Phạm vi chuẩn bị và phát triển Buổi 3

Buổi 3 kế thừa giao diện Buổi 2 và bổ sung JavaScript thuần/localStorage
theo đề, cùng luồng giỏ quà theo ngân sách đã được trưởng nhóm yêu cầu.
Đọc phần Buổi 3 trong `docs/quy-uoc.md` và nhiệm vụ hiện hành trước khi
sửa mã liên quan. Giới hạn không JavaScript ở mục Buổi 2 là ngữ cảnh
lịch sử, không phải lệnh cấm triển khai bài Buổi 3.

Giữ logo, CSS và phần đang hoạt động; không tự thêm framework, backend,
cơ sở dữ liệu hoặc thanh toán. Chưa khẳng định chức năng đã hoàn thành
khi mới có kế hoạch hoặc favicon. Các hợp đồng file/hàm/dữ liệu dùng
chung phải được người nhận xác nhận trước khi ghép.

## 3. Nguyên tắc viết mã nguồn

- Giữ mã nguồn rõ ràng, dễ đọc và dễ bảo trì.
- Không thay đổi kiến trúc lớn khi chưa được nhóm đồng ý.
- Không tự ý xóa chức năng đang hoạt động.
- Ưu tiên thay đổi nhỏ, có thể kiểm tra.

## 4. Quy trình làm việc

Trước khi sửa mã nguồn:

1. Đọc các tài liệu liên quan.
2. Phân tích hiện trạng.
3. Đề xuất phương án.
4. Chờ nhóm xác nhận.

Sau khi sửa mã nguồn:

1. Giải thích các thay đổi.
2. Nêu những file đã sửa.
3. Hướng dẫn chạy và kiểm thử.
4. Báo cáo các giới hạn còn tồn tại.

## 5. Ghi nhận sử dụng AI

Ghi lại công cụ, mục đích, prompt chính và kết quả sử dụng AI.

Nhóm kiểm tra kết quả, ghi nhận ý kiến phản biện,
quyết định giữ, sửa hoặc bỏ và người kiểm tra
trong AI_USAGE_LOG.md.

## 6. Bảo mật

- Không đưa mật khẩu, API key hoặc token vào mã nguồn hoặc repository;
  dùng biến môi trường và không commit file cấu hình chứa thông tin bí mật.
- Không tự ý vô hiệu hóa hoặc bỏ qua các kiểm tra bảo mật
  (đăng nhập, phân quyền, kiểm tra dữ liệu đầu vào và kiểm tra quyền
  ở phía máy chủ).
- Không sử dụng dữ liệu cá nhân thật khi chưa được phép; dùng dữ liệu mẫu.
- Không đưa thông tin đăng nhập, dữ liệu cá nhân hoặc tài liệu không
  được phép công khai vào công cụ AI.

## 7. Giao tiếp

Nếu yêu cầu chưa rõ, hãy hỏi lại nhóm trước khi triển khai.
Không tự suy đoán hoặc tự thêm chức năng để lấp chỗ chưa rõ.
Ghi lại câu hỏi và quyết định của nhóm trong GitHub Issue liên quan.
