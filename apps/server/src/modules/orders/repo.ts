import type { CouponRecord } from "@orders/shared";
import type { Db, Tx } from "../../db/pool.js";

export interface PricedProductRow {
  id: string;
  name: string;
  category: string | null;
  unitPriceMinor: number | null; // price in the customer's currency, ex VAT
}

export async function findProductsForCurrency(
  db: Db,
  productIds: string[],
  currency: string,
): Promise<PricedProductRow[]> {
  const result = await db.query<PricedProductRow>(
    `SELECT id, name, category,
            CASE WHEN $2 = 'EUR' THEN eur_minor ELSE gbp_minor END AS "unitPriceMinor"
       FROM products WHERE id = ANY($1::text[])`,
    [productIds, currency],
  );
  return result.rows;
}

export interface CouponRow extends CouponRecord {
  id: string;
}

// Only this customer's coupons are searched, so another customer's code is "unknown".
export async function findCoupon(
  db: Db,
  customerId: string,
  code: string,
): Promise<CouponRow | null> {
  const result = await db.query<CouponRow>(
    `SELECT id, code, expired, discount_percentage AS "discountPercentage", category,
            held_by_order_id AS "heldByOrderId", used_by_order_id AS "usedByOrderId"
       FROM coupons WHERE customer_id = $1 AND upper(code) = upper($2)`,
    [customerId, code],
  );
  return result.rows[0] ?? null;
}

export interface NewOrder {
  reference: string;
  customerId: string;
  currency: string;
  deliveryCountry: string;
  vatRateBp: number;
  couponCode: string | null;
  couponId: string | null;
  subtotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
  createdAt: Date;
  paymentDeadlineAt: Date;
  retryOfOrderId?: string | null;
  idempotencyKey?: string | null;
}

// Returns the new order id, or null if the reference is already taken (caller tries another one).
export async function insertOrder(tx: Tx, order: NewOrder): Promise<string | null> {
  const result = await tx.query<{ id: string }>(
    `INSERT INTO orders (reference, customer_id, currency, delivery_country, vat_rate_bp,
                         coupon_code, coupon_id, subtotal_minor, discount_minor, vat_minor,
                         total_minor, payment_status, created_at, payment_deadline_at, retry_of_order_id,
                         idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'pending', $12, $13, $14, $15)
     ON CONFLICT (reference) DO NOTHING
     RETURNING id`,
    [
      order.reference,
      order.customerId,
      order.currency,
      order.deliveryCountry,
      order.vatRateBp,
      order.couponCode,
      order.couponId,
      order.subtotalMinor,
      order.discountMinor,
      order.vatMinor,
      order.totalMinor,
      order.createdAt,
      order.paymentDeadlineAt,
      order.retryOfOrderId ?? null,
      order.idempotencyKey ?? null,
    ],
  );
  return result.rows[0]?.id ?? null;
}

export async function findOrderIdByKey(
  db: Db,
  customerId: string,
  key: string,
): Promise<string | null> {
  const result = await db.query<{ id: string }>(
    "SELECT id FROM orders WHERE customer_id = $1 AND idempotency_key = $2",
    [customerId, key],
  );
  return result.rows[0]?.id ?? null;
}

export interface NewOrderLine {
  productId: string;
  productName: string;
  category: string | null;
  unitPriceMinor: number;
  quantity: number;
  discountMinor: number;
  netMinor: number;
  vatMinor: number;
  lineTotalMinor: number;
}

