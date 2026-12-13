-- Tồn mẫu theo cuộn cho từng màu và kích cỡ, tách khỏi len cân cho công thức.
INSERT INTO product_variants (id, product_id, name, color, size, price, stock_quantity)
SELECT p.id || '-ROLL-' || roll.grams, p.id, 'Cuộn ' || roll.grams || ' g', base.color, '',
       base.price * roll.grams / 5, roll.stock
FROM (VALUES
  ('VT-001', 12, 8, 5),  -- Kem
  ('VT-002', 10, 6, 3),  -- Hồng pastel
  ('VT-008', 9, 6, 4),   -- Nâu nhạt
  ('VT-009', 10, 7, 5),  -- Trắng
  ('VT-010', 10, 6, 4),  -- Vàng nhạt
  ('VT-011', 12, 8, 5),  -- Xanh lá
  ('VT-012', 8, 5, 3),   -- Tím nhạt
  ('VT-013', 8, 5, 2),   -- Đỏ dâu
  ('VT-014', 6, 3, 0),   -- Cam
  ('VT-015', 8, 5, 2)    -- Vàng nghệ
) AS fixtures(product_id, small_stock, medium_stock, large_stock)
JOIN products p ON p.id = fixtures.product_id
JOIN product_variants base ON base.id = p.id || '-DEFAULT'
CROSS JOIN LATERAL (VALUES (20, small_stock), (50, medium_stock), (100, large_stock)) AS roll(grams, stock)
WHERE p.category_id = 'len-soi'
ON CONFLICT (id) DO NOTHING;
