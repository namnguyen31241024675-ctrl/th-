-- Địa chỉ minh họa cho ba mức phí. Shop duyệt vùng giao thật trước khi dùng công khai.
INSERT INTO cod_shipping_areas (id, province, district, ward, zone)
VALUES
    ('demo-inner', 'TP. Hồ Chí Minh', 'Khu vực Quận 10 (mẫu)', 'Diên Hồng', 'inner'),
    ('demo-outer', 'TP. Hồ Chí Minh', 'Khu vực Củ Chi (mẫu)', 'Củ Chi', 'outer'),
    ('demo-other', 'Đà Nẵng', 'Khu vực Hải Châu (mẫu)', 'Hải Châu', 'other')
ON CONFLICT (id) DO NOTHING;
