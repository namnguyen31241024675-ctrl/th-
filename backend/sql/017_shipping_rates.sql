CREATE TABLE IF NOT EXISTS shop_shipping_rates (
    region TEXT PRIMARY KEY CHECK (region IN ('hcm', 'other')),
    fee INTEGER NOT NULL CHECK (fee BETWEEN 0 AND 100000000)
);

INSERT INTO shop_shipping_rates (region, fee)
VALUES ('hcm', 20000), ('other', 40000)
ON CONFLICT (region) DO NOTHING;
