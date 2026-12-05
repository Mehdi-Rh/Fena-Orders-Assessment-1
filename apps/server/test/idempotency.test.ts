import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
const app = createApp({ db, config, clock: new FakeClock() });

// Own customer, product and coupon (test files share one DB and run in parallel).
const EMAIL = "t35-a@example.com";
const PRODUCT = "t35-product";
const items = [{ productId: PRODUCT, quantity: 2 }];

async function cleanUp() {
  const own =
    "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't35-%'))";
  await db.query(`DELETE FROM order_events WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${own}`);
  await db.query(
    "DELETE FROM coupons WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't35-%')",
  );
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't35-%')",
  );
  await db.query("DELETE FROM customers WHERE email LIKE 't35-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  await db.query<{ id: string }>(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T35', $1, 'GB', 'GBP') RETURNING id`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T35 Lamp', 10, 1000)`,
    [PRODUCT],
  );
});

afterAll(async () => {
  await cleanUp();
  await db.end();
});

describe("T35 idempotency key", () => {
  it("I-19 same key returns the same order and takes stock once [N9]", async () => {
    const send = () =>
      request(app)
        .post("/api/orders")
        .set("Idempotency-Key", "key-1")
        .send({ email: EMAIL, items });
    const first = await send();
    const second = await send();
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    const stock = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
    expect(stock.rows[0].in_stock).toBe(8);
  });

  it("I-19 two requests at the same time with one key make one order [N9]", async () => {
    const send = () =>
      request(app)
        .post("/api/orders")
        .set("Idempotency-Key", "key-2")
        .send({ email: EMAIL, items });
    const [a, b] = await Promise.all([send(), send()]);
    expect(a.body.id).toBe(b.body.id);
    const count = await db.query(
      "SELECT count(*)::int AS n FROM orders WHERE idempotency_key = 'key-2'",
    );
    expect(count.rows[0].n).toBe(1);
  });

  it("I-19 no key or a different key makes a new order [N9]", async () => {
    const a = await request(app).post("/api/orders").send({ email: EMAIL, items });
    const b = await request(app).post("/api/orders").send({ email: EMAIL, items });
    const c = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", "key-3")
      .send({ email: EMAIL, items });
    expect(new Set([a.body.id, b.body.id, c.body.id]).size).toBe(3);
  });
});
