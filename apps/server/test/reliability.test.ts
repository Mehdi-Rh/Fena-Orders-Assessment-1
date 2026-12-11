import { signWebhook } from "@orders/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import { createEmailHandler, type MailTransport } from "../src/modules/email/handler.js";
import { runNextJob } from "../src/modules/jobs/runner.js";
import type { BankClient, RefundInput } from "../src/modules/payments/bank-client.js";
import { expireDueOrders } from "../src/modules/payments/sweep.js";
import { createRefundHandler } from "../src/modules/refunds/handler.js";
import { asCustomer } from "./helpers/customer.js";

// Worker crashes, restarts and jobs that run twice. The queue promises AT-LEAST-ONCE processing,
// so every handler must be safe to run twice (idempotent).
const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
// The real 10-minute rule (PAYMENT_WINDOW_SECONDS = 600), whatever .env says.
const config = loadConfig({
  ...process.env,
  DATABASE_URL: testUrl,
  WEBHOOK_SECRET: "test-secret",
  PAYMENT_WINDOW_SECONDS: "600",
});
// 2019: our sweeps and job runs only see rows made by this file (other files use later times).
const clock = new FakeClock(new Date("2019-06-03T09:00:00Z"));

let paymentCounter = 0;
const bankRefunds: RefundInput[] = [];
const bank: BankClient = {
  async createPayment() {
    paymentCounter += 1;
    return { bankPaymentId: `trel-bank-${Date.now()}-${paymentCounter}` };
  },
  async getPaymentStatus() {
    return { status: "pending", amountMinor: 0, currency: "GBP" };
  },
  async refund(input) {
    bankRefunds.push(input);
  },
};
const timings = { retryBaseMs: 1, lockTimeoutSeconds: config.JOB_LOCK_TIMEOUT_SECONDS };

const EMAIL = "trel-a@example.com";
const app = asCustomer(createApp({ db, config, clock, bank }), EMAIL);
const PRODUCT = "trel-product";
const COUPON = "TRELOFF";
const CUSTOMERS = "(SELECT id FROM customers WHERE email LIKE 'trel-%')";
const OWN = `(SELECT id FROM orders WHERE customer_id IN ${CUSTOMERS})`;

async function cleanUp() {
  await db.query(`DELETE FROM emails WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM jobs WHERE payload->>'orderId' IN (SELECT id::text FROM ${OWN} o)`);
  await db.query(`DELETE FROM refunds WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM payment_attempts WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM order_events WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${OWN}`);
  await db.query(`UPDATE coupons SET held_by_order_id = NULL, used_by_order_id = NULL
                   WHERE customer_id IN ${CUSTOMERS}`);
  await db.query(`DELETE FROM orders WHERE customer_id IN ${CUSTOMERS}`);
  await db.query(`DELETE FROM coupons WHERE customer_id IN ${CUSTOMERS}`);
  await db.query("DELETE FROM customers WHERE email LIKE 'trel-%'");
  await db.query("DELETE FROM webhook_events WHERE event_id LIKE 'trel-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  const customer = await db.query<{ id: string }>(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('Trel', $1, 'GB', 'GBP') RETURNING id`,
    [EMAIL],
  );
  await db.query(
    "INSERT INTO coupons (customer_id, code, discount_percentage) VALUES ($1, $2, 10)",
    [customer.rows[0]!.id, COUPON],
  );
  await db.query(
    "INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'Trel Lamp', 100, 1000)",
    [PRODUCT],
  );
});
afterAll(async () => {
  await db.query("UPDATE simulator_settings SET value = 'false' WHERE key = 'email_fails'");
  await cleanUp();
  await db.end();
});

