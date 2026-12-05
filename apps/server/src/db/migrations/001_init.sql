-- Money = integer minor units (bigint). Rates = basis points. Times = timestamptz.

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  delivery_country text NOT NULL CHECK (delivery_country IN ('GB', 'IE')),
  order_currency text NOT NULL CHECK (order_currency IN ('GBP', 'EUR')),
  completed_orders_count integer NOT NULL DEFAULT 0,
  abandoned_orders_count integer NOT NULL DEFAULT 0
);

CREATE TABLE products (
  id text PRIMARY KEY,
  name text NOT NULL,
  short_description text NOT NULL DEFAULT '',
  in_stock integer NOT NULL, -- can be negative = backorder
  allow_selling_when_out_of_stock boolean NOT NULL DEFAULT false,
  category text CHECK (category IN ('furniture', 'electronics')),
  gbp_minor bigint CHECK (gbp_minor >= 0),
  eur_minor bigint CHECK (eur_minor >= 0)
);

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers (id),
  currency text NOT NULL CHECK (currency IN ('GBP', 'EUR')),
  delivery_country text NOT NULL,
  vat_rate_bp integer NOT NULL,
  coupon_code text,
  coupon_id uuid,
  subtotal_minor bigint NOT NULL,
  discount_minor bigint NOT NULL,
  vat_minor bigint NOT NULL,
  total_minor bigint NOT NULL,
  payment_status text NOT NULL CHECK (
    payment_status IN ('pending', 'processing', 'paid', 'failed', 'expired', 'cancelled')
  ),
  created_at timestamptz NOT NULL,
  payment_deadline_at timestamptz NOT NULL,
  bank_deadline_at timestamptz,
  closed_at timestamptz,
  retry_of_order_id uuid REFERENCES orders (id),
  version integer NOT NULL DEFAULT 0
);
CREATE INDEX orders_customer_idx ON orders (customer_id, created_at DESC);
-- The expiry sweep looks for open orders past their deadline.
CREATE INDEX orders_pending_deadline_idx ON orders (payment_deadline_at) WHERE payment_status = 'pending';
CREATE INDEX orders_processing_deadline_idx ON orders (bank_deadline_at) WHERE payment_status = 'processing';

CREATE TABLE coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers (id),
  code text NOT NULL,
  expired boolean NOT NULL DEFAULT false,
  discount_percentage integer NOT NULL CHECK (discount_percentage BETWEEN 1 AND 100),
  category text CHECK (category IN ('furniture', 'electronics')),
  held_by_order_id uuid REFERENCES orders (id),
  used_by_order_id uuid REFERENCES orders (id),
  UNIQUE (customer_id, code)
);

CREATE TABLE order_lines (
  order_id uuid NOT NULL REFERENCES orders (id),
  product_id text NOT NULL REFERENCES products (id),
  product_name text NOT NULL,
  category text,
  unit_price_minor bigint NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  discount_minor bigint NOT NULL,
  net_minor bigint NOT NULL,
  vat_minor bigint NOT NULL,
  line_total_minor bigint NOT NULL,
  PRIMARY KEY (order_id, product_id)
);

-- D-02: one payment attempt per order (UNIQUE order_id).
CREATE TABLE payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders (id),
  bank_payment_id text,
  status text NOT NULL CHECK (status IN ('initiated', 'pending', 'completed', 'failed')),
  amount_minor bigint NOT NULL,
  currency text NOT NULL,
  failure_reason text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX payment_attempts_bank_payment_idx ON payment_attempts (bank_payment_id);

-- D-05: one refund per order (UNIQUE order_id).
CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders (id),
  payment_attempt_id uuid NOT NULL REFERENCES payment_attempts (id),
  amount_minor bigint NOT NULL,
  currency text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('customer_request', 'late_payment')),
  status text NOT NULL CHECK (status IN ('requested', 'processing', 'refunded', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

-- D-06: bank webhooks are deduplicated by event_id.
CREATE TABLE webhook_events (
  event_id text PRIMARY KEY,
  type text NOT NULL,
  received_at timestamptz NOT NULL
);

-- Outbox: the job rows are written in the same transaction as the change that needs them.
CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('send_confirmation_email', 'process_refund')),
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL,
  run_after timestamptz NOT NULL,
  last_error text,
  locked_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE INDEX jobs_due_idx ON jobs (run_after) WHERE status = 'pending';

CREATE TABLE emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders (id),
  to_email text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  sent_at timestamptz
);

CREATE TABLE order_events (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders (id),
  type text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL
);
CREATE INDEX order_events_order_idx ON order_events (order_id, id);

CREATE TABLE simulator_settings (
  key text PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO simulator_settings (key, value) VALUES ('email_fails', 'false'), ('refunds_fail', 'false');
