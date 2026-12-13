BEGIN;

-- Dữ liệu mẫu để duyệt luồng tự móc TL-001 trên bản thử.
INSERT INTO categories (id, name) VALUES
('len-soi', 'Len sợi'),
('phu-lieu', 'Phụ liệu đan móc'),
('dung-cu', 'Dụng cụ đan móc')
ON CONFLICT (id) DO NOTHING;

INSERT INTO products (id, category_id, name, description, image, material, display_order) VALUES
('VT-001', 'len-soi', 'Len Milk Cotton màu kem', 'Dùng móc thân, đầu, tai và chân mẫu thỏ.', 'images/logo.png', 'Milk Cotton, sợi khoảng 2 mm', 21),
('VT-002', 'len-soi', 'Len Milk Cotton hồng pastel', 'Dùng móc lòng tai, nơ và thêu mũi mẫu thỏ.', 'images/logo.png', 'Milk Cotton, sợi khoảng 2 mm', 22),
('VT-003', 'phu-lieu', 'Bông nhồi polyester', 'Dùng nhồi thân và đầu thú len.', 'images/logo.png', 'Polyester', 23),
('VT-004', 'phu-lieu', 'Chỉ thêu đen', 'Dùng thêu mắt mẫu thỏ.', 'images/logo.png', 'Chỉ thêu', 24),
('VT-005', 'dung-cu', 'Kim móc 2,5 mm', 'Cỡ kim gợi ý cho mẫu Thú len thỏ.', 'images/logo.png', 'Đầu móc kim loại', 25),
('VT-006', 'dung-cu', 'Kim khâu len đầu tù', 'Dùng ráp các bộ phận và giấu đầu sợi.', 'images/logo.png', 'Kim loại', 26),
('VT-007', 'dung-cu', 'Móc đánh dấu mũi', 'Dùng đánh dấu đầu vòng khi móc.', 'images/logo.png', 'Nhựa', 27)
ON CONFLICT (id) DO NOTHING;

INSERT INTO product_variants (id, product_id, name, color, size, price, stock_quantity) VALUES
('VT-001-DEFAULT', 'VT-001', 'Phần 5 g', 'Kem', '', 2000, 150),
('VT-002-DEFAULT', 'VT-002', 'Phần 5 g', 'Hồng pastel', '', 2000, 90),
('VT-003-DEFAULT', 'VT-003', 'Gói 25 g', '', '', 5000, 30),
('VT-004-DEFAULT', 'VT-004', 'Gói 2 m', 'Đen', '', 3000, 35),
('VT-005-DEFAULT', 'VT-005', '1 cây', '', '2,5 mm', 15000, 20),
('VT-006-DEFAULT', 'VT-006', '1 cây', '', '', 5000, 30),
('VT-007-DEFAULT', 'VT-007', 'Gói 2 cái', '', '', 3000, 40)
ON CONFLICT (id) DO NOTHING;

COMMIT;
