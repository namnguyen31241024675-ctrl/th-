BEGIN;

CREATE TABLE gift_sets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE gift_set_variants (
    gift_set_id TEXT NOT NULL REFERENCES gift_sets(id),
    variant_id TEXT NOT NULL REFERENCES product_variants(id),
    default_quantity INTEGER NOT NULL DEFAULT 0 CHECK (default_quantity BETWEEN 0 AND 99),
    PRIMARY KEY (gift_set_id, variant_id)
);

-- Số lượng 0 cho biết biến thể thay thế được phép chọn, không nằm sẵn trong bộ.
INSERT INTO gift_sets (id, name) VALUES
    ('GIFT-01', 'Món quà nhỏ'), ('GIFT-02', 'Bạn thỏ và hoa xinh'),
    ('GIFT-03', 'Hoa và phụ kiện');

INSERT INTO gift_set_variants (gift_set_id, variant_id, default_quantity)
SELECT gift_id, product_id || '-DEFAULT', quantity FROM (VALUES
    ('GIFT-01', 'KC-001', 1), ('GIFT-01', 'HL-001', 1),
    ('GIFT-01', 'KC-002', 0), ('GIFT-01', 'HL-002', 0),
    ('GIFT-01', 'PK-001', 0), ('GIFT-01', 'PK-002', 0),
    ('GIFT-02', 'TL-001', 1), ('GIFT-02', 'PK-002', 1),
    ('GIFT-02', 'TL-002', 0), ('GIFT-02', 'KC-001', 0),
    ('GIFT-02', 'KC-002', 0), ('GIFT-02', 'PK-001', 0),
    ('GIFT-03', 'HL-002', 1), ('GIFT-03', 'PK-001', 1),
    ('GIFT-03', 'HL-001', 0), ('GIFT-03', 'PK-002', 0)
) AS sample(gift_id, product_id, quantity);

-- cod_order_items vẫn chứa nhu cầu gộp để dùng chung cơ chế giữ tồn M3.
-- Snapshot riêng giữ cấu hình và giá từng bộ mà đơn đã chốt.
ALTER TABLE cod_orders
    ADD COLUMN gift_sets JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(gift_sets) = 'array');

COMMIT;