async function createOrder(withCoupon = false): Promise<string> {
  const res = await request(app)
    .post("/api/orders")
    .send({
      email: EMAIL,
      items: [{ productId: PRODUCT, quantity: 2 }],
      ...(withCoupon ? { couponCode: COUPON } : {}),
    });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

let eventCounter = 0;
// The real paid path: Pay, then a signed "completed" webhook (saves the email job, outbox).
async function paidOrder(): Promise<string> {
  const id = await createOrder();
  await request(app).post(`/api/orders/${id}/pay`).expect(200);
  const attempt = await db.query(
    "SELECT bank_payment_id, amount_minor FROM payment_attempts WHERE order_id = $1",
    [id],
  );
  const body = JSON.stringify({
    eventId: `trel-ev-${(eventCounter += 1)}-${Date.now()}`,
    type: "payment.completed",
    bankPaymentId: attempt.rows[0].bank_payment_id,
    orderId: id,
    amountMinor: attempt.rows[0].amount_minor,
    currency: "GBP",
  });
  const header = signWebhook("test-secret", body, Math.floor(clock.now().getTime() / 1000));
  await request(app)
    .post("/webhooks/bank")
    .set("Content-Type", "application/json")
    .set("X-Bank-Signature", header)
    .send(body)
    .expect(200);
  return id;
}

async function one(sql: string, params: unknown[]) {
  return (await db.query(sql, params)).rows[0];
}

async function stock(): Promise<number> {
  return (await one("SELECT in_stock FROM products WHERE id = $1", [PRODUCT])).in_stock;
}

async function abandoned(): Promise<number> {
  return (await one("SELECT abandoned_orders_count AS n FROM customers WHERE email = $1", [EMAIL]))
    .n;
}

async function waitUntil(check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200 && !check(); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(check()).toBe(true);
}

// Fails the SQL step that writes the given event for one order, like a crash at that point.
async function withCrashOn(orderId: string, eventType: string, run: () => Promise<unknown>) {
  const name = `trel_crash_${orderId.replaceAll("-", "")}`;
  await db.query(
    `CREATE FUNCTION ${name}() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'worker crashed'; END; $$ LANGUAGE plpgsql`,
  );
  await db.query(
    `CREATE TRIGGER ${name} BEFORE INSERT ON order_events FOR EACH ROW
     WHEN (NEW.order_id = '${orderId}' AND NEW.type = '${eventType}') EXECUTE FUNCTION ${name}()`,
  );
  try {
    await run();
  } finally {
    await db.query(`DROP TRIGGER ${name} ON order_events`);
    await db.query(`DROP FUNCTION ${name}()`);
  }
}

describe("worker crashes and restarts", () => {
  it("I-28 refund worker dies after calling the bank: on restart the job is picked up again, still ONE refund [N4, D-05]", async () => {
    const id = await paidOrder();
    // The email job is not what this test is about.
    await db.query("UPDATE jobs SET status = 'done' WHERE payload->>'orderId' = $1", [id]);
    await request(app).post(`/api/orders/${id}/refund`).expect(200);

    // Worker 1 claims the refund job and calls the bank, then the process dies:
    // the bank call never returns, so nothing after it runs (no "refunded", no "done").
    const dyingBank: BankClient = {
      ...bank,
      refund: (input) => {
        bankRefunds.push(input);
        return new Promise<void>(() => {});
      },
    };
    const before = bankRefunds.length;
    void runNextJob(
      db,
      clock,
      { process_refund: createRefundHandler(db, clock, dyingBank) },
      timings,
    );
    await waitUntil(() => bankRefunds.length === before + 1);

    // Restart: a new worker, an hour later.
    clock.advanceSeconds(3600);
    const handlers = { process_refund: createRefundHandler(db, clock, bank) };
    expect(await runNextJob(db, clock, handlers, timings)).toBe(true);

    expect((await one("SELECT status FROM refunds WHERE order_id = $1", [id])).status).toBe(
      "refunded",
    );
    expect((await db.query("SELECT 1 FROM refunds WHERE order_id = $1", [id])).rowCount).toBe(1);
    const job = await one(
      "SELECT status FROM jobs WHERE type = 'process_refund' AND payload->>'orderId' = $1",
      [id],
    );
    expect(job.status).toBe("done");
    // Both bank calls carry the same refund id, so the bank can drop the repeat (idempotency key).
    const calls = bankRefunds.slice(before);
    expect(new Set(calls.map((call) => call.refundId)).size).toBe(1);
  });

  it("I-29 expiry crashes before it is done: nothing half-saved; rerun expires once, stock and coupon back once [N4, D-03, D-04]", async () => {
    const stockAtStart = await stock();
    const abandonedAtStart = await abandoned();
    const id = await createOrder(true);
    clock.advanceSeconds(config.PAYMENT_WINDOW_SECONDS);

    // The sweep dies on its last step (writing the "expired" event): the transaction rolls back.
    await withCrashOn(id, "expired", async () => {
      await expect(expireDueOrders(db, clock)).rejects.toThrow("worker crashed");
    });
    expect(
      (await one("SELECT payment_status FROM orders WHERE id = $1", [id])).payment_status,
    ).toBe("pending");
    expect(await stock()).toBe(stockAtStart - 2);
    expect(
      (await one("SELECT held_by_order_id FROM coupons WHERE code = $1", [COUPON]))
        .held_by_order_id,
    ).toBe(id);
    expect(await abandoned()).toBe(abandonedAtStart);

    // Restarted worker: expires it once.
    expect(await expireDueOrders(db, clock)).toBe(1);
    // And a second run (e.g. two restarts) changes nothing.
    expect(await expireDueOrders(db, clock)).toBe(0);

    expect(
      (await one("SELECT payment_status FROM orders WHERE id = $1", [id])).payment_status,
    ).toBe("expired");
    expect(await stock()).toBe(stockAtStart);
    expect(
      (await one("SELECT held_by_order_id FROM coupons WHERE code = $1", [COUPON]))
        .held_by_order_id,
    ).toBeNull();
    expect(await abandoned()).toBe(abandonedAtStart + 1);
    const events = await db.query(
      "SELECT 1 FROM order_events WHERE order_id = $1 AND type = 'expired'",
      [id],
    );
    expect(events.rowCount).toBe(1);
  });

  it("I-35 10-minute rule with real timestamps: still open at 9:59, expired at 10:00 [F13, D-01]", async () => {
    const created = await request(app)
      .post("/api/orders")
      .send({ email: EMAIL, items: [{ productId: PRODUCT, quantity: 1 }] });
    const id = created.body.id as string;
    const deadline = new Date(created.body.paymentDeadlineAt).getTime();
    expect(deadline - new Date(created.body.createdAt).getTime()).toBe(10 * 60 * 1000);

    clock.advanceSeconds(9 * 60 + 59);
    expect(await expireDueOrders(db, clock)).toBe(0);
    const detail = await request(app).get(`/api/orders/${id}`);
    expect(detail.body.label.text).toBe("Awaiting payment");
    expect(detail.body.label.message).toContain("00:01 left");

    clock.advanceSeconds(1);
    expect(await expireDueOrders(db, clock)).toBe(1);
    expect(
      (await one("SELECT payment_status FROM orders WHERE id = $1", [id])).payment_status,
    ).toBe("expired");
  });

  it("I-36 a worker that was down picks up every overdue order on its first sweep [N4, D-01]", async () => {
    const overdue = [await createOrder()];
    clock.advanceSeconds(120);
    overdue.push(await createOrder());
    clock.advanceSeconds(120);
    overdue.push(await createOrder());

    // The worker is down for an hour. One more order is made just before it comes back.
    clock.advanceSeconds(3600);
    const fresh = await createOrder();

    expect(await expireDueOrders(db, clock)).toBe(3);
    for (const id of overdue) {
      expect(
        (await one("SELECT payment_status FROM orders WHERE id = $1", [id])).payment_status,
      ).toBe("expired");
    }
    expect(
      (await one("SELECT payment_status FROM orders WHERE id = $1", [fresh])).payment_status,
    ).toBe("pending");
    await request(app).post(`/api/orders/${fresh}/cancel`).expect(200);
  });
});

describe("email jobs", () => {
  it("I-34 the same email job processed twice gives ONE notification [N5, D-08]", async () => {
    const id = await paidOrder();
    // This test runs the handler itself, so the queued job must not be picked by a later test.
    await db.query("UPDATE jobs SET status = 'done' WHERE payload->>'orderId' = $1", [id]);
    const sent: string[] = [];
    const transport: MailTransport = { sendMail: async (mail) => void sent.push(mail.to) };
    const handler = createEmailHandler(db, clock, transport);
    const job = {
      id: 0,
      type: "send_confirmation_email" as const,
      payload: { orderId: id },
      attempts: 0,
      maxAttempts: config.EMAIL_MAX_ATTEMPTS,
    };

    // At-least-once: the worker sent the email, then crashed before it marked the job done,
    // so the same job runs again.
    await handler(job);
    await handler(job);

    expect(sent).toHaveLength(1);
    const email = await one("SELECT status, attempts FROM emails WHERE order_id = $1", [id]);
    expect(email).toEqual({ status: "sent", attempts: 1 });
    const events = await db.query(
      "SELECT 1 FROM order_events WHERE order_id = $1 AND type = 'email_sent'",
      [id],
    );
    expect(events.rowCount).toBe(1);
  });

  it("I-10 email retries up to EMAIL_MAX_ATTEMPTS (from config), then a final failure; the order stays paid [N5, F16]", async () => {
    const id = await paidOrder();
    const transport: MailTransport = {
      sendMail: async () => {
        throw new Error("smtp down");
      },
    };
    const handlers = { send_confirmation_email: createEmailHandler(db, clock, transport) };
    const max = config.EMAIL_MAX_ATTEMPTS;

    for (let tryNumber = 1; tryNumber <= max; tryNumber += 1) {
      clock.advanceSeconds(3600); // the backed-off retry is due
      expect(await runNextJob(db, clock, handlers, timings)).toBe(true);
      const job = await one(
        "SELECT status, attempts FROM jobs WHERE type = 'send_confirmation_email' AND payload->>'orderId' = $1",
        [id],
      );
      const email = await one("SELECT status FROM emails WHERE order_id = $1", [id]);
      if (tryNumber < max) {
        // Retries: the job waits for its next try; the customer is not told yet.
        expect(job).toEqual({ status: "pending", attempts: tryNumber });
        expect(email.status).toBe("pending");
      } else {
        // Final failure: job failed, email failed and visible, order still paid.
        expect(job).toEqual({ status: "failed", attempts: max });
        expect(email.status).toBe("failed");
      }
    }
    expect(
      (await one("SELECT payment_status FROM orders WHERE id = $1", [id])).payment_status,
    ).toBe("paid");
    const detail = await request(app).get(`/api/orders/${id}`);
    expect(detail.body.emailStatus).toBe("failed");
  });
});
