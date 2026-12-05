-- N9: optional Idempotency-Key on create order. Same customer + same key = same order.
ALTER TABLE orders ADD COLUMN idempotency_key text;
CREATE UNIQUE INDEX orders_idempotency_key_idx ON orders (customer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
