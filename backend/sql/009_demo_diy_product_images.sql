-- Chỉ cập nhật ảnh catalog xem thử, giữ giá, tồn và các đơn hàng đã có.
UPDATE products AS product
SET image = photos.image
FROM (VALUES
    ('KC-003', 'images/product-kc-003.webp'),
    ('KC-004', 'images/product-kc-004.webp'),
    ('TL-003', 'images/product-tl-003.webp'),
    ('TL-004', 'images/product-tl-004.webp'),
    ('HL-003', 'images/product-hl-003.webp'),
    ('HL-004', 'images/product-hl-004.webp'),
    ('PK-003', 'images/product-pk-003.webp')
) AS photos(id, image)
WHERE product.id = photos.id
    AND product.image = 'images/logo.png';
