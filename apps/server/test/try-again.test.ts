import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import { asCustomer } from "./helpers/customer.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });

// Own customer, product and coupon (test files share one DB and run in parallel).
const EMAIL = "t20-a@example.com";
const app = asCustomer(createApp({ db, config, clock: new FakeClock() }), EMAIL);
const PRODUCT = "t20-product";
const items = [{ productId: PRODUCT, quantity: 2 }];

async function cleanUp() {
  const own =
    "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't20-%'))";
  await db.query(`DELETE FROM order_events WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${own}`);
  await db.query(
    "DELETE FROM coupons WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't20-%')",
  );
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't20-%')",
  );
  await db.query("DELETE FROM customers WHERE email LIKE 't20-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  const customer = await db.query<{ id: string }>(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T20', $1, 'GB', 'GBP') RETURNING id`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO coupons (customer_id, code, discount_percentage) VALUES ($1, 'T20OFF', 10)`,
    [customer.rows[0]!.id],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T20 Lamp', 10, 1000)`,
    [PRODUCT],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

describe("T20 try again", () => {
  it("I-18 try again reports a changed price and links the old order [D-02]", async () => {
    const created = await request(app)
      .post("/api/orders")
      .send({ email: EMAIL, items, couponCode: "T20OFF" });
    await request(app).post(`/api/orders/${created.body.id}/cancel`);
    await db.query("UPDATE products SET gbp_minor = 1200 WHERE id = $1", [PRODUCT]);

    const res = await request(app).post(`/api/orders/${created.body.id}/try-again`);
    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(created.body.id);
    expect(res.body.retryOfOrderId).toBe(created.body.id);
    expect(res.body.paymentStatus).toBe("pending");
    expect(res.body.coupon.code).toBe("T20OFF");
    expect(res.body.lines[0].unitPriceMinor).toBe(1200);
    expect(res.body.changes).toHaveLength(1);
    expect(res.body.changes[0].message).toBe(
      "The T20 Lamp is now £12.00 (was £10.00). Please check the new total before you pay.",
    );
    const row = await db.query("SELECT retry_of_order_id FROM orders WHERE id = $1", [res.body.id]);
    expect(row.rows[0].retry_of_order_id).toBe(created.body.id);
  });

  it("I-18 try again is refused for an order that is still open or paid [D-02]", async () => {
    const created = await request(app).post("/api/orders").send({ email: EMAIL, items });
    const res = await request(app).post(`/api/orders/${created.body.id}/try-again`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("cannot_try_again");
    const missing = await request(app).post("/api/orders/not-a-uuid/try-again");
    expect(missing.status).toBe(404);
  });
});