export async function insertOrderLine(tx: Tx, orderId: string, line: NewOrderLine): Promise<void> {
  await tx.query(
    `INSERT INTO order_lines (order_id, product_id, product_name, category, unit_price_minor,
                              quantity, discount_minor, net_minor, vat_minor, line_total_minor)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      orderId,
      line.productId,
      line.productName,
      line.category,
      line.unitPriceMinor,
      line.quantity,
      line.discountMinor,
      line.netMinor,
      line.vatMinor,
      line.lineTotalMinor,
    ],
  );
}

// N3: one atomic UPDATE. Returns false when the coupon is already held or used.
export async function holdCoupon(tx: Tx, couponId: string, orderId: string): Promise<boolean> {
  const result = await tx.query(
    `UPDATE coupons SET held_by_order_id = $1
      WHERE id = $2 AND held_by_order_id IS NULL AND used_by_order_id IS NULL`,
    [orderId, couponId],
  );
  return result.rowCount === 1;
}

// N3: one atomic UPDATE. Returns false when there is not enough stock (and no backorder).
export async function takeStock(tx: Tx, productId: string, quantity: number): Promise<boolean> {
  const result = await tx.query(
    `UPDATE products SET in_stock = in_stock - $2
      WHERE id = $1 AND (in_stock >= $2 OR allow_selling_when_out_of_stock)`,
    [productId, quantity],
  );
  return result.rowCount === 1;
}

export async function getStock(tx: Tx, productId: string): Promise<number> {
  const result = await tx.query<{ in_stock: number }>(
    "SELECT in_stock FROM products WHERE id = $1",
    [productId],
  );
  return result.rows[0]?.in_stock ?? 0;
}

export async function insertOrderEvent(
  tx: Tx,
  orderId: string,
  type: string,
  data: object,
  at: Date,
): Promise<void> {
  await tx.query(
    "INSERT INTO order_events (order_id, type, data, created_at) VALUES ($1, $2, $3, $4)",
    [orderId, type, JSON.stringify(data), at],
  );
}

export interface OrderRow {
  id: string;
  reference: string;
  currency: string;
  deliveryCountry: string;
  vatRateBp: number;
  couponCode: string | null;
  subtotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
  paymentStatus: string;
  createdAt: Date;
  paymentDeadlineAt: Date;
  bankDeadlineAt: Date | null;
  closedAt: Date | null;
  attemptStatus: string | null;
  attemptCreatedAt: Date | null;
  refundStatus: string | null;
  refundReason: string | null;
  refundAmountMinor: number | null;
  emailStatus: string | null;
}

// One query for the order plus its attempt, refund and email status (each is at most one row).
const ORDER_SELECT = `
  SELECT o.id, o.reference, o.currency, o.delivery_country AS "deliveryCountry",
         o.vat_rate_bp AS "vatRateBp", o.coupon_code AS "couponCode",
         o.subtotal_minor AS "subtotalMinor", o.discount_minor AS "discountMinor",
         o.vat_minor AS "vatMinor", o.total_minor AS "totalMinor",
         o.payment_status AS "paymentStatus", o.created_at AS "createdAt",
         o.payment_deadline_at AS "paymentDeadlineAt", o.bank_deadline_at AS "bankDeadlineAt",
         o.closed_at AS "closedAt",
         a.status AS "attemptStatus", a.created_at AS "attemptCreatedAt",
         r.status AS "refundStatus", r.reason AS "refundReason",
         r.amount_minor AS "refundAmountMinor",
         (SELECT e.status FROM emails e WHERE e.order_id = o.id ORDER BY e.id DESC LIMIT 1)
           AS "emailStatus"
    FROM orders o
    LEFT JOIN payment_attempts a ON a.order_id = o.id
    LEFT JOIN refunds r ON r.order_id = o.id`;

export async function findOrdersByCustomer(db: Db, customerId: string): Promise<OrderRow[]> {
  const result = await db.query<OrderRow>(
    `${ORDER_SELECT} WHERE o.customer_id = $1 ORDER BY o.created_at DESC, o.id DESC`,
    [customerId],
  );
  return result.rows;
}

// T39h: the lines of many orders in ONE query (no query per order), for the My orders list.
export async function findLinesForOrders(
  db: Db,
  orderIds: string[],
): Promise<{ orderId: string; productName: string; quantity: number }[]> {
  if (orderIds.length === 0) return [];
  const result = await db.query<{ orderId: string; productName: string; quantity: number }>(
    `SELECT order_id AS "orderId", product_name AS "productName", quantity
       FROM order_lines WHERE order_id = ANY($1::uuid[]) ORDER BY product_name, product_id`,
    [orderIds],
  );
  return result.rows;
}

export async function findOrderById(db: Db | Tx, orderId: string): Promise<OrderRow | null> {
  const result = await db.query<OrderRow>(`${ORDER_SELECT} WHERE o.id = $1`, [orderId]);
  return result.rows[0] ?? null;
}

export async function findOrderLines(db: Db, orderId: string): Promise<NewOrderLine[]> {
  const result = await db.query<NewOrderLine>(
    `SELECT product_id AS "productId", product_name AS "productName", category,
            unit_price_minor AS "unitPriceMinor", quantity, discount_minor AS "discountMinor",
            net_minor AS "netMinor", vat_minor AS "vatMinor", line_total_minor AS "lineTotalMinor"
       FROM order_lines WHERE order_id = $1 ORDER BY product_name, product_id`,
    [orderId],
  );
  return result.rows;
}

export interface OrderEventRow {
  type: string;
  data: object;
  createdAt: Date;
}

export async function findOrderEvents(db: Db, orderId: string): Promise<OrderEventRow[]> {
  const result = await db.query<OrderEventRow>(
    `SELECT type, data, created_at AS "createdAt"
       FROM order_events WHERE order_id = $1 ORDER BY id`,
    [orderId],
  );
  return result.rows;
}

// Locks the order row so nobody else changes its status until our transaction ends (rule 2).
export async function lockOrderStatus(
  tx: Tx,
  orderId: string,
): Promise<{ paymentStatus: string; customerId: string; couponId: string | null } | null> {
  const result = await tx.query<{
    paymentStatus: string;
    customerId: string;
    couponId: string | null;
  }>(
    `SELECT payment_status AS "paymentStatus", customer_id AS "customerId", coupon_id AS "couponId"
       FROM orders WHERE id = $1 FOR UPDATE`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

export async function setOrderClosed(
  tx: Tx,
  orderId: string,
  status: string,
  at: Date,
): Promise<void> {
  await tx.query("UPDATE orders SET payment_status = $2, closed_at = $3 WHERE id = $1", [
    orderId,
    status,
    at,
  ]);
}

// D-03: stock goes back for every line when an order closes unpaid.
export async function restoreStock(tx: Tx, orderId: string): Promise<void> {
  await tx.query(
    `UPDATE products p SET in_stock = p.in_stock + l.quantity
       FROM order_lines l WHERE l.order_id = $1 AND l.product_id = p.id`,
    [orderId],
  );
}

export async function freeCoupon(tx: Tx, orderId: string): Promise<void> {
  await tx.query("UPDATE coupons SET held_by_order_id = NULL WHERE held_by_order_id = $1", [
    orderId,
  ]);
}

export async function addAbandoned(tx: Tx, customerId: string): Promise<void> {
  await tx.query(
    "UPDATE customers SET abandoned_orders_count = abandoned_orders_count + 1 WHERE id = $1",
    [customerId],
  );
}

// Try again (D-02) needs the customer's email to build the new order like a normal one.
export async function findOrderForRetry(
  db: Db,
  orderId: string,
): Promise<{ paymentStatus: string; email: string; couponCode: string | null } | null> {
  const result = await db.query<{
    paymentStatus: string;
    email: string;
    couponCode: string | null;
  }>(
    `SELECT o.payment_status AS "paymentStatus", c.email, o.coupon_code AS "couponCode"
       FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}
