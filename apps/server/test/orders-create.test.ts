import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
const clock = new FakeClock();
const app = createApp({ db, config, clock });

// This file creates its own customer, products and coupons, so it never disturbs the seed data
// that other test files read at the same time.
const EMAIL = "t09-buyer@example.com";
const EMAIL_2 = "t09-buyer@example.com"; // same customer twice is fine: several open orders (D-07 #8)

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  await db.query(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T09 Buyer', $1, 'GB', 'GBP')`,
    [EMAIL],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

async function cleanUp() {
  const own =
    "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email = $1))";
  await db.query(`UPDATE coupons SET held_by_order_id = NULL WHERE held_by_order_id IN ${own}`, [
    EMAIL,
  ]);
  await db.query(`DELETE FROM order_events WHERE order_id IN ${own}`, [EMAIL]);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${own}`, [EMAIL]);
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email = $1)",
    [EMAIL],
  );
  await db.query(
    "DELETE FROM coupons WHERE customer_id IN (SELECT id FROM customers WHERE email = $1)",
    [EMAIL],
  );
  await db.query("DELETE FROM customers WHERE email = $1", [EMAIL]);
  await db.query("DELETE FROM products WHERE id LIKE 't09-%'");
}

beforeEach(async () => {
  await db.query(
    "DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email = $1))",
    [EMAIL],
  );
  await db.query(
    "UPDATE coupons SET held_by_order_id = NULL WHERE customer_id IN (SELECT id FROM customers WHERE email = $1)",
    [EMAIL],
  );
  await db.query(
    "DELETE FROM order_lines WHERE order_id IN (SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email = $1))",
    [EMAIL],
  );
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email = $1)",
    [EMAIL],
  );
  await db.query(
    "DELETE FROM coupons WHERE customer_id IN (SELECT id FROM customers WHERE email = $1)",
    [EMAIL],
  );
  await db.query(
    `INSERT INTO coupons (customer_id, code, discount_percentage)
     SELECT id, 'T09SAVE', 10 FROM customers WHERE email = $1`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO coupons (customer_id, code, discount_percentage, expired)
     SELECT id, 'T09OLD', 15, true FROM customers WHERE email = $1`,
    [EMAIL],
  );
});

async function stockProduct(
  stock: number,
  backorder = false,
): Promise<{ id: string; name: string }> {
  const id = backorder ? "t09-backorder" : "t09-product";
  await db.query("DELETE FROM products WHERE id = $1", [id]);
  await db.query(
    `INSERT INTO products (id, name, in_stock, allow_selling_when_out_of_stock, gbp_minor)
     VALUES ($1, 'T09 Lamp', $2, $3, 1999)`,
    [id, stock, backorder],
  );
  return { id, name: "T09 Lamp" };
}

const create = (body: object) => request(app).post("/api/orders").send(body);

describe("T09 create order", () => {
  it("I-01 last item: two orders at once, exactly one wins, stock = 0 [N3]", async () => {
    const p = await stockProduct(1);
    const items = [{ productId: p.id, quantity: 1 }];
    const [a, b] = await Promise.all([
      create({ email: EMAIL, items }),
      create({ email: EMAIL_2, items }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const lost = a.status === 409 ? a : b;
    expect(lost.body.error.message).toBe(
      `Sorry, only 0 ${p.name} are left. We updated your basket. Please check the new total.`,
    );
    const stock = await db.query("SELECT in_stock FROM products WHERE id = $1", [p.id]);
    expect(stock.rows[0].in_stock).toBe(0);
    const orders = await db.query("SELECT count(*)::int AS n FROM orders");
    expect(orders.rows[0].n).toBe(1); // the losing order was rolled back
  });

  it("I-02 coupon twice: one order gets it, the other is refused [N3, D-04]", async () => {
    const p = await stockProduct(10);
    const items = [{ productId: p.id, quantity: 1 }];
    const body = { email: EMAIL, items, couponCode: "T09SAVE" };
    const [a, b] = await Promise.all([create(body), create(body)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const lost = a.status === 409 ? a : b;
    expect(lost.body.error.message).toContain("already used in another open order");
    const held = await db.query("SELECT held_by_order_id FROM coupons WHERE code = 'T09SAVE'");
    expect(held.rows.filter((r) => r.held_by_order_id !== null)).toHaveLength(1);
    const stock = await db.query("SELECT in_stock FROM products WHERE id = $1", [p.id]);
    expect(stock.rows[0].in_stock).toBe(9); // the refused order did not take stock
  });

  it("I-14 never trust the client: price, total and status are ignored [N10]", async () => {
    const p = await stockProduct(10);
    const res = await create({
      email: EMAIL,
      items: [{ productId: p.id, quantity: 2, unitPriceMinor: 1, totalMinor: 1 }],
      totalMinor: 1,
      paymentStatus: "paid",
      status: "paid",
    });
    expect(res.status).toBe(201);
    expect(res.body.paymentStatus).toBe("pending");
    expect(res.body.totalMinor).toBeGreaterThan(1);
    const row = await db.query("SELECT payment_status, total_minor FROM orders WHERE id = $1", [
      res.body.id,
    ]);
    expect(row.rows[0].payment_status).toBe("pending");
    expect(row.rows[0].total_minor).toBe(res.body.totalMinor);
  });

  it("T09 order, lines, event and deadline are stored; reference has the right format [F6]", async () => {
    const p = await stockProduct(10);
    const res = await create({ email: EMAIL, items: [{ productId: p.id, quantity: 3 }] });
    expect(res.status).toBe(201);
    expect(res.body.reference).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    const deadline =
      new Date(res.body.paymentDeadlineAt).getTime() - new Date(res.body.createdAt).getTime();
    expect(deadline).toBe(config.PAYMENT_WINDOW_SECONDS * 1000);
    const lines = await db.query("SELECT quantity FROM order_lines WHERE order_id = $1", [
      res.body.id,
    ]);
    expect(lines.rows).toEqual([{ quantity: 3 }]);
    const events = await db.query("SELECT type FROM order_events WHERE order_id = $1", [
      res.body.id,
    ]);
    expect(events.rows).toEqual([{ type: "created" }]);
  });

  it("T09 backorder product can go below zero [F8]", async () => {
    const { id } = await stockProduct(0, true);
    const res = await create({ email: EMAIL, items: [{ productId: id, quantity: 2 }] });
    expect(res.status).toBe(201);
    const stock = await db.query("SELECT in_stock FROM products WHERE id = $1", [id]);
    expect(stock.rows[0].in_stock).toBe(-2);
  });

  it("T09 a coupon that cannot be used refuses the order", async () => {
    const p = await stockProduct(10);
    const res = await create({
      email: EMAIL,
      items: [{ productId: p.id, quantity: 1 }],
      couponCode: "T09OLD",
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("This coupon has expired.");
  });
});
