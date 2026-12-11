import { signWebhook } from "@orders/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import type { BankClient } from "../src/modules/payments/bank-client.js";
import { raceOnOrder } from "./helpers/race.js";
import { asCustomer } from "./helpers/customer.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
const clock = new FakeClock();
let paymentCounter = 0;
const bank: BankClient = {
  async getPaymentStatus() {
    return { status: "pending", amountMinor: 0, currency: "GBP" };
  },
  async refund() {
    return;
  },
  async createPayment() {
    paymentCounter += 1;
    return { bankPaymentId: `t16-bank-${Date.now()}-${paymentCounter}` };
  },
};

const EMAIL = "t16-a@example.com";
const app = asCustomer(createApp({ db, config, clock, bank }), EMAIL);
const PRODUCT = "t16-product";
const COUPON = "T16TEN";
const COUPON_2 = "T16DUP"; // I-04 race test: its own coupon, so the first I-04 test stays untouched

async function cleanUp() {
  const own =
    "(SELECT id FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't16-%'))";
  await db.query(`DELETE FROM emails WHERE order_id IN ${own}`);
  await db.query(
    `DELETE FROM jobs WHERE payload->>'orderId' IN (SELECT id::text FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't16-%'))`,
  );
  await db.query(`DELETE FROM payment_attempts WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_events WHERE order_id IN ${own}`);
  await db.query(`DELETE FROM order_lines WHERE order_id IN ${own}`);
  await db.query(
    "UPDATE coupons SET held_by_order_id = NULL, used_by_order_id = NULL WHERE code IN ($1, $2)",
    [COUPON, COUPON_2],
  );
  await db.query(
    "DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 't16-%')",
  );
  await db.query("DELETE FROM coupons WHERE code IN ($1, $2)", [COUPON, COUPON_2]);
  await db.query("DELETE FROM customers WHERE email LIKE 't16-%'");
  await db.query("DELETE FROM webhook_events WHERE event_id LIKE 't16-%'");
  await db.query("DELETE FROM products WHERE id = $1", [PRODUCT]);
}

async function payingOrder(withCoupon = false, couponCode = COUPON) {
  const create = await request(app)
    .post("/api/orders")
    .send({
      email: EMAIL,
      items: [{ productId: PRODUCT, quantity: 1 }],
      ...(withCoupon ? { couponCode } : {}),
    });
  const id = create.body.id as string;
  await request(app).post(`/api/orders/${id}/pay`);
  const attempt = await db.query(
    "SELECT bank_payment_id, amount_minor::int AS amount FROM payment_attempts WHERE order_id = $1",
    [id],
  );
  return {
    id,
    bankPaymentId: attempt.rows[0].bank_payment_id as string,
    amount: attempt.rows[0].amount as number,
  };
}

let eventCounter = 0;
function send(
  order: { id: string; bankPaymentId: string; amount: number },
  type: string,
  extra: Record<string, unknown> = {},
  eventId = `t16-ev-${Date.now()}-${(eventCounter += 1)}`,
  secret = "test-secret",
) {
  const body = JSON.stringify({
    eventId,
    type,
    bankPaymentId: order.bankPaymentId,
    orderId: order.id,
    amountMinor: order.amount,
    currency: "GBP",
    ...extra,
  });
  const header = signWebhook(secret, body, Math.floor(clock.now().getTime() / 1000));
  return request(app)
    .post("/webhooks/bank")
    .set("Content-Type", "application/json")
    .set("X-Bank-Signature", header)
    .send(body);
}

async function stock() {
  const p = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
  return p.rows[0].in_stock as number;
}

async function completedCount() {
  const c = await db.query("SELECT completed_orders_count FROM customers WHERE email = $1", [
    EMAIL,
  ]);
  return c.rows[0].completed_orders_count as number;
}

