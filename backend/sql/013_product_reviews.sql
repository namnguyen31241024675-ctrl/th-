CREATE TABLE product_reviews (
    order_id bigint NOT NULL REFERENCES cod_orders(id),
    product_id text NOT NULL REFERENCES products(id),
    rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment text NOT NULL CHECK (char_length(comment) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (order_id, product_id)
);

CREATE INDEX product_reviews_recent ON product_reviews (product_id, created_at DESC, order_id DESC);
