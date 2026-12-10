import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { loadDbConfig } from "../config.js";
import { createPool, withTransaction, type Db } from "./pool.js";

const seedDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../../seed");

const category = z.enum(["furniture", "electronics"]).nullable();

const customerSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().transform((email) => email.toLowerCase()),
  deliveryCountry: z.enum(["GB", "IE"]),
  orderCurrency: z.enum(["GBP", "EUR"]),
  completedOrdersCount: z.number().int(),
  abandonedOrdersCount: z.number().int(),
  discountCoupons: z.array(
    z.object({
      code: z.string(),
      expired: z.boolean(),
      discountPercentage: z.number().int(),
      category,
    }),
  ),
});

const productSchema = z.object({
  id: z.string(),
  name: z.string(),
  shortDescription: z.string(),
  inStock: z.number().int(),
  allowSellingWhenOutOfStock: z.boolean(),
  category,
  // Same shape as the brief (6.2): prices sit in priceList, each currency is optional.
  priceList: z.object({
    gbpMinor: z.number().int().nonnegative().optional(),
    eurMinor: z.number().int().nonnegative().optional(),
  }),
});

async function readJson<T>(file: string, schema: z.ZodType<T>): Promise<T[]> {
  const text = await readFile(path.join(seedDir, file), "utf8");
  return z.array(schema).parse(JSON.parse(text));
}

// A02: seeding again updates the static data, but keeps live state
// (stock, order counters, coupon held/used) so a re-seed never undoes real activity.
export async function seed(
  db: Db,
): Promise<{ customers: number; coupons: number; products: number }> {
  const customers = await readJson("customers.json", customerSchema);
  const products = await readJson("products.json", productSchema);
  let couponCount = 0;

  await withTransaction(db, async (tx) => {
    for (const c of customers) {
      await tx.query(
        `INSERT INTO customers (id, name, email, delivery_country, order_currency, completed_orders_count, abandoned_orders_count)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET name = $2, email = $3, delivery_country = $4, order_currency = $5`,
        [
          c.id,
          c.name,
          c.email,
          c.deliveryCountry,
          c.orderCurrency,
          c.completedOrdersCount,
          c.abandonedOrdersCount,
        ],
      );
      for (const coupon of c.discountCoupons) {
        await tx.query(
          `INSERT INTO coupons (customer_id, code, expired, discount_percentage, category)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (customer_id, code) DO UPDATE SET expired = $3, discount_percentage = $4, category = $5`,
          [c.id, coupon.code, coupon.expired, coupon.discountPercentage, coupon.category],
        );
        couponCount += 1;
      }
    }
    for (const p of products) {
      await tx.query(
        `INSERT INTO products (id, name, short_description, in_stock, allow_selling_when_out_of_stock, category, gbp_minor, eur_minor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET name = $2, short_description = $3, allow_selling_when_out_of_stock = $5,
           category = $6, gbp_minor = $7, eur_minor = $8`,
        [
          p.id,
          p.name,
          p.shortDescription,
          p.inStock,
          p.allowSellingWhenOutOfStock,
          p.category,
          p.priceList.gbpMinor ?? null,
          p.priceList.eurMinor ?? null,
        ],
      );
    }
  });
  return { customers: customers.length, coupons: couponCount, products: products.length };
}

async function main(): Promise<void> {
  const db = createPool(loadDbConfig().DATABASE_URL);
  try {
    const counts = await seed(db);
    console.log(
      `Seeded ${counts.customers} customers, ${counts.coupons} coupons, ${counts.products} products`,
    );
  } finally {
    await db.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
