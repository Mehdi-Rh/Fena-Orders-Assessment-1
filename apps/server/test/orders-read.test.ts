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
const clock = new FakeClock();
const app = createApp({ db, config, clock });

// Own customers and product, so seed rows stay untouched (test files run in parallel).
const EMAIL_A = "t10-a@example.com";
const EMAIL_B = "t10-b@example.com";
const PRODUCT = "t10-product";

async function cleanUp() {
  const own =
    "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't10-%'))";
  await db.query(`DELETE FROM order_events WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${own}`);
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't10-%')",
  );
  await db.query("DELETE FROM customers WHERE email LIKE 't10-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  for (const email of [EMAIL_A, EMAIL_B]) {
    await db.query(
      `INSERT INTO customers (name, email, delivery_country, order_currency)
       VALUES ('T10', $1, 'GB', 'GBP')`,
      [email],
    );
  }
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T10 Lamp', 50, 1000)`,
    [PRODUCT],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

const create = (email: string) =>
  request(app)
    .post("/api/orders")
    .send({ email, items: [{ productId: PRODUCT, quantity: 2 }] });

describe("T10 list and detail", () => {
  it("list shows only this email's orders, newest first [F20]", async () => {
    const first = await create(EMAIL_A);
    clock.advanceSeconds(1);
    const second = await create(EMAIL_A);
    await create(EMAIL_B);

    const res = await request(app).get("/api/orders").query({ email: EMAIL_A });
    expect(res.status).toBe(200);
    expect(res.body.orders.map((o: { id: string }) => o.id)).toEqual([
      second.body.id,
      first.body.id,
    ]);
    expect(res.body.orders[0].label.text).toBe("Awaiting payment");
  });

  it("list for an unknown email is a friendly 404 [D-07 #1]", async () => {
    const res = await request(app).get("/api/orders").query({ email: "nobody-t10@example.com" });
    expect(res.status).toBe(404);
  });

  it("detail label = Awaiting payment, with lines, totals, events and serverNow [F21, D-07 #13]", async () => {
    const created = await create(EMAIL_A);
    clock.advanceSeconds(60);
    const res = await request(app).get(`/api/orders/${created.body.id}`);
    expect(res.status).toBe(200);
    expect(res.body.label.text).toBe("Awaiting payment");
    expect(res.body.label.message).toMatch(/^\d\d:\d\d left\. Pay before \d\d:\d\d to keep/);
    expect(res.body.actions).toEqual(["pay", "cancel"]);
    expect(res.body.lines).toHaveLength(1);
    expect(res.body.totalMinor).toBe(created.body.totalMinor);
    expect(res.body.events.map((e: { type: string }) => e.type)).toEqual(["created"]);
    expect(res.body.serverNow).toBe(clock.now().toISOString());
    expect(res.body.paymentDeadlineAt).toBe(created.body.paymentDeadlineAt);
  });

  it("I-22 pay before uses London time, in winter and in summer [A06]", async () => {
    // Deadline = created + 10 min. London = UTC in winter, UTC+1 in summer.
    const cases = [
      { at: "2026-01-15T12:00:00Z", payBefore: "12:10" },
      { at: "2026-07-15T12:00:00Z", payBefore: "13:10" },
    ];
    for (const { at, payBefore } of cases) {
      const seasonApp = createApp({ db, config, clock: new FakeClock(new Date(at)) });
      const created = await request(seasonApp)
        .post("/api/orders")
        .send({ email: EMAIL_A, items: [{ productId: PRODUCT, quantity: 1 }] });
      const res = await request(seasonApp).get(`/api/orders/${created.body.id}`);
      expect(res.body.label.message).toContain(`Pay before ${payBefore} `);
    }
  });

  it("unknown or malformed order id -> 404 [F20]", async () => {
    const unknown = await request(app).get("/api/orders/00000000-0000-4000-8000-000000000000");
    expect(unknown.status).toBe(404);
    const bad = await request(app).get("/api/orders/not-an-id");
    expect(bad.status).toBe(404);
    expect(bad.body.error.code).toBe("order_not_found");
  });
});
