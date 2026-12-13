# Gợi ý bảo vệ phần giao diện Lenly

## File nào sửa ở đâu

| Phần | File | Cách giải thích |
|---|---|---|
| Nội dung trang chủ | index.html | HTML khai báo banner, danh mục, thẻ sản phẩm ban đầu và các nút điều hướng |
| Header | css/home-header.css | Grid giữ menu và ô tìm theo hàng trên máy tính, media query xếp lại trên màn hình hẹp. sticky giữ header khi cuộn |
| Footer | css/home-footer.css | Grid chia nhóm liên kết, đổi số cột theo chiều rộng màn hình |
| Bố cục trang chủ | css/home-page.css | Các selector bắt đầu bằng .lenly-storefront giới hạn phần giao diện mới trong trang chủ. clamp() giới hạn cỡ chữ theo màn hình |
| Hiệu ứng trang chủ | css/home-effects.css, js/home-effects.js | JavaScript thêm class khi phần tử tới vùng nhìn thấy. CSS quy định cách hiện, độ dịch chuyển và độ trễ |
| Giá và khuyến mãi | js/home-promotions.js, js/product-api.js | Các module có sẵn lấy dữ liệu qua API. Mã sản phẩm nối thẻ HTML với kết quả API |

## Câu hỏi có thể gặp

- **Muốn đổi tốc độ hiệu ứng ở đâu?** Trong home-effects.css. Giá trị thời lượng nằm trong animation. animation-delay tạo khoảng chờ giữa các thành phần.
- **Vì sao dùng IntersectionObserver?** Trình duyệt báo khi thẻ vào vùng nhìn thấy. Sau lần đầu, script bỏ theo dõi thẻ đó. MutationObserver theo dõi các thẻ mới nếu module khuyến mãi thay danh sách.
- **Menu con mở theo hướng nào?** product-menu.js đo khoảng trống rồi gán data-submenu-side. CSS áp dụng vị trí và hiệu ứng theo hướng đó. aria-expanded thông báo trạng thái cho công nghệ hỗ trợ.
- **Bấm tìm ở đâu xử lý?** Ở hầu hết các trang, site.js đọc ô site-search và chuyển từ khóa qua tham số q. Tại products.html, products-page.js xử lý tìm trong danh sách.
- **Giá giảm trên trang chủ từ đâu?** Module home-promotions lấy dữ liệu sản phẩm qua API và ghép theo mã. CSS chỉ định dạng giá hiện hành, giá gốc và phần trăm giảm.

## Chạy lại từ ZIP

- Có thể chạy CHAY-LENLY.cmd theo HUONG-DAN-CHAY.txt. Lần đầu cần Internet để cài thư viện. Giữ package-lock.json để cài lại đúng phiên bản.
- Nếu dùng PostgreSQL riêng đã cấu hình, giữ bản .env đang dùng trên máy. Với thư mục mới, tạo backend/.env từ backend/.env.example và điền cấu hình của bạn. Có thể cài thư viện trong backend bằng npm.cmd ci.
- Nếu cần tạo database cục bộ tên lenly_crochet, lệnh tạo là CREATE DATABASE lenly_crochet; rồi thực hiện các bước nạp SQL theo hướng dẫn của dự án. Tránh chạy lại lệnh tạo nếu database đã tồn tại.
- ZIP bỏ backend/.env, backend/node_modules và file SQL lẻ chỉ chứa lệnh tạo database. Các SQL nghiệp vụ trong backend/sql được giữ nguyên.

## Ghi nhận hỗ trợ AI

ChatGPT hỗ trợ đối chiếu hai bản ZIP, dọn CSS và HTML dư, thêm chú thích và kiểm tra vùng ảnh hưởng. Thành viên nhóm có thể dùng các điểm trên để tự diễn giải quyết định thiết kế và thử sửa ngay tại file liên quan.
