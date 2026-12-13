BEGIN;

CREATE TABLE shop_accounts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL UNIQUE,
    display_name text NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shop_sessions (
    token_hash text PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES shop_accounts(id),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '8 hours'
);
CREATE INDEX shop_sessions_expiry ON shop_sessions (expires_at);

CREATE TABLE shop_addresses (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES shop_accounts(id),
    area_id text NOT NULL REFERENCES cod_shipping_areas(id),
    recipient text NOT NULL,
    phone text NOT NULL,
    address text NOT NULL
);

ALTER TABLE cod_shipping_areas ADD COLUMN fee integer CHECK (fee >= 0);
UPDATE cod_shipping_areas
SET fee = CASE zone WHEN 'inner' THEN 20000 WHEN 'outer' THEN 30000 ELSE 40000 END;

ALTER TABLE products ADD COLUMN custom_enabled boolean NOT NULL DEFAULT false;
UPDATE products SET custom_enabled = true WHERE id IN ('TL-001', 'HL-001');

CREATE TABLE shop_promotions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id text NOT NULL REFERENCES products(id),
    percent integer NOT NULL CHECK (percent BETWEEN 1 AND 50),
    combinable boolean NOT NULL DEFAULT true,
    enabled boolean NOT NULL DEFAULT true,
    starts_at timestamptz NOT NULL DEFAULT now(),
    ends_at timestamptz
);

CREATE TABLE shop_vouchers (
    code text PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('fixed','percent')),
    amount integer NOT NULL CHECK (amount > 0 AND (kind <> 'percent' OR amount <= 100)),
    minimum integer NOT NULL DEFAULT 0 CHECK (minimum >= 0),
    max_discount integer CHECK (max_discount > 0),
    max_uses integer NOT NULL CHECK (max_uses > 0),
    category_id text REFERENCES categories(id),
    product_id text REFERENCES products(id),
    return_on_customer_cancel boolean NOT NULL DEFAULT false,
    starts_at timestamptz NOT NULL DEFAULT now(),
    ends_at timestamptz NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    CHECK (ends_at > starts_at),
    CHECK (category_id IS NULL OR product_id IS NULL)
);

ALTER TABLE cod_orders
    DROP CONSTRAINT cod_orders_status_check,
    ADD CHECK (status IN ('pending', 'confirmed', 'expired', 'awaiting_payment', 'preparing',
        'shipping', 'delivery_failed', 'completed', 'cancelled')),
    ADD COLUMN account_id bigint REFERENCES shop_accounts(id),
    ADD COLUMN payment_method text NOT NULL DEFAULT 'cod' CHECK (payment_method IN ('cod', 'sandbox')),
    ADD COLUMN payment_status text NOT NULL DEFAULT 'unpaid',
    ADD COLUMN paid_amount integer NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    ADD COLUMN product_discount integer NOT NULL DEFAULT 0 CHECK (product_discount >= 0),
    ADD COLUMN voucher_discount integer NOT NULL DEFAULT 0 CHECK (voucher_discount >= 0),
    ADD COLUMN voucher_code text REFERENCES shop_vouchers(code),
    ADD COLUMN voucher_released_at timestamptz,
    ADD COLUMN stock_issued_at timestamptz,
    ADD COLUMN stock_returned_at timestamptz,
    ADD COLUMN delivery_failures integer NOT NULL DEFAULT 0,
    ADD COLUMN redelivery_fee integer NOT NULL DEFAULT 0 CHECK (redelivery_fee >= 0);

CREATE INDEX cod_orders_account ON cod_orders (account_id, created_at DESC);
CREATE INDEX cod_orders_voucher ON cod_orders (voucher_code) WHERE voucher_released_at IS NULL;
ALTER TABLE cod_order_events DROP CONSTRAINT cod_order_events_order_id_event_key;
ALTER TABLE cod_order_events ADD COLUMN details jsonb NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX cod_system_events_once ON cod_order_events (order_id, event)
    WHERE event IN ('expired', 'reminder_due');

