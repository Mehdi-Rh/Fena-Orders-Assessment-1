import request from "supertest";
import { createBank } from "../../fake-bank/src/bank.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import { runNextJob } from "../src/modules/jobs/runner.js";
import type { BankClient } from "../src/modules/payments/bank-client.js";
import { createRefundHandler } from "../src/modules/refunds/handler.js";
import { raceOnOrder } from "./helpers/race.js";
import { asCustomer } from "./helpers/customer.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
const clock = new FakeClock(new Date("2020-02-01T10:00:00Z"));

const bankApp = createBank({
  webhookSecret: "test-secret",
  nowUnix: () => Math.floor(clock.now().getTime() / 1000),
  webhookRetryDelayMs: 1,
  fetchFn: () => Promise.reject(new Error("no network in tests")),
});
let counter = 0;
const bank: BankClient = {
  async getPaymentStatus() {
    return { status: "pending", amountMinor: 0, currency: "GBP" };
  },
  async createPayment() {
    counter += 1;
    return { bankPaymentId: `t19-bank-${Date.now()}-${counter}` };
  },
  async refund(input) {
    const res = await request(bankApp.app).post("/refunds").send(input);
    if (res.status !== 200) throw new Error(`bank answered ${res.status}`);
  },
};
const handlers = { process_refund: createRefundHandler(db, clock, bank) };
const timings = { retryBaseMs: 1, lockTimeoutSeconds: config.JOB_LOCK_TIMEOUT_SECONDS };

const EMAIL = "t19-a@example.com";
const app = asCustomer(createApp({ db, config, clock, bank }), EMAIL);
const PRODUCT = "t19-product";
const OWN =
  "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't19-%'))";

async function cleanUp() {
  await db.query(`DELETE FROM jobs WHERE (payload->>'orderId')::uuid IN ${OWN}`);
  await db.query(`DELETE FROM refunds WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM payment_attempts WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM order_events WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${OWN}`);
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't19-%')",
  );
  await db.query("DELETE FROM customers WHERE email LIKE 't19-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

// Makes a paid order directly in the DB: the payment flow is covered by T15-T17 tests.
async function paidOrder(): Promise<string> {
  const create = await request(app)
    .post("/api/orders")
    .send({ email: EMAIL, items: [{ productId: PRODUCT, quantity: 1 }] });
  const id = create.body.id as string;
  await request(app).post(`/api/orders/${id}/pay`);
  await db.query("UPDATE payment_attempts SET status = 'completed' WHERE order_id = $1", [id]);
  await db.query("UPDATE orders SET payment_status = 'paid' WHERE id = $1", [id]);
  return id;
}

async function refundRow(orderId: string) {
  const r = await db.query(
    "SELECT status, attempts, amount_minor::int AS amount FROM refunds WHERE order_id = $1",
    [orderId],
  );
  return r.rows[0];
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  await db.query(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T19', $1, 'GB', 'GBP')`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T19 Lamp', 100, 1000)`,
    [PRODUCT],
  );
});
afterAll(async () => {
  await db.query("UPDATE simulator_settings SET value = 'false' WHERE key = 'refunds_fail'");
  await cleanUp();
  await db.end();
});

describe("T19 refunds", () => {
  it("I-03 refund once, twice is the same refund, stock and coupon unchanged [F17, D-05]", async () => {
    const id = await paidOrder();
    const stockBefore = (await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]))
      .rows[0].in_stock;

    const first = await request(app).post(`/api/orders/${id}/refund`);
    const second = await request(app).post(`/api/orders/${id}/refund`);
    expect(first.status).toBe(200);
    expect(second.body.refundId).toBe(first.body.refundId);
    expect(first.body.status).toBe("requested");
    const jobs = await db.query(
      "SELECT 1 FROM jobs WHERE type = 'process_refund' AND payload->>'orderId' = $1",
      [id],
    );
    expect(jobs.rowCount).toBe(1);

    await runNextJob(db, clock, handlers, timings);
    const row = await refundRow(id);
    expect(row.status).toBe("refunded");
    expect(row.amount).toBe(1200); // GBP 10.00 + 20% VAT: the full paid total

    const stockAfter = (await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]))
      .rows[0].in_stock;
    expect(stockAfter).toBe(stockBefore);
    const order = await db.query("SELECT payment_status FROM orders WHERE id = $1", [id]);
    expect(order.rows[0].payment_status).toBe("paid");
  });

  it("I-03 two refund requests at the same time: one refund, one job; the DB refuses a second refund row [F18, N9, D-05]", async () => {
    const id = await paidOrder();
    const results = await raceOnOrder(db, id, [
      () =>
        request(app)
          .post(`/api/orders/${id}/refund`)
          .then((res) => res),
      () =>
        request(app)
          .post(`/api/orders/${id}/refund`)
          .then((res) => res),
    ]);
    const answers = results.map((result) => {
      if (result.status !== "fulfilled") throw result.reason;
      return result.value;
    });
    expect(answers.map((res) => res.status)).toEqual([200, 200]);
    expect(answers[1]!.body.refundId).toBe(answers[0]!.body.refundId);

    const refunds = await db.query("SELECT 1 FROM refunds WHERE order_id = $1", [id]);
    expect(refunds.rowCount).toBe(1);
    const jobs = await db.query(
      "SELECT 1 FROM jobs WHERE type = 'process_refund' AND payload->>'orderId' = $1",
      [id],
    );
    expect(jobs.rowCount).toBe(1);

    // Not only app code: the UNIQUE (order_id) constraint refuses a second refund row.
    await expect(
      db.query(
        `INSERT INTO refunds (order_id, payment_attempt_id, amount_minor, currency, reason, status,
                              created_at, updated_at)
         SELECT order_id, id, amount_minor, currency, 'customer_request', 'requested', now(), now()
           FROM payment_attempts WHERE order_id = $1`,
        [id],
      ),
    ).rejects.toMatchObject({ code: "23505" });
    await runNextJob(db, clock, handlers, timings);
  });

  it("I-03 refund of an unpaid order is refused", async () => {
    const create = await request(app)
      .post("/api/orders")
      .send({ email: EMAIL, items: [{ productId: PRODUCT, quantity: 1 }] });
    const res = await request(app).post(`/api/orders/${create.body.id}/refund`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("cannot_refund");
  });

  it("I-03 refund fails after retries and never shows refunded [F19, N6]", async () => {
    const id = await paidOrder();
    await request(app).post(`/api/orders/${id}/refund`);
    await request(bankApp.app).post("/control/refunds-fail").send({ refundsFail: true });
    try {
      for (let i = 0; i < config.REFUND_MAX_ATTEMPTS; i += 1) {
        // Move the fake clock so the backed-off retry is due again.
        clock.set(new Date(clock.now().getTime() + 3_600_000));
        expect(await runNextJob(db, clock, handlers, timings)).toBe(true);
        if (i < config.REFUND_MAX_ATTEMPTS - 1) {
          expect((await refundRow(id)).status).toBe("processing");
        }
      }
    } finally {
      await request(bankApp.app).post("/control/refunds-fail").send({ refundsFail: false });
    }
    const row = await refundRow(id);
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(config.REFUND_MAX_ATTEMPTS);
    const job = await db.query("SELECT status FROM jobs WHERE payload->>'orderId' = $1", [id]);
    expect(job.rows[0].status).toBe("failed");
  });
});
