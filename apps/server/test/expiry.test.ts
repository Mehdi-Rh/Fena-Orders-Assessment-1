import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import { expireDueOrders } from "../src/modules/payments/sweep.js";
import { asCustomer } from "./helpers/customer.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
// Clock far in the past: the sweep only touches orders due at this time, so it never
// expires pending orders that other test files created at the normal fake time.
const clock = new FakeClock(new Date("2020-01-01T12:00:00Z"));

const EMAIL = "t13-a@example.com";
const app = asCustomer(createApp({ db, config, clock }), EMAIL);
const PRODUCT = "t13-product";
const items = [{ productId: PRODUCT, quantity: 2 }];

async function cleanUp() {
  const own =
    "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't13-%'))";
  await db.query(`DELETE FROM order_events WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${own}`);
  await db.query(
    "DELETE FROM coupons WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't13-%')",
  );
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't13-%')",
  );
  await db.query("DELETE FROM customers WHERE email LIKE 't13-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  const customer = await db.query<{ id: string }>(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T13', $1, 'GB', 'GBP') RETURNING id`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO coupons (customer_id, code, discount_percentage) VALUES ($1, 'T13OFF', 10)`,
    [customer.rows[0]!.id],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T13 Lamp', 10, 1000)`,
    [PRODUCT],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

describe("T13 expiry sweep", () => {
  it("I-06 expiry puts stock and coupon back and counts abandoned [F13, F8]", async () => {
    const created = await request(app)
      .post("/api/orders")
      .send({ email: EMAIL, items, couponCode: "T13OFF" });
    expect(created.status).toBe(201);

    // Before the deadline nothing happens.
    expect(await expireDueOrders(db, clock)).toBe(0);

    clock.advanceSeconds(config.PAYMENT_WINDOW_SECONDS + 1);
    expect(await expireDueOrders(db, clock)).toBe(1);

    const detail = await request(app).get(`/api/orders/${created.body.id}`);
    expect(detail.body.paymentStatus).toBe("expired");
    expect(detail.body.label.text).toBe("Expired");
    const stock = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
    expect(stock.rows[0].in_stock).toBe(10);
    const coupon = await db.query("SELECT held_by_order_id FROM coupons WHERE code = 'T13OFF'");
    expect(coupon.rows[0].held_by_order_id).toBeNull();
    const customer = await db.query(
      "SELECT abandoned_orders_count FROM customers WHERE email = $1",
      [EMAIL],
    );
    expect(customer.rows[0].abandoned_orders_count).toBe(1);

    // Running again does nothing: the order is already final.
    expect(await expireDueOrders(db, clock)).toBe(0);
  });

  it("I-13 two sweeps at once: each order is expired once [N1, N4]", async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request(app).post("/api/orders").send({ email: EMAIL, items });
      expect(res.status).toBe(201);
    }
    clock.advanceSeconds(config.PAYMENT_WINDOW_SECONDS + 1);

    const [a, b] = await Promise.all([expireDueOrders(db, clock), expireDueOrders(db, clock)]);
    expect(a + b).toBe(3);

    const events = await db.query(
      `SELECT count(*)::int AS n FROM order_events
       WHERE type = 'expired' AND order_id IN
         (SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email = $1))`,
      [EMAIL],
    );
    expect(events.rows[0].n).toBe(4);
    const stock = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
    expect(stock.rows[0].in_stock).toBe(10);
  });
});
