import type { Db } from "../../db/pool.js";

export interface CustomerRow {
  id: string;
  name: string;
  email: string;
  deliveryCountry: string;
  currency: string;
}

export interface ProductRow {
  id: string;
  name: string;
  shortDescription: string;
  inStock: number;
  allowBackorder: boolean;
  category: string | null;
  gbpMinor: number | null;
  eurMinor: number | null;
}

export async function findCustomerByEmail(db: Db, email: string): Promise<CustomerRow | null> {
  const result = await db.query<CustomerRow>(
    `SELECT id, name, email, delivery_country AS "deliveryCountry", order_currency AS currency
       FROM customers WHERE email = $1`,
    [email],
  );
  return result.rows[0] ?? null;
}

export async function listProducts(db: Db): Promise<ProductRow[]> {
  const result = await db.query<ProductRow>(
    `SELECT id, name, short_description AS "shortDescription", in_stock AS "inStock",
            allow_selling_when_out_of_stock AS "allowBackorder", category,
            gbp_minor AS "gbpMinor", eur_minor AS "eurMinor"
       FROM products ORDER BY name`,
  );
  return result.rows;
}
