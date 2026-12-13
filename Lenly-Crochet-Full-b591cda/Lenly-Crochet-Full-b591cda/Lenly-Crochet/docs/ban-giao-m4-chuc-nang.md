# Lenly M4 — Bàn giao chức năng để nhóm nghiệm thu

Đức là đầu mối tích hợp. Các trang chức năng dùng giao diện hiện tại để nhóm
chạy trước M5.0. Sau khi nhóm xác nhận các luồng bắt buộc đạt, mới làm M5.1–M5.2.
Chốt nhận diện, ảnh bộ quà và bố cục thuộc M5.

## Đường dẫn thao tác

| Chức năng | Đường dẫn |
|---|---|
| Danh mục và giỏ | /products.html, /cart.html |
| Gợi ý và tùy chỉnh bộ quà | /gift-builder.html |
| Đặt hàng và tra cứu | /checkout.html, /track-order.html |
| Tài khoản, địa chỉ và lịch sử mua | /account-m4.html |
| Đặt làm F12/F13 và đồng ý báo giá | /custom-m4.html |
| Quản trị hàng hóa, đơn, đặt làm, ưu đãi và hoàn tiền | /admin-m4.html |

## Ba luồng nhóm tự thử

| Luồng | Bước thử | Kết quả cần ghi |
|---|---|---|
| Hàng lẻ có sẵn | Thêm Móc khóa gấu len. Đặt COD khi chưa đăng nhập. Lưu mã và tra cứu với liên hệ lúc đặt. Admin xác nhận, chuẩn bị, giao và xác nhận thu tiền. | Khách thấy đúng trạng thái. Tra cứu che liên hệ. Tồn giảm vật lý tại bước xuất giao. |
| Bộ quà | Chọn Món quà nhỏ, thêm chung Móc khóa gấu len mua lẻ, rồi đặt COD hoặc thử thanh toán. Có thể tạo voucher trong Admin trước khi thử. | Hiện cấu hình và số bộ. Kiểm đúng tồn gộp, giá từng món, voucher và ship. Đơn đã lưu giữ giá/cấu hình khi Admin sửa mẫu. |
| Đặt làm | Đăng ký tài khoản thử. Thử F12 theo mẫu và F13 kèm ảnh giả lập. Admin phản hồi/báo giá. Khách đồng ý, đặt cọc, Admin bắt đầu sản xuất và cập nhật tiến độ. | Cọc bằng 50% tiền hàng. Hạn cọc cùng mốc 24 giờ của báo giá. Cọc đến sau khi hủy tạo khoản hoàn, đơn giữ trạng thái đã hủy. |

Ca bổ sung gồm vượt tồn, voucher hết lượt hoặc vượt 50%, sai liên hệ tra cứu,
khách khác mở hồ sơ/ảnh, báo giá cũ hoặc hết hạn, giao thất bại, IPN đến lặp/muộn.
Nhóm ghi phiên bản mã, URL/môi trường, bước thử, kết quả thực tế và người xác nhận.

## Thanh toán và email

Chế độ demo mô phỏng kết quả thành công, thất bại và hủy. Đã kiểm chữ ký, số tiền
và ghi nhận một lần bằng IPN ký từ dữ liệu thử cục bộ. Muốn xác nhận với VNPay
Sandbox, cần cấu hình Merchant và IPN ở cổng. Hàng đợi email nằm trong PostgreSQL.
Kiểm gửi xác nhận bằng SMTP loopback. Gửi email đến hộp thư cần SMTP.
Quản trị ghi kết quả hoàn tiền sau khi đối chiếu bên xử lý thanh toán.