async function orderState(id: string) {
  const o = await db.query("SELECT payment_status FROM orders WHERE id = $1", [id]);
  return o.rows[0].payment_status as string;
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  const customer = await db.query(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('T16', $1, 'GB', 'GBP') RETURNING id`,
    [EMAIL],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, gbp_minor) VALUES ($1, 'T16 Lamp', 100, 1000)`,
    [PRODUCT],
  );
  await db.query(
    `INSERT INTO coupons (customer_id, code, expired, discount_percentage, category)
     VALUES ($1, $2, false, 10, NULL)`,
    [customer.rows[0].id, COUPON],
  );
  await db.query(
    `INSERT INTO coupons (customer_id, code, expired, discount_percentage, category)
     VALUES ($1, $2, false, 10, NULL)`,
    [customer.rows[0].id, COUPON_2],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

describe("T16 bank webhook", () => {
  it("U-09 wrong secret is refused with 401 and nothing changes [N14]", async () => {
    const order = await payingOrder();
    const res = await send(order, "payment.completed", {}, undefined, "other-secret");
    expect(res.status).toBe(401);
    expect(await orderState(order.id)).toBe("processing");
  });

  it("U-09 wrong amount or wrong order: answered OK, not paid, flagged [N14, D-06]", async () => {
    const order = await payingOrder();
    const res = await send(order, "payment.completed", { amountMinor: 1 });
    expect(res.status).toBe(200);
    expect(await orderState(order.id)).toBe("processing");
    const flagged = await db.query(
      "SELECT 1 FROM order_events WHERE order_id = $1 AND type = 'payment_flagged'",
      [order.id],
    );
    expect(flagged.rows).toHaveLength(1);

    const other = await payingOrder();
    await send(order, "payment.completed", { orderId: other.id });
    expect(await orderState(other.id)).toBe("processing");
  });

  it("I-04 same event twice is processed once, both answered OK [F14, N9, D-06]", async () => {
    const order = await payingOrder(true);
    const eventId = "t16-same-event";
    const [a, b] = await Promise.all([
      send(order, "payment.completed", {}, eventId),
      send(order, "payment.completed", {}, eventId),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await orderState(order.id)).toBe("paid");

    const jobs = await db.query("SELECT 1 FROM jobs WHERE payload->>'orderId' = $1", [order.id]);
    expect(jobs.rows).toHaveLength(1);
    const emails = await db.query("SELECT 1 FROM emails WHERE order_id = $1", [order.id]);
    expect(emails.rows).toHaveLength(1);
    const paidEvents = await db.query(
      "SELECT 1 FROM order_events WHERE order_id = $1 AND type = 'paid'",
      [order.id],
    );
    expect(paidEvents.rows).toHaveLength(1);

    // Paid side effects: coupon used (not held), completed +1.
    const coupon = await db.query(
      "SELECT held_by_order_id, used_by_order_id FROM coupons WHERE code = $1",
      [COUPON],
    );
    expect(coupon.rows[0].held_by_order_id).toBeNull();
    expect(coupon.rows[0].used_by_order_id).toBe(order.id);
    const customer = await db.query(
      "SELECT completed_orders_count FROM customers WHERE email = $1",
      [EMAIL],
    );
    expect(customer.rows[0].completed_orders_count).toBe(1);
  });

  it("I-04 same event twice, truly at the same time: 1 event row, 1 status change, 1 email job, stock and coupon changed once [F14, N9, D-06]", async () => {
    const stockBefore = await stock();
    const order = await payingOrder(true, COUPON_2);
    expect(await stock()).toBe(stockBefore - 1); // taken once, at create
    const completedBefore = await completedCount();
    const eventId = "t16-same-event-race";

    const results = await raceOnOrder(db, order.id, [
      () => send(order, "payment.completed", {}, eventId).then((res) => res),
      () => send(order, "payment.completed", {}, eventId).then((res) => res),
    ]);
    expect(results.map((r) => (r.status === "fulfilled" ? r.value.status : 0))).toEqual([200, 200]);

    expect(await orderState(order.id)).toBe("paid");
    const count = async (sql: string) => (await db.query(sql, [order.id])).rowCount;
    const eventRows = await db.query("SELECT 1 FROM webhook_events WHERE event_id = $1", [eventId]);
    expect(eventRows.rowCount).toBe(1);
    expect(await count("SELECT 1 FROM order_events WHERE order_id = $1 AND type = 'paid'")).toBe(1);
    expect(
      await count("SELECT 1 FROM payment_attempts WHERE order_id = $1 AND status = 'completed'"),
    ).toBe(1);
    expect(
      await count(
        "SELECT 1 FROM jobs WHERE payload->>'orderId' = $1::text AND type = 'send_confirmation_email'",
      ),
    ).toBe(1);
    expect(await count("SELECT 1 FROM emails WHERE order_id = $1")).toBe(1);

    // No double stock or coupon change: the webhook does not touch stock, the coupon is used once.
    expect(await stock()).toBe(stockBefore - 1);
    const coupon = await db.query(
      "SELECT held_by_order_id, used_by_order_id FROM coupons WHERE code = $1",
      [COUPON_2],
    );
    expect(coupon.rows[0]).toEqual({ held_by_order_id: null, used_by_order_id: order.id });
    expect(await completedCount()).toBe(completedBefore + 1);
  });

  it("I-05 a late 'pending' after 'completed' leaves the order paid [F14, D-06]", async () => {
    const order = await payingOrder();
    await send(order, "payment.completed");
    const res = await send(order, "payment.pending");
    expect(res.status).toBe(200);
    expect(await orderState(order.id)).toBe("paid");
    const attempt = await db.query("SELECT status FROM payment_attempts WHERE order_id = $1", [
      order.id,
    ]);
    expect(attempt.rows[0].status).toBe("completed");
  });

  it("T16 failed webhook closes the order as failed and releases stock [F14]", async () => {
    const order = await payingOrder();
    const before = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
    await send(order, "payment.failed", { failureReason: "declined_by_customer" });
    expect(await orderState(order.id)).toBe("failed");
    const after = await db.query("SELECT in_stock FROM products WHERE id = $1", [PRODUCT]);
    expect(after.rows[0].in_stock).toBe(before.rows[0].in_stock + 1);
  });

  it("I-09 if the email job cannot be saved, nothing is saved [F16, N5, D-08]", async () => {
    const order = await payingOrder();
    const trigger = `t16_block_${order.id.replaceAll("-", "")}`;
    await db.query(
      `CREATE FUNCTION ${trigger}() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'job insert blocked'; END; $$ LANGUAGE plpgsql`,
    );
    await db.query(
      `CREATE TRIGGER ${trigger} BEFORE INSERT ON jobs FOR EACH ROW
       WHEN (NEW.payload->>'orderId' = '${order.id}') EXECUTE FUNCTION ${trigger}()`,
    );
    try {
      const res = await send(order, "payment.completed");
      expect(res.status).toBe(500);
    } finally {
      await db.query(`DROP TRIGGER ${trigger} ON jobs`);
      await db.query(`DROP FUNCTION ${trigger}()`);
    }
    expect(await orderState(order.id)).toBe("processing");
    const attempt = await db.query("SELECT status FROM payment_attempts WHERE order_id = $1", [
      order.id,
    ]);
    expect(attempt.rows[0].status).not.toBe("completed");
    const emails = await db.query("SELECT 1 FROM emails WHERE order_id = $1", [order.id]);
    expect(emails.rows).toHaveLength(0);
  });
});
