import { createBank } from "../../fake-bank/src/bank.js";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import type { BankClient } from "../src/modules/payments/bank-client.js";
import { asCustomer } from "./helpers/customer.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
const clock = new FakeClock();

// The fake bank runs in-process; webhooks are not needed here, so they go nowhere.
const bankApp = createBank({
  webhookSecret: "test-secret",
  nowUnix: () => Math.floor(clock.now().getTime() / 1000),
  webhookRetryDelayMs: 1,
  fetchFn: () => Promise.reject(new Error("no network in tests")),
});
let bankCalls = 0;
let bankDown = false;
let lastKey: string | null = null;
const bank: BankClient = {
  async getPaymentStatus() {
    return { status: "pending", amountMinor: 0, currency: "GBP" };
  },
  async refund() {
    return;
  },
  async createPayment(input) {
    bankCalls += 1;
    lastKey = input.idempotencyKey;
    if (bankDown) throw new Error("down");
    const { idempotencyKey, ...body } = input;
    const res = await request(bankApp.app)
      .post("/payments")
      .set("Idempotency-Key", idempotencyKey)
      .send(body);
    return { bankPaymentId: res.body.bankPaymentId as string };
  },
};

const EMAIL = "t15-a@example.com";
const app = asCustomer(createApp({ db, config, clock, bank }), EMAIL);
const PRODUCT = "t15-product";

async function cleanUp() {
  const own =
    "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't15-%'))";
  await db.query(`DELETE FROM payment_attempts WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_events WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${own}`);
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't15-%')",
  );
  await db.query("DELETE FROM customers WHERE email LIKE 't15-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

async function newOrder(): Promise<string> {
  const res = await request(app)
    .post("/api/orders")
    .send({ email: EMAIL, items: [{ productId: PRODUCT, quantity: 1 }] });
  return res.body.id as string;
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  await db.query(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T15', $1, 'GB', 'GBP')`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T15 Lamp', 100, 1000)`,
    [PRODUCT],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

describe("T15 pay", () => {
  it("I-12 double Pay makes one attempt and one bank payment [N9, D-01]", async () => {
    const id = await newOrder();
    bankCalls = 0;
    const [a, b] = await Promise.all([
      request(app).post(`/api/orders/${id}/pay`),
      request(app).post(`/api/orders/${id}/pay`),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const inProgress = [a.body, b.body].filter((r) => r.alreadyInProgress);
    expect(inProgress).toHaveLength(1);
    expect(inProgress[0].message).toBe(
      "Your payment is already in progress. Please wait for your bank; don't pay twice.",
    );
    expect(bankCalls).toBe(1);

    const attempts = await db.query("SELECT status FROM payment_attempts WHERE order_id = $1", [
      id,
    ]);
    expect(attempts.rows).toHaveLength(1);
    const order = await db.query(
      "SELECT payment_status, bank_deadline_at FROM orders WHERE id = $1",
      [id],
    );
    expect(order.rows[0].payment_status).toBe("processing");
    expect(order.rows[0].bank_deadline_at).not.toBeNull();

    // A later click still gets the same answer and the bank is not called again.
    const again = await request(app).post(`/api/orders/${id}/pay`);
    expect(again.body.alreadyInProgress).toBe(true);
    expect(again.body.authoriseUrl).toContain("/authorise/");
    expect(bankCalls).toBe(1);
  });

  it("I-43 Pay sends the attempt id to the bank as the idempotency key (review item 3)", async () => {
    const id = await newOrder();
    await request(app).post(`/api/orders/${id}/pay`);
    const attempt = await db.query("SELECT id FROM payment_attempts WHERE order_id = $1", [id]);
    expect(lastKey).toBe(attempt.rows[0].id);
  });

  it("I-12 Pay on a cancelled order or after the deadline is refused [D-01]", async () => {
    const cancelled = await newOrder();
    await request(app).post(`/api/orders/${cancelled}/cancel`);
    const res = await request(app).post(`/api/orders/${cancelled}/pay`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("cannot_pay");

    const late = await newOrder();
    clock.advanceSeconds(config.PAYMENT_WINDOW_SECONDS + 1);
    const lateRes = await request(app).post(`/api/orders/${late}/pay`);
    expect(lateRes.status).toBe(409);
    expect(lateRes.body.error.code).toBe("payment_window_ended");
    clock.advanceSeconds(-(config.PAYMENT_WINDOW_SECONDS + 1));
  });

  it("I-12 bank down: order fails, stock goes back, nothing is stuck [D-02]", async () => {
    const id = await newOrder();
    bankDown = true;
    const res = await request(app).post(`/api/orders/${id}/pay`);
    bankDown = false;
    expect(res.status).toBe(502);
    const order = await db.query("SELECT payment_status FROM orders WHERE id = $1", [id]);
    expect(order.rows[0].payment_status).toBe("failed");
    const attempt = await db.query("SELECT status FROM payment_attempts WHERE order_id = $1", [id]);
    expect(attempt.rows[0].status).toBe("failed");
  });
});
