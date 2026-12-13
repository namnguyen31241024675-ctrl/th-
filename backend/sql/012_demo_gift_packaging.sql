INSERT INTO categories (id, name) VALUES
  ('goi-qua-hop', 'Hộp quà'), ('goi-qua-no', 'Nơ'), ('goi-qua-thiep', 'Thiệp')
ON CONFLICT (id) DO NOTHING;

INSERT INTO products (id, category_id, name, description, image, display_order) VALUES
  ('GQ-001', 'goi-qua-hop', 'Hộp kraft', 'Hộp giấy kraft cho bộ quà.', 'images/logo.png', 91),
  ('GQ-002', 'goi-qua-hop', 'Hộp màu kem', 'Hộp quà màu kem.', 'images/logo.png', 92),
  ('GQ-003', 'goi-qua-no', 'Nơ hồng', 'Nơ hồng trang trí bộ quà.', 'images/logo.png', 93),
  ('GQ-004', 'goi-qua-no', 'Nơ kem', 'Nơ kem trang trí bộ quà.', 'images/logo.png', 94),
  ('GQ-005', 'goi-qua-thiep', 'Thiệp trơn', 'Thiệp để viết lời chúc.', 'images/logo.png', 95),
  ('GQ-006', 'goi-qua-thiep', 'Thiệp chúc mừng', 'Thiệp in lời chúc mừng.', 'images/logo.png', 96)
ON CONFLICT (id) DO NOTHING;

INSERT INTO product_variants (id, product_id, name, price, stock_quantity)
SELECT id || '-DEFAULT', id, 'Mặc định', price, stock FROM (VALUES
  ('GQ-001',15000,30), ('GQ-002',22000,20), ('GQ-003',5000,40),
  ('GQ-004',5000,35), ('GQ-005',5000,40), ('GQ-006',7000,30)
) AS fixture(id, price, stock)
ON CONFLICT (id) DO NOTHING;
