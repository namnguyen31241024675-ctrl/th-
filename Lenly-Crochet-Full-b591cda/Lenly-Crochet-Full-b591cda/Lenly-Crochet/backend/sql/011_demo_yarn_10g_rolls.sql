-- Cuộn 10 g có tồn mẫu riêng. Các cuộn đã có giữ nguyên giá và tồn.
INSERT INTO product_variants (id, product_id, name, color, size, price, stock_quantity)
SELECT p.id || '-ROLL-10', p.id, 'Cuộn 10 g', base.color, '', base.price * 2, fixture.stock
FROM (VALUES
  ('VT-001', 16), ('VT-002', 14), ('VT-008', 12), ('VT-009', 14), ('VT-010', 14),
  ('VT-011', 16), ('VT-012', 12), ('VT-013', 12), ('VT-014', 10), ('VT-015', 12)
) AS fixture(product_id, stock)
JOIN products p ON p.id = fixture.product_id
JOIN product_variants base ON base.id = p.id || '-DEFAULT'
WHERE p.category_id = 'len-soi'
ON CONFLICT (id) DO NOTHING;
