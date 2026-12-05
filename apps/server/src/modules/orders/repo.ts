import type { CouponRecord } from "@orders/shared";
import type { Db } from "../../db/pool.js";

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
