import { signWebhook } from "@orders/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import type { BankClient } from "../src/modules/payments/bank-client.js";
import { checkSilentBankOrders } from "../src/modules/payments/sweep.js";
import { raceOnOrder } from "./helpers/race.js";
import { asCustomer } from "./helpers/customer.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
// A fixed 2020 date: our sweep must not touch orders made by other parallel test files.
const clock = new FakeClock(new Date("2020-01-01T10:00:00Z"));
let counter = 0;
let bankStatus = "pending";
// I-41: the bank can be made to report a different amount than the one we asked for.
let bankAmountShift = 0;
const bankAmounts = new Map<string, { amount: number; currency: string }>();
const bank: BankClient = {
  async createPayment(input) {
    counter += 1;
    const bankPaymentId = `t17-bank-${Date.now()}-${counter}`;
    bankAmounts.set(bankPaymentId, { amount: input.amount, currency: input.currency });
    return { bankPaymentId };
  },
  async getPaymentStatus(bankPaymentId) {
    const asked = bankAmounts.get(bankPaymentId)!;
    return {
      status: bankStatus,
      amountMinor: asked.amount + bankAmountShift,
      currency: asked.currency,
    };
  },
  async refund() {
    return;
  },
};

const EMAIL = "t17-a@example.com";
const app = asCustomer(createApp({ db, config, clock, bank }), EMAIL);
const PRODUCT = "t17-product";
const OWN =
  "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't17-%'))";

