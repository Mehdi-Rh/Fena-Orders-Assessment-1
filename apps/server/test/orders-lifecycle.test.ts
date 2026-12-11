import { signWebhook } from "@orders/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import type { BankClient } from "../src/modules/payments/bank-client.js";
import { expireDueOrders } from "../src/modules/payments/sweep.js";
import { asCustomer } from "./helpers/customer.js";

// Order creation, payment failure + Try again, price snapshot and refund rules.
const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
const clock = new FakeClock(new Date("2018-03-05T09:00:00Z"));
let paymentCounter = 0;
const bank: BankClient = {
  async createPayment() {
    paymentCounter += 1;
    return { bankPaymentId: `tlc-bank-${Date.now()}-${paymentCounter}` };
  },
  async getPaymentStatus() {
    return { status: "pending", amountMinor: 0, currency: "GBP" };
  },
  async refund() {},
};

const GB = "tlc-gb@example.com";
const IE = "tlc-ie@example.com";
// Most requests here act as the GB customer; IE requests set their own header.
const app = asCustomer(createApp({ db, config, clock, bank }), GB);
const LAMP = "tlc-lamp"; // GBP + EUR prices
const DESK = "tlc-desk"; // GBP + EUR prices, furniture
const GBP_ONLY = "tlc-gbp-only"; // no EUR price
const COUPON = "TLCSAVE";
const CUSTOMERS = "(SELECT id FROM customers WHERE email LIKE 'tlc-%')";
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
  await db.query(`UPDATE orders SET retry_of_order_id = NULL WHERE customer_id IN ${CUSTOMERS}`);
  await db.query(`DELETE FROM orders WHERE customer_id IN ${CUSTOMERS}`);
  await db.query(`DELETE FROM coupons WHERE customer_id IN ${CUSTOMERS}`);
  await db.query("DELETE FROM customers WHERE email LIKE 'tlc-%'");
  await db.query("DELETE FROM webhook_events WHERE event_id LIKE 'tlc-%'");
  await db.query("DELETE FROM products WHERE id LIKE 'tlc-%'");
}

