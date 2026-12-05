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
}

// Returns the new order id, or null if the reference is already taken (caller tries another one).
export async function insertOrder(tx: Tx, order: NewOrder): Promise<string | null> {
  const result = await tx.query<{ id: string }>(
    `INSERT INTO orders (reference, customer_id, currency, delivery_country, vat_rate_bp,
                         coupon_code, coupon_id, subtotal_minor, discount_minor, vat_minor,
                         total_minor, payment_status, created_at, payment_deadline_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'pending', $12, $13)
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
    ],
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
