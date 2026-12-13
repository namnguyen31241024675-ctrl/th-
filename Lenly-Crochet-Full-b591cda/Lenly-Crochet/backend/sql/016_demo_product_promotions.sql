-- Bốn thành phẩm có giá cao nhất trong danh mục mẫu trước khi khuyến mãi.
UPDATE product_variants
SET price = price + 50000
WHERE product_id IN ('TL-001', 'TL-002', 'HL-002', 'TL-003');

INSERT INTO shop_promotions (product_id, percent, combinable)
SELECT id, 10, true
FROM products
WHERE id IN ('TL-001', 'TL-002', 'HL-002', 'TL-003');
