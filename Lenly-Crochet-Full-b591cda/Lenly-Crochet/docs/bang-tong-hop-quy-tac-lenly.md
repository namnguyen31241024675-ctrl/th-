# Bảng tổng hợp quy tắc Lenly

Bản đối chiếu cho nhánh `codex/m3-guest-cod` ngày 05/12/2026. Dùng bảng này để tra quy tắc áp dụng và tình trạng triển khai. Quy tắc chi tiết và các ngoại lệ đã thống nhất nằm trong [DA02.4, bản tại commit d51dd8ea](https://github.com/ptudtmdt-st5-nhom7/crochet-handmade-ecommerce/blob/d51dd8eaf4099c2c007dddc621198ac694f37eee/docs/quy-tac-nghiep-vu-da02.md). Bản phân tích ban đầu nằm ở [hồ sơ Chương 1](https://docs.google.com/document/d/1wM_FoCHApmecZpx_p7NvJ_Yzh9pII6nVn0fet0tUVXY/edit). [Sheet M3](https://docs.google.com/spreadsheets/d/1UIP27nPdW2n_PZR36gXBxR1aO9nti8mK8NYxyOvS_0s/edit#gid=202611213) và [Sheet M4](https://docs.google.com/spreadsheets/d/1UIP27nPdW2n_PZR36gXBxR1aO9nti8mK8NYxyOvS_0s/edit#gid=202611214) theo dõi người thực hiện và hạn bàn giao.

Khi nhóm đổi quy tắc, cập nhật dòng tương ứng, ghi nguồn quyết định và ngày áp dụng trong bảng lịch sử bên dưới. Cập nhật cùng lúc `REQUIREMENTS.md`, công việc liên quan và ca kiểm thử. Những bản DA trước vẫn là hồ sơ đối chiếu theo thời điểm.

## Mục tiêu và quy tắc dùng chung

| Hạng mục | Quy tắc áp dụng | Tình trạng trên bản M3 này | Căn cứ |
| --- | --- | --- | --- |
| Mô hình cửa hàng | Lenly là một cửa hàng móc len handmade. Khách có thể mua sản phẩm có sẵn, mua bộ quà theo ngân sách hoặc gửi yêu cầu đặt làm. | Website và dữ liệu sản phẩm có sẵn. Đơn COD mua lẻ đã nối PostgreSQL. | Hồ sơ Chương 1, DA02.4 §1 |
| Quyền khách | Khách vãng lai mua hàng làm sẵn và bộ quà bằng thông tin nhận hàng đầy đủ. Khách có tài khoản xem lịch sử của mình. F12/F13 cần đăng nhập để gửi yêu cầu chính thức. Admin xử lý đơn và lưu vết thao tác. | Đã có checkout vãng lai, tra cứu, phiên Admin thử và xác nhận đơn COD. Tài khoản khách và lịch sử theo tài khoản thuộc DA08 và DA09 tiếp theo. | DA02.4 §1.2, §7 |
| Danh mục và chi tiết | Hiện đúng loại, màu, chất liệu, kích thước, khoảng giá và tồn theo biến thể. F04 yêu cầu tối thiểu năm thuộc tính lọc. Show khả năng nhận đặt làm. Liên hệ shop khi hàng hết là trao đổi trước, hồ sơ chính thức đi qua F12/F13. | API danh mục và chi tiết có dữ liệu PostgreSQL. Checkout chọn được biến thể thật. Chi tiết sản phẩm cũ, năm bộ lọc, review và gợi ý liên quan cần tích hợp tiếp. | F03–F05, F18, DA02.4 §1.1 |
| Gợi ý bộ quà | Shop cấu hình bộ mẫu. Ngân sách tính theo tiền sản phẩm của một bộ. Khách đổi, thêm, bỏ món hoặc nhân bản độc lập. Nếu sửa vượt ngân sách thì cảnh báo, bộ hợp lệ và đủ hàng vẫn được thêm giỏ. | Có trên giao diện với dữ liệu Buổi 3 và localStorage. Nối mẫu, biến thể, giá và tồn từ API trong M4.2. | F06–F08, F21, DA02.4 §2.1–2.8 |
| Mua và đóng gói bộ quà | Shop gói miễn phí từng bộ. Giá và tồn cộng theo từng biến thể của hàng lẻ và tất cả bộ quà. Checkout cùng hàng có sẵn. Lưu từng món, số bộ và giá tại lúc đặt. Bộ mua sẵn dùng COD hoặc Sandbox theo đơn mua sẵn. | Quy tắc đã có. Checkout M3 mua lẻ. Bộ quà trong giỏ được giữ để nối M4.2. | DA02.4 §2.9–2.11, §3.4 |
| Yêu cầu đặt làm | F12 dùng mẫu và tùy chọn niêm yết, shop xác nhận khả năng làm và thời gian. F13 cho yêu cầu riêng, ảnh hợp lệ và báo giá. Đơn đặt làm đi riêng. Ngày khách mong muốn lưu riêng với ngày shop cam kết. | Có phác thảo DA04 và quy tắc. Form chính thức, dữ liệu, báo giá và quản lý tiến độ thuộc M4.4 và M4.6e. | F12–F17, F23, DA02.4 §5.1–5.4, §5.7 |
| Báo giá và cọc | Báo giá có phiên bản. Khách đồng ý phiên bản hiện hành còn hạn. Hạn đồng ý và cọc cùng kết thúc 24 giờ sau khi shop gửi báo giá hoặc xác nhận nhận làm. Cọc qua Sandbox bằng 50% tiền hàng, làm tròn đến đồng, chưa gồm ship. Thu đủ cọc mới sản xuất. | Quy tắc đã có. Tích hợp trong M4.4–M4.5. | DA02.4 §5.3–5.6 |
| Tiền hàng, ưu đãi và phí giao | Máy chủ tính giá. Với đơn mua sẵn, cộng hàng lẻ và bộ quà, áp khuyến mãi sản phẩm rồi tối đa một voucher hợp lệ. Miễn phí giao từ 300.000đ tiền hàng sau giảm, trước ship. Phí theo vùng shop cấu hình là 20.000/30.000/40.000đ. Đặt làm xét miễn ship theo tiền hàng đã báo giá và không dùng voucher. | COD mua lẻ đã có tiền hàng, biểu phí, kiểm tra vùng hỗ trợ và ngưỡng miễn giao. Khuyến mãi, voucher và cấu hình vùng giao thật thuộc M4.3 và cấu hình triển khai. | DA02.4 §3.1–3.4, §5.6 |
| Đặt COD | Lưu họ tên, email, điện thoại và địa chỉ đầy đủ. Kiểm tra giá, vùng giao, tồn và số lượng trên máy chủ. Lưu mã đơn và giá lúc chốt. Đơn bắt đầu ở Chờ xác nhận, chưa thanh toán, lượng đặt được giữ tạm. | Đã có đặt COD mua lẻ và chống tạo trùng khi gửi lại cùng yêu cầu. Thanh toán thật khi giao, các trạng thái sau xác nhận và ngoại lệ hoàn tất ở M4. | F09, DA02.4 §3 và §4.1 |
| Tra cứu và thông báo | Tra cứu bằng mã đơn cùng email hoặc điện thoại đã dùng. Che thông tin cá nhân, báo chung khi sai. Sai năm lần liên tiếp tạm khóa 15 phút. Email xác nhận có mã, món, phương thức, tổng tiền và trạng thái đầu. | Đã có tra cứu và khóa theo nguồn yêu cầu. Máy chủ đưa email vào hàng đợi trong cùng giao dịch, gửi qua SMTP nếu cấu hình. | DA02.4 §7.4 |
| Admin xác nhận và hạn COD | Khi xác nhận, chuyển lượng giữ sang cam kết, không trừ tồn lần hai. Hiện nhắc khi chờ 24 giờ. Khi đủ 48 giờ vẫn chưa xử lý, đánh dấu hủy và giải phóng lượng giữ. | Đã có xem chi tiết, xác nhận, lưu vết, nhắc trên màn Admin và tự xử lý hết hạn. Từ chối, giao lại và hoàn hàng thuộc M4.6d. | DA02.4 §4.1, §4.4–4.10 |
| Sandbox và hoàn tiền | Đơn mua online có 25 phút kể từ lúc tạo, thử lại trong thời gian còn lại. Backend đối chiếu tiền và thông báo trả về, ghi nhận một lần. Nếu đơn đã hủy mà nhận tiền muộn, giữ trạng thái hủy và chuyển khoản thu sang Chờ hoàn tiền. | Phần thanh toán online, nhận callback và hoàn tiền thuộc M4.5–M4.6. | F10, F16, DA02.4 §4.1, §5.5 và §6 |
| Quản trị và báo cáo | Quản lý hàng hóa, biến thể, mẫu bộ quà, tài khoản, đơn, báo giá, ưu đãi và tồn kho. Dashboard lấy chỉ số từ giao dịch và phân biệt giá trị đơn với tiền thực thu. | M3 chỉ có màn Admin đơn COD. Quản trị còn lại thuộc M4.6. Kiểm thử, hồ sơ và bảo vệ đi theo M5–M7. | F19–F26, DA02.4 §7, Sheet M4–M7 |

## Dùng bản M3 để thử luồng COD

1. Mở [hướng dẫn backend](../backend/README.md) để chuẩn bị PostgreSQL và chạy Express. Với database DA05 đã có dữ liệu, chạy thêm `003_guest_cod_orders.sql` và `004_demo_shipping.sql`.
2. Vào [danh sách sản phẩm](http://127.0.0.1:3000/products.html), thêm hàng có sẵn vào giỏ rồi mở **Đặt hàng COD**. Có thể dùng **Mua COD** từ thẻ sản phẩm để đặt riêng một sản phẩm với biến thể đã chọn.
3. Nhập thông tin nhận hàng, xem phí và xác nhận. Giữ mã đơn rồi tra cứu bằng email hoặc số điện thoại tại [Tra cứu đơn](http://127.0.0.1:3000/track-order.html).
4. Đăng nhập [Admin đơn COD](http://127.0.0.1:3000/admin-orders.html), xem chi tiết rồi xác nhận. Tra lại đơn ở cửa sổ khách để thấy trạng thái mới.
5. Chạy `node --test` ở thư mục gốc. Với cơ sở dữ liệu thử PostgreSQL loopback có tên `lenly_m3_test_*`, chạy `node backend/scripts/check-m3-cod.js` sau khi đã nạp các script SQL. Bộ kiểm thử dùng SMTP loopback và tài khoản thử sinh riêng mỗi lần.

Ba dòng khu vực trong `004_demo_shipping.sql` chỉ dùng để thử phí COD. Shop điền cấu hình vùng giao thực tế trước khi công khai. Luồng M3 dùng một tài khoản Admin cấu hình môi trường với phiên trong tiến trình, để thử giới hạn quyền trước khi có phân quyền tài khoản đầy đủ.

## Kết quả kiểm tra bản M3

| Kiểm tra | Kết quả |
| --- | --- |
| Bộ kiểm thử JavaScript hiện có | 42/42 đạt. |
| PostgreSQL và API COD | Đặt đơn, tra cứu, xác nhận, báo giá từ dữ liệu máy chủ, phí theo vùng, miễn phí giao, chống tạo đơn trùng và lưu vết đạt. |
| Tồn và bảo vệ tra cứu | Hai đơn cùng tranh biến thể cuối chỉ một đơn được nhận. Xác nhận không làm giảm tồn lần hai. Đơn quá hạn giải phóng lượng giữ. Sai năm lần liên tiếp làm khóa tra cứu. |
| SMTP thử và Chrome | SMTP loopback nhận xác nhận có mã đơn. Chrome 390 px đặt từ giỏ và tra cứu sau khi tải lại. Admin xác nhận ở cửa sổ desktop, phía khách tra cứu thấy trạng thái mới. |

## Lịch sử thay đổi

| Ngày | Quy tắc được đối chiếu | Nguồn |
| --- | --- | --- |
| 05/12/2026 | Đồng bộ quyền mua vãng lai, đóng gói bộ quà, hạn COD và hai nhánh đặt làm. Ghi phạm vi hiện có của bản COD và các phần cần tích hợp tiếp. | DA02.4 trong [PR #45](https://github.com/ptudtmdt-st5-nhom7/crochet-handmade-ecommerce/pull/45), Sheet M3–M7 |
