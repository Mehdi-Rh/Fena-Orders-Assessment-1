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
  await db.query(
    "DELETE FROM coupons WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't10-%')",
  );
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
  it("I-31 customer isolation: the list shows only this email's orders, newest first [F20]", async () => {
    const first = await create(EMAIL_A);
    clock.advanceSeconds(1);
    const second = await create(EMAIL_A);
    const other = await create(EMAIL_B);

    const listB = await request(app).get("/api/orders").set("X-Customer-Email", EMAIL_B);
    const idsB = listB.body.orders.map((o: { id: string }) => o.id);
    expect(idsB).toContain(other.body.id);
    expect(idsB).not.toContain(first.body.id);
    expect(idsB).not.toContain(second.body.id);

    const res = await request(app).get("/api/orders").set("X-Customer-Email", EMAIL_A);
    expect(res.status).toBe(200);
    expect(res.body.orders.map((o: { id: string }) => o.id)).toEqual([
      second.body.id,
      first.body.id,
    ]);
    expect(res.body.orders[0].label.text).toBe("Awaiting payment");
  });

  it("list for an unknown email is a friendly 404 [D-07 #1]", async () => {
    const res = await request(app)
      .get("/api/orders")
      .set("X-Customer-Email", "nobody-t10@example.com");
    expect(res.status).toBe(404);
  });

  it("detail label = Awaiting payment, with lines, totals, events and serverNow [F21, D-07 #13]", async () => {
    const created = await create(EMAIL_A);
    clock.advanceSeconds(60);
    const res = await request(app)
      .get(`/api/orders/${created.body.id}`)
      .set("X-Customer-Email", EMAIL_A);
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
      const res = await request(seasonApp)
        .get(`/api/orders/${created.body.id}`)
        .set("X-Customer-Email", EMAIL_A);
      expect(res.body.label.message).toContain(`Pay before ${payBefore} `);
    }
  });

  it("I-25 list sends itemCount and itemsSummary for every order [T39h]", async () => {
    await request(app)
      .post("/api/orders")
      .send({ email: EMAIL_B, items: [{ productId: PRODUCT, quantity: 3 }] });
    const res = await request(app).get("/api/orders").set("X-Customer-Email", EMAIL_B);
    expect(res.status).toBe(200);
    for (const order of res.body.orders) {
      expect(order.itemsSummary).toMatch(/^T10 Lamp ×\d+$/);
      expect(order.itemCount).toBeGreaterThan(0);
    }
    expect(res.body.orders[0]).toMatchObject({ itemCount: 3, itemsSummary: "T10 Lamp ×3" });
  });

  it("I-24 detail sends the discount as shown incl. VAT; no coupon = 0 [A15, T39e]", async () => {
    await db.query(
      `INSERT INTO coupons (customer_id, code, expired, discount_percentage, category)
       SELECT id, 'T10OFF', false, 10, NULL FROM customers WHERE email = $1`,
      [EMAIL_A],
    );
    const withCoupon = await request(app)
      .post("/api/orders")
      .send({ email: EMAIL_A, items: [{ productId: PRODUCT, quantity: 2 }], couponCode: "T10OFF" });
    expect(withCoupon.status).toBe(201);
    const detail = await request(app)
      .get(`/api/orders/${withCoupon.body.id}`)
      .set("X-Customer-Email", EMAIL_A);
    // 2 x £12.00 shown = £24.00; 10% off £20.00 net = £18.00 + 20% VAT = £21.60 -> saved £2.40
    expect(detail.body.totalMinor).toBe(2160);
    expect(detail.body.discountDisplayMinor).toBe(240);
    const plain = await create(EMAIL_B);
    const plainDetail = await request(app)
      .get(`/api/orders/${plain.body.id}`)
      .set("X-Customer-Email", EMAIL_B);
    expect(plainDetail.body.discountDisplayMinor).toBe(0);
  });

  it("unknown or malformed order id -> 404 [F20]", async () => {
    const unknown = await request(app)
      .get("/api/orders/00000000-0000-4000-8000-000000000000")
      .set("X-Customer-Email", EMAIL_A);
    expect(unknown.status).toBe(404);
    const bad = await request(app).get("/api/orders/not-an-id").set("X-Customer-Email", EMAIL_A);
    expect(bad.status).toBe(404);
    expect(bad.body.error.code).toBe("order_not_found");
  });

  it("I-44 access: someone else's order, or no email, is a 404 on every order route; email case does not matter [F20, review item 4]", async () => {
    const ordersOfA = await create(EMAIL_A);
    const id = ordersOfA.body.id as string;
    const routes = [
      () => request(app).get(`/api/orders/${id}`),
      () => request(app).post(`/api/orders/${id}/cancel`),
      () => request(app).post(`/api/orders/${id}/pay`),
      () => request(app).post(`/api/orders/${id}/refund`),
      () => request(app).post(`/api/orders/${id}/try-again`),
    ];
    for (const route of routes) {
      const asB = await route().set("X-Customer-Email", EMAIL_B);
      expect(asB.status).toBe(404);
      expect(asB.body.error.code).toBe("order_not_found");
      expect((await route()).status).toBe(404); // no email at all
    }
    // Nothing changed: B could not cancel or pay A's order.
    const own = await request(app)
      .get(`/api/orders/${id}`)
      .set("X-Customer-Email", " T10-A@Example.com ");
    expect(own.status).toBe(200);
    expect(own.body.paymentStatus).toBe("pending");
    // The list needs the header; the email is never read from the URL any more.
    expect((await request(app).get("/api/orders").query({ email: EMAIL_A })).status).toBe(400);
  });
});