CREATE TABLE custom_requests (
    id uuid PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES shop_accounts(id),
    kind text NOT NULL CHECK (kind IN ('F12','F13')),
    status text NOT NULL DEFAULT 'review'
        CHECK (status IN ('review','needs_info','rejected','quoted','declined','accepted','cancelled')),
    details jsonb NOT NULL,
    requested_date date NOT NULL,
    area_id text NOT NULL REFERENCES cod_shipping_areas(id),
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 10),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX custom_requests_owner ON custom_requests (account_id, created_at DESC);

CREATE TABLE custom_attachments (
    id uuid PRIMARY KEY,
    request_id uuid NOT NULL REFERENCES custom_requests(id) ON DELETE CASCADE,
    mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880)
);

CREATE TABLE custom_quotes (
    request_id uuid NOT NULL REFERENCES custom_requests(id),
    version integer NOT NULL CHECK (version > 0),
    snapshot jsonb NOT NULL,
    promised_date date NOT NULL,
    subtotal integer NOT NULL CHECK (subtotal > 0),
    shipping_fee integer NOT NULL CHECK (shipping_fee >= 0),
    deposit integer NOT NULL CHECK (deposit > 0),
    sent_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','superseded','accepted','declined')),
    PRIMARY KEY (request_id, version)
);

CREATE TABLE custom_orders (
    request_id uuid PRIMARY KEY,
    quote_version integer NOT NULL,
    status text NOT NULL DEFAULT 'awaiting_deposit'
        CHECK (status IN ('awaiting_deposit','queued','crafting','packed','shipping','delivery_failed','completed','cancelled')),
    payment_status text NOT NULL DEFAULT 'unpaid',
    paid_amount integer NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    promised_date date NOT NULL,
    expires_at timestamptz NOT NULL,
    FOREIGN KEY (request_id, quote_version) REFERENCES custom_quotes(request_id, version)
);

CREATE TABLE custom_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id uuid NOT NULL REFERENCES custom_requests(id),
    event text NOT NULL,
    actor text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}',
    occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shop_payments (
    id uuid PRIMARY KEY,
    cod_order_id bigint REFERENCES cod_orders(id),
    custom_request_id uuid REFERENCES custom_orders(request_id),
    kind text NOT NULL CHECK (kind IN ('ready','deposit','balance')),
    amount integer NOT NULL CHECK (amount > 0),
    provider text NOT NULL CHECK (provider IN ('demo','vnpay')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','cancelled')),
    gateway_reference text,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, gateway_reference),
    CHECK ((cod_order_id IS NOT NULL) = (kind = 'ready')),
    CHECK ((custom_request_id IS NOT NULL) <> (cod_order_id IS NOT NULL))
);

CREATE TABLE shop_refunds (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cod_order_id bigint REFERENCES cod_orders(id),
    custom_request_id uuid REFERENCES custom_orders(request_id),
    payment_id uuid UNIQUE REFERENCES shop_payments(id),
    amount integer NOT NULL CHECK (amount > 0),
    reason text NOT NULL,
    method text NOT NULL,
    status text NOT NULL DEFAULT 'refund_pending'
        CHECK (status IN ('refund_pending','refunding','refunded','refund_failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    submit_by timestamptz NOT NULL,
    submitted_at timestamptz,
    due_at timestamptz NOT NULL,
    handled_at timestamptz,
    handled_by text,
    reference text,
    CHECK ((cod_order_id IS NOT NULL) <> (custom_request_id IS NOT NULL))
);

CREATE TABLE shop_outbox (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    recipient text NOT NULL,
    subject text NOT NULL,
    message text NOT NULL,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    sent_at timestamptz
);

CREATE TABLE shop_admin_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor text NOT NULL,
    subject text NOT NULL,
    event text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