async function cleanUp() {
  await db.query(`DELETE FROM emails WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM jobs WHERE (payload->>'orderId')::uuid IN ${OWN}`);
  await db.query(`DELETE FROM refunds WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM payment_attempts WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM order_events WHERE order_id IN ${OWN}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${OWN}`);
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't17-%')",
  );
  await db.query("DELETE FROM customers WHERE email LIKE 't17-%'");
  await db.query("DELETE FROM webhook_events WHERE event_id LIKE 't17-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

async function processingOrder() {
  const create = await request(app)
    .post("/api/orders")
    .send({ email: EMAIL, items: [{ productId: PRODUCT, quantity: 1 }] });
  const id = create.body.id as string;
  await request(app).post(`/api/orders/${id}/pay`);
  const a = await db.query(
    "SELECT bank_payment_id, amount_minor::int AS amount FROM payment_attempts WHERE order_id = $1",
    [id],
  );
  return {
    id,
    bankPaymentId: a.rows[0].bank_payment_id as string,
    amount: a.rows[0].amount as number,
  };
}

let eventCounter = 0;
function sendCompleted(order: { id: string; bankPaymentId: string; amount: number }) {
  const body = JSON.stringify({
    eventId: `t17-ev-${Date.now()}-${(eventCounter += 1)}`,
    type: "payment.completed",
    bankPaymentId: order.bankPaymentId,
    orderId: order.id,
    amountMinor: order.amount,
    currency: "GBP",
  });
  const header = signWebhook(config.WEBHOOK_SECRET, body, Math.floor(clock.now().getTime() / 1000));
  return request(app)
    .post("/webhooks/bank")
    .set("Content-Type", "application/json")
    .set("X-Bank-Signature", header)
    .send(body);
}

async function status(id: string) {
  const o = await db.query("SELECT payment_status FROM orders WHERE id = $1", [id]);
  return o.rows[0].payment_status as string;
}

async function productStock() {
  const p = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
  return p.rows[0].in_stock as number;
}

async function refundsOf(id: string) {
  const r = await db.query("SELECT reason, status FROM refunds WHERE order_id = $1", [id]);
  return r.rows;
}

// Moves the fake clock past Timer 2 (BANK_WINDOW_SECONDS) and runs the sweep.
async function pastBankDeadline() {
  clock.advanceSeconds(config.BANK_WINDOW_SECONDS + 1);
  await checkSilentBankOrders(db, config, clock, bank);
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  await db.query(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T17', $1, 'GB', 'GBP')`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T17 Lamp', 100, 1000)`,
    [PRODUCT],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

describe("T17 late payment and Timer 2", () => {
  it("I-08 late payment: expired order gets an automatic refund and a job [F15, D-01, D-05]", async () => {
    bankStatus = "pending";
    const order = await processingOrder();
    await pastBankDeadline();
    expect(await status(order.id)).toBe("expired");

    await sendCompleted(order);
    expect(await status(order.id)).toBe("expired");
    expect(await refundsOf(order.id)).toEqual([{ reason: "late_payment", status: "requested" }]);
    const attempt = await db.query("SELECT status FROM payment_attempts WHERE order_id = $1", [
      order.id,
    ]);
    expect(attempt.rows[0].status).toBe("completed");
    const jobs = await db.query(
      "SELECT 1 FROM jobs WHERE type = 'process_refund' AND payload->>'orderId' = $1",
      [order.id],
    );
    expect(jobs.rowCount).toBe(1);

    // The same message again (new event id) does not make a second refund.
    await sendCompleted(order);
    expect(await refundsOf(order.id)).toHaveLength(1);
  });

  it("I-07 race: bank says completed at the deadline -> paid, never expired and refunded [D-01]", async () => {
    bankStatus = "completed";
    const order = await processingOrder();
    await pastBankDeadline();
    expect(await status(order.id)).toBe("paid");
    expect(await refundsOf(order.id)).toHaveLength(0);

    // The webhook for the same payment now arrives: nothing changes.
    await sendCompleted(order);
    expect(await status(order.id)).toBe("paid");
    expect(await refundsOf(order.id)).toHaveLength(0);
  });

  it("I-07 race: sweep and webhook together end in exactly one outcome [N1]", async () => {
    bankStatus = "completed";
    const order = await processingOrder();
    clock.advanceSeconds(config.BANK_WINDOW_SECONDS + 1);
    await Promise.all([checkSilentBankOrders(db, config, clock, bank), sendCompleted(order)]);
    expect(await status(order.id)).toBe("paid");
    expect(await refundsOf(order.id)).toHaveLength(0);
  });

  it("I-07 race on separate DB connections: Timer 2 sweep vs completed webhook, only one outcome commits [N1, F15, D-01]", async () => {
    // The bank still says "pending" to the sweep, so both outcomes are possible:
    // webhook first = paid; sweep first = expired, then the webhook makes a late-payment refund.
    bankStatus = "pending";
    for (let round = 0; round < 3; round += 1) {
      const stockBefore = await productStock();
      const order = await processingOrder();
      clock.advanceSeconds(config.BANK_WINDOW_SECONDS + 1);

      const results = await raceOnOrder<unknown>(db, order.id, [
        () => checkSilentBankOrders(db, config, clock, bank),
        () => sendCompleted(order).then((res) => res.status),
      ]);
      expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);

      const events = await db.query<{ type: string }>(
        "SELECT type FROM order_events WHERE order_id = $1 AND type IN ('paid', 'expired', 'paid_late')",
        [order.id],
      );
      const types = events.rows.map((row) => row.type).sort();
      const final = await status(order.id);
      if (final === "paid") {
        expect(types).toEqual(["paid"]);
        expect(await refundsOf(order.id)).toHaveLength(0);
        expect(await productStock()).toBe(stockBefore - 1); // sold: stock stays taken
      } else {
        expect(final).toBe("expired");
        expect(types).toEqual(["expired", "paid_late"]);
        expect(await refundsOf(order.id)).toEqual([
          { reason: "late_payment", status: "requested" },
        ]);
        expect(await productStock()).toBe(stockBefore); // released once
      }
    }
  });

  it("I-41 sweep: bank says completed but with another amount -> not paid, flagged once [N14, D-01]", async () => {
    bankStatus = "completed";
    bankAmountShift = -1;
    try {
      const order = await processingOrder();
      await pastBankDeadline();
      expect(await status(order.id)).toBe("processing");
      await checkSilentBankOrders(db, config, clock, bank); // next sweep: no second flag
      const flags = await db.query(
        "SELECT 1 FROM order_events WHERE order_id = $1 AND type = 'payment_flagged'",
        [order.id],
      );
      expect(flags.rowCount).toBe(1);
      const paid = await db.query(
        "SELECT 1 FROM order_events WHERE order_id = $1 AND type = 'paid'",
        [order.id],
      );
      expect(paid.rowCount).toBe(0);
    } finally {
      bankAmountShift = 0;
      bankStatus = "pending"; // the next sweep then simply expires this order
    }
  });

  it("I-07 bank unreachable: order stays processing until the bank answers", async () => {
    const failing: BankClient = {
      ...bank,
      async getPaymentStatus() {
        throw new Error("down");
      },
    };
    bankStatus = "pending";
    const order = await processingOrder();
    clock.advanceSeconds(config.BANK_WINDOW_SECONDS + 1);
    await checkSilentBankOrders(db, config, clock, failing);
    expect(await status(order.id)).toBe("processing");
    await checkSilentBankOrders(db, config, clock, bank);
    expect(await status(order.id)).toBe("expired");
  });
});

describe("Review item 2: bank pays an order we already failed", () => {
  it("I-42 bank call timed out (order failed), then the bank says completed -> flagged and refunded once [F15, D-05]", async () => {
    const timeoutBank: BankClient = {
      ...bank,
      async createPayment() {
        throw new Error("timeout");
      },
    };
    const timeoutApp = asCustomer(createApp({ db, config, clock, bank: timeoutBank }), EMAIL);
    const create = await request(timeoutApp)
      .post("/api/orders")
      .send({ email: EMAIL, items: [{ productId: PRODUCT, quantity: 1 }] });
    const id = create.body.id as string;
    expect((await request(timeoutApp).post(`/api/orders/${id}/pay`)).status).toBe(502);
    expect(await status(id)).toBe("failed");
    const a = await db.query(
      "SELECT amount_minor::int AS amount FROM payment_attempts WHERE order_id = $1",
      [id],
    );
    // The bank did create the payment before our timeout; we never saw its id.
    const order = { id, bankPaymentId: `t17-bank-timeout-${Date.now()}`, amount: a.rows[0].amount };

    await sendCompleted(order);
    expect(await status(id)).toBe("failed");
    expect(await refundsOf(id)).toEqual([{ reason: "late_payment", status: "requested" }]);
    const attempt = await db.query(
      "SELECT status, bank_payment_id FROM payment_attempts WHERE order_id = $1",
      [id],
    );
    expect(attempt.rows[0]).toEqual({ status: "failed", bank_payment_id: order.bankPaymentId });
    const flags = await db.query(
      "SELECT 1 FROM order_events WHERE order_id = $1 AND type = 'payment_flagged'",
      [id],
    );
    expect(flags.rowCount).toBe(1);
    const jobs = await db.query(
      "SELECT 1 FROM jobs WHERE type = 'process_refund' AND payload->>'orderId' = $1",
      [id],
    );
    expect(jobs.rowCount).toBe(1);

    // The same message again (new event id) does not make a second refund.
    expect((await sendCompleted(order)).status).toBe(200);
    expect(await refundsOf(id)).toHaveLength(1);

    const detail = await request(app).get(`/api/orders/${id}`);
    expect(detail.body.label.message).toBe(
      "Your payment arrived after we marked it as failed. We are sending the money back automatically.",
    );
  });
});

describe("A08 cancel while the bank is slow", () => {
  async function stock() {
    const p = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
    return p.rows[0].in_stock as number;
  }

  it("I-21 cancel is refused right after Pay, allowed once the bank is slow; stock comes back [A08]", async () => {
    const before = await stock();
    const order = await processingOrder();
    expect(await stock()).toBe(before - 1);

    const early = await request(app).post(`/api/orders/${order.id}/cancel`);
    expect(early.status).toBe(409);
    expect((await request(app).get(`/api/orders/${order.id}`)).body.actions).toEqual([]);

    clock.advanceSeconds(config.BANK_SLOW_NOTICE_SECONDS);
    expect((await request(app).get(`/api/orders/${order.id}`)).body.actions).toEqual(["cancel"]);
    const res = await request(app).post(`/api/orders/${order.id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.label.text).toBe("Cancelled");
    expect(await status(order.id)).toBe("cancelled");
    expect(await stock()).toBe(before);

    // The Timer 2 sweep leaves a cancelled order alone.
    await pastBankDeadline();
    expect(await status(order.id)).toBe("cancelled");
  });

  it("I-21 bank pays after the customer cancelled -> automatic refund [A08, F15]", async () => {
    const order = await processingOrder();
    clock.advanceSeconds(config.BANK_SLOW_NOTICE_SECONDS);
    await request(app).post(`/api/orders/${order.id}/cancel`);

    await sendCompleted(order);
    expect(await status(order.id)).toBe("cancelled");
    expect(await refundsOf(order.id)).toEqual([{ reason: "late_payment", status: "requested" }]);
    const detail = await request(app).get(`/api/orders/${order.id}`);
    expect(detail.body.label.text).toBe("Paid late, refunding");
    expect(detail.body.label.message).toBe(
      "Your payment arrived after you cancelled the order. We are sending the money back automatically.",
    );
  });
});
