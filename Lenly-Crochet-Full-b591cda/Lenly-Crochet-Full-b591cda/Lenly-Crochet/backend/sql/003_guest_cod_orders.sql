BEGIN;

CREATE TABLE IF NOT EXISTS cod_shipping_areas (
    id TEXT PRIMARY KEY,
    province TEXT NOT NULL,
    district TEXT NOT NULL,
    ward TEXT NOT NULL,
    zone TEXT NOT NULL CHECK (zone IN ('inner', 'outer', 'other')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    cod_enabled BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS cod_orders (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    request_key UUID NOT NULL UNIQUE,
    request_hash TEXT NOT NULL,
    recipient TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    province TEXT NOT NULL,
    district TEXT NOT NULL,
    ward TEXT NOT NULL,
    address TEXT NOT NULL,
    subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
    shipping_fee INTEGER NOT NULL CHECK (shipping_fee >= 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'expired')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '48 hours',
    confirmed_at TIMESTAMPTZ,
    confirmed_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_cod_orders_status_expires
    ON cod_orders(status, expires_at);

CREATE TABLE IF NOT EXISTS cod_order_items (
    order_id BIGINT NOT NULL REFERENCES cod_orders(id),
    variant_id TEXT NOT NULL REFERENCES product_variants(id),
    product_name TEXT NOT NULL,
    variant_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
    PRIMARY KEY (order_id, variant_id)
);

CREATE INDEX IF NOT EXISTS idx_cod_order_items_variant_id
    ON cod_order_items(variant_id);

CREATE TABLE IF NOT EXISTS cod_order_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES cod_orders(id),
    event TEXT NOT NULL,
    actor TEXT NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (order_id, event)
);

CREATE TABLE IF NOT EXISTS cod_lookup_attempts (
    source_hash TEXT PRIMARY KEY,
    failed_count INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    locked_until TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS cod_pending_emails (
    order_id BIGINT PRIMARY KEY REFERENCES cod_orders(id),
    recipient_email TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ
);

COMMIT;
