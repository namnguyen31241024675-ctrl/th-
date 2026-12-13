BEGIN;

ALTER TABLE products
  ADD COLUMN deleted_at timestamptz,
  ADD CONSTRAINT deleted_product_inactive CHECK (deleted_at IS NULL OR NOT is_active);

COMMIT;
