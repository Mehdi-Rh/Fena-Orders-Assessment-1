import { afterAll, describe, expect, it } from "vitest";
import { loadDbConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";

const SEED_EMAILS = ["alice.gb@example.com", "brian.ie@example.com", "ciara.ie-gbp@example.com"];

const db = createPool(loadDbConfig().DATABASE_URL_TEST ?? "");
afterAll(() => db.end());

async function counts() {
  const result = await db.query<{ c: number; k: number; p: number }>(
    `SELECT (SELECT count(*) FROM customers)::int AS c, (SELECT count(*) FROM coupons)::int AS k,
            (SELECT count(*) FROM products)::int AS p`,
  );
  return result.rows[0];
}

describe("T03 seed", () => {
  it("T03 seeding twice gives the same row counts [D1]", async () => {
    await seed(db);
    const first = await counts();
    await seed(db);
    expect(await counts()).toEqual(first);
    // Count only the 3 seed customers: other test files share this DB and add their own customers.
    const seeded = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM customers WHERE email = ANY($1)",
      [SEED_EMAILS],
    );
    expect(seeded.rows[0]?.n).toBe(3);
    expect(first?.p).toBeGreaterThanOrEqual(8);
  });

  it("T03 seed covers the special cases of spec section 13", async () => {
    await seed(db);
    const noEur = await db.query("SELECT 1 FROM products WHERE eur_minor IS NULL");
    const backorder = await db.query(
      "SELECT 1 FROM products WHERE in_stock = 0 AND allow_selling_when_out_of_stock",
    );
    const soldOut = await db.query(
      "SELECT 1 FROM products WHERE in_stock = 0 AND NOT allow_selling_when_out_of_stock",
    );
    const expired = await db.query("SELECT 1 FROM coupons WHERE expired");
    expect([noEur.rowCount, backorder.rowCount, soldOut.rowCount, expired.rowCount]).toEqual([
      1, 1, 1, 1,
    ]);
  });
});