beforeAll(async () => {
  await seed(db);
  await cleanUp();
  const gb = await db.query<{ id: string }>(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('TLC GB', $1, 'GB', 'GBP') RETURNING id`,
    [GB],
  );
  await db.query(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('TLC IE', $1, 'IE', 'EUR')`,
    [IE],
  );
  await db.query(
    "INSERT INTO coupons (customer_id, code, discount_percentage) VALUES ($1, $2, 10)",
    [gb.rows[0]!.id, COUPON],
  );
  await db.query(
    `INSERT INTO products (id, name, in_stock, category, gbp_minor, eur_minor) VALUES
       ($1, 'TLC Lamp', 50, NULL, 1000, 1150),
       ($2, 'TLC Desk', 50, 'furniture', 25000, 28000),
       ($3, 'TLC Tea', 50, NULL, 500, NULL)`,
    [LAMP, DESK, GBP_ONLY],
  );
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

const create = (body: object) => request(app).post("/api/orders").send(body);

async function one(sql: string, params: unknown[]) {
  return (await db.query(sql, params)).rows[0];
}

async function stockOf(productId: string): Promise<number> {
  return (await one("SELECT in_stock FROM products WHERE id = $1", [productId])).in_stock;
}

async function ordersOf(email: string): Promise<number> {
  return (
    await one(
      "SELECT count(*)::int AS n FROM orders WHERE customer_id = (SELECT id FROM customers WHERE email = $1)",
      [email],
    )
  ).n;
}

async function couponHolder(): Promise<string | null> {
  return (await one("SELECT held_by_order_id FROM coupons WHERE code = $1", [COUPON]))
    .held_by_order_id;
}

let eventCounter = 0;
async function bankSays(orderId: string, type: "payment.completed" | "payment.failed") {
  const attempt = await one(
    "SELECT bank_payment_id, amount_minor FROM payment_attempts WHERE order_id = $1",
    [orderId],
  );
  const body = JSON.stringify({
    eventId: `tlc-ev-${(eventCounter += 1)}-${Date.now()}`,
    type,
    bankPaymentId: attempt.bank_payment_id,
    orderId,
    amountMinor: attempt.amount_minor,
    currency: "GBP",
    ...(type === "payment.failed" ? { failureReason: "declined_by_customer" } : {}),
  });
  const header = signWebhook("test-secret", body, Math.floor(clock.now().getTime() / 1000));
  await request(app)
    .post("/webhooks/bank")
    .set("Content-Type", "application/json")
    .set("X-Bank-Signature", header)
    .send(body)
    .expect(200);
}

describe("order creation", () => {
  it("I-26 valid customer + several products: order and all lines saved together, right quantities and prices [F6, N8]", async () => {
    const lampBefore = await stockOf(LAMP);
    const deskBefore = await stockOf(DESK);
    const res = await create({
      email: GB,
      items: [
        { productId: LAMP, quantity: 3 },
        { productId: DESK, quantity: 1 },
      ],
    });
    expect(res.status).toBe(201);

    const lines = await db.query(
      `SELECT product_id, quantity, unit_price_minor, line_total_minor FROM order_lines
        WHERE order_id = $1 ORDER BY product_id`,
      [res.body.id],
    );
    // GB: 20% VAT on the GBP price. Lamp 3 x 10.00 = 30.00 + 6.00; Desk 250.00 + 50.00.
    expect(lines.rows).toEqual([
      { product_id: DESK, quantity: 1, unit_price_minor: 25000, line_total_minor: 30000 },
      { product_id: LAMP, quantity: 3, unit_price_minor: 1000, line_total_minor: 3600 },
    ]);
    const order = await one(
      "SELECT currency, subtotal_minor, vat_minor, total_minor, payment_status FROM orders WHERE id = $1",
      [res.body.id],
    );
    expect(order).toEqual({
      currency: "GBP",
      subtotal_minor: 28000,
      vat_minor: 5600,
      total_minor: 33600,
      payment_status: "pending",
    });
    expect(await stockOf(LAMP)).toBe(lampBefore - 3);
    expect(await stockOf(DESK)).toBe(deskBefore - 1);
    await request(app).post(`/api/orders/${res.body.id}/cancel`).expect(200);
  });

  it("I-26 unknown customer, unknown product, product not sold in the customer's currency: refused, nothing saved [F2, N10, D-10 #1]", async () => {
    const lampBefore = await stockOf(LAMP);
    const gbOrders = await ordersOf(GB);
    const ieOrders = await ordersOf(IE);
    const lamp = { productId: LAMP, quantity: 1 };

    const unknownCustomer = await create({ email: "tlc-nobody@example.com", items: [lamp] });
    expect(unknownCustomer.status).toBe(404);
    expect(unknownCustomer.body.error.code).toBe("customer_not_found");

    const unknownProduct = await create({
      email: GB,
      items: [lamp, { productId: "tlc-does-not-exist", quantity: 1 }],
    });
    expect(unknownProduct.status).toBe(400);
    expect(unknownProduct.body.error.code).toBe("product_not_available");

    // The IE customer pays in EUR; this product has no EUR price.
    const wrongCurrency = await create({
      email: IE,
      items: [lamp, { productId: GBP_ONLY, quantity: 1 }],
    });
    expect(wrongCurrency.status).toBe(400);
    expect(wrongCurrency.body.error.code).toBe("product_not_available");

    // A currency sent by the client is ignored: the order uses the customer's currency.
    const clientCurrency = await create({ email: IE, items: [lamp], currency: "USD" });
    expect(clientCurrency.status).toBe(201);
    expect(clientCurrency.body.currency).toBe("EUR");
    await request(app)
      .post(`/api/orders/${clientCurrency.body.id}/cancel`)
      .set("X-Customer-Email", IE)
      .expect(200);

    expect(await ordersOf(GB)).toBe(gbOrders);
    expect(await ordersOf(IE)).toBe(ieOrders + 1); // only the valid EUR order
    expect(await stockOf(LAMP)).toBe(lampBefore);
  });

  it("I-33 creation fails halfway (second item out of stock): nothing saved, no stock or coupon held [N3, D-03]", async () => {
    // Lines are written in product-id order: tlc-desk first, then tlc-lamp, which fails.
    await db.query("UPDATE products SET in_stock = 1 WHERE id = $1", [LAMP]);
    try {
      const deskBefore = await stockOf(DESK);
      const ordersBefore = await ordersOf(GB);
      const res = await create({
        email: GB,
        items: [
          { productId: DESK, quantity: 1 },
          { productId: LAMP, quantity: 2 },
        ],
        couponCode: COUPON,
      });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("not_enough_stock");

      expect(await ordersOf(GB)).toBe(ordersBefore);
      expect(await stockOf(DESK)).toBe(deskBefore); // taken in step 1, given back by the rollback
      expect(await stockOf(LAMP)).toBe(1);
      expect(await couponHolder()).toBeNull();
      const lines = await db.query(
        `SELECT 1 FROM order_lines WHERE order_id IN (SELECT id FROM orders WHERE customer_id = (SELECT id FROM customers WHERE email = $1) AND payment_status = 'pending')`,
        [GB],
      );
      expect(lines.rowCount).toBe(0);
    } finally {
      await db.query("UPDATE products SET in_stock = 50 WHERE id = $1", [LAMP]);
    }
  });
});

describe("payment failure", () => {
  it("I-27 bank says failed: order closed as failed, stock and coupon back (D-02, D-03); Try again makes a new order that can be paid [F12, D-02, D-03]", async () => {
    const deskBefore = await stockOf(DESK);
    const created = await create({
      email: GB,
      items: [{ productId: DESK, quantity: 2 }],
      couponCode: COUPON,
    });
    const id = created.body.id as string;
    await request(app).post(`/api/orders/${id}/pay`).expect(200);
    expect(await stockOf(DESK)).toBe(deskBefore - 2);
    expect(await couponHolder()).toBe(id);

    await bankSays(id, "payment.failed");
    const failed = await request(app).get(`/api/orders/${id}`);
    expect(failed.body.paymentStatus).toBe("failed");
    expect(failed.body.label.text).toBe("Payment failed");
    expect(failed.body.actions).toContain("try_again");
    expect(await stockOf(DESK)).toBe(deskBefore);
    expect(await couponHolder()).toBeNull();

    const retry = await request(app).post(`/api/orders/${id}/try-again`);
    expect(retry.status).toBe(201);
    const newId = retry.body.id as string;
    expect(newId).not.toBe(id);
    expect(retry.body.retryOfOrderId).toBe(id);
    expect(retry.body.totalMinor).toBe(created.body.totalMinor); // same items, same coupon
    expect(await stockOf(DESK)).toBe(deskBefore - 2);
    expect(await couponHolder()).toBe(newId);

    await request(app).post(`/api/orders/${newId}/pay`).expect(200);
    await bankSays(newId, "payment.completed");
    expect((await request(app).get(`/api/orders/${newId}`)).body.paymentStatus).toBe("paid");
    expect((await request(app).get(`/api/orders/${id}`)).body.paymentStatus).toBe("failed");
    const coupon = await one("SELECT used_by_order_id FROM coupons WHERE code = $1", [COUPON]);
    expect(coupon.used_by_order_id).toBe(newId);
  });

  it("I-27 Pay on a failed order makes no new bank payment and is refused [D-02]", async () => {
    const created = await create({ email: GB, items: [{ productId: LAMP, quantity: 1 }] });
    const id = created.body.id as string;
    await request(app).post(`/api/orders/${id}/pay`).expect(200);
    await bankSays(id, "payment.failed");
    const paymentsBefore = paymentCounter;

    const again = await request(app).post(`/api/orders/${id}/pay`);
    expect(paymentCounter).toBe(paymentsBefore); // one attempt per order (D-02)
    const attempts = await db.query("SELECT 1 FROM payment_attempts WHERE order_id = $1", [id]);
    expect(attempts.rowCount).toBe(1);
    // A closed order can no longer be paid; it must not say "already in progress".
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("cannot_pay");
  });
});

describe("after the order is made", () => {
  it("I-30 price snapshot: a later price change does not change the order, its totals or the amount to pay [N8, D-07 #7]", async () => {
    const created = await create({ email: GB, items: [{ productId: LAMP, quantity: 2 }] });
    const id = created.body.id as string;
    await db.query("UPDATE products SET gbp_minor = 9999 WHERE id = $1", [LAMP]);
    try {
      const detail = await request(app).get(`/api/orders/${id}`);
      expect(detail.body.lines[0].unitPriceMinor).toBe(1000);
      expect(detail.body.subtotalMinor).toBe(2000);
      expect(detail.body.totalMinor).toBe(created.body.totalMinor);
      const list = await request(app).get("/api/orders");
      const row = list.body.orders.find((o: { id: string }) => o.id === id);
      expect(row.totalMinor).toBe(created.body.totalMinor);

      await request(app).post(`/api/orders/${id}/pay`).expect(200);
      const attempt = await one("SELECT amount_minor FROM payment_attempts WHERE order_id = $1", [
        id,
      ]);
      expect(attempt.amount_minor).toBe(created.body.totalMinor);
    } finally {
      await db.query("UPDATE products SET gbp_minor = 1000 WHERE id = $1", [LAMP]);
    }
  });

  it("I-32 refund is refused for unpaid, cancelled, expired and failed orders; no refund row, no job [F17, D-05]", async () => {
    const items = [{ productId: LAMP, quantity: 1 }];
    const expired = (await create({ email: GB, items })).body.id as string;
    clock.advanceSeconds(config.PAYMENT_WINDOW_SECONDS);
    expect(await expireDueOrders(db, clock)).toBe(1);
    const pending = (await create({ email: GB, items })).body.id as string;
    const cancelled = (await create({ email: GB, items })).body.id as string;
    await request(app).post(`/api/orders/${cancelled}/cancel`).expect(200);
    const failed = (await create({ email: GB, items })).body.id as string;
    await request(app).post(`/api/orders/${failed}/pay`).expect(200);
    await bankSays(failed, "payment.failed");

    for (const id of [pending, cancelled, expired, failed]) {
      const res = await request(app).post(`/api/orders/${id}/refund`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("cannot_refund");
      expect((await db.query("SELECT 1 FROM refunds WHERE order_id = $1", [id])).rowCount).toBe(0);
      const jobs = await db.query(
        "SELECT 1 FROM jobs WHERE type = 'process_refund' AND payload->>'orderId' = $1",
        [id],
      );
      expect(jobs.rowCount).toBe(0);
    }
    await request(app).post(`/api/orders/${pending}/cancel`).expect(200);
  });
});
