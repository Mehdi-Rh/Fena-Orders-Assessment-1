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
const clock = new FakeClock();

// Own customer, product and coupon (test files share one DB and run in parallel).
const EMAIL = "t11-a@example.com";
const app = asCustomer(createApp({ db, config, clock }), EMAIL);
const PRODUCT = "t11-product";
const items = [{ productId: PRODUCT, quantity: 3 }];

async function cleanUp() {
  const own =
    "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't11-%'))";
  await db.query(`DELETE FROM order_events WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${own}`);
  await db.query(
    "DELETE FROM coupons WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't11-%')",
  );
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't11-%')",
  );
  await db.query("DELETE FROM customers WHERE email LIKE 't11-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  const customer = await db.query<{ id: string }>(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T11', $1, 'GB', 'GBP') RETURNING id`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO coupons (customer_id, code, discount_percentage) VALUES ($1, 'T11OFF', 10)`,
    [customer.rows[0]!.id],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T11 Lamp', 10, 1000)`,
    [PRODUCT],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

describe("T11 cancel", () => {
  it("I-11 cancel puts stock and coupon back at once [F9b, D-09]", async () => {
    const created = await request(app)
      .post("/api/orders")
      .send({ email: EMAIL, items, couponCode: "T11OFF" });
    expect(created.status).toBe(201);
    const stockBefore = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
    expect(stockBefore.rows[0].in_stock).toBe(7);

    const res = await request(app).post(`/api/orders/${created.body.id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.paymentStatus).toBe("cancelled");
    expect(res.body.label.text).toBe("Cancelled");

    const stock = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
    expect(stock.rows[0].in_stock).toBe(10);
    const coupon = await db.query("SELECT held_by_order_id FROM coupons WHERE code = 'T11OFF'");
    expect(coupon.rows[0].held_by_order_id).toBeNull();
    const customer = await db.query(
      "SELECT abandoned_orders_count FROM customers WHERE email = $1",
      [EMAIL],
    );
    expect(customer.rows[0].abandoned_orders_count).toBe(1);
    expect(res.body.events.map((e: { type: string }) => e.type)).toEqual(["created", "cancelled"]);

    // The coupon can be used again straight away.
    const again = await request(app)
      .post("/api/orders")
      .send({ email: EMAIL, items, couponCode: "T11OFF" });
    expect(again.status).toBe(201);
  });

  it("I-11 cancelling twice or after Pay is refused with 409 [D-09]", async () => {
    const created = await request(app).post("/api/orders").send({ email: EMAIL, items });
    await request(app).post(`/api/orders/${created.body.id}/cancel`);
    const second = await request(app).post(`/api/orders/${created.body.id}/cancel`);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("cannot_cancel");

    const other = await request(app).post("/api/orders").send({ email: EMAIL, items });
    await db.query("UPDATE orders SET payment_status = 'processing' WHERE id = $1", [
      other.body.id,
    ]);
    const afterPay = await request(app).post(`/api/orders/${other.body.id}/cancel`);
    expect(afterPay.status).toBe(409);
  });

  it("I-11 unknown order id is 404", async () => {
    const res = await request(app).post("/api/orders/not-an-id/cancel");
    expect(res.status).toBe(404);
  });
});
