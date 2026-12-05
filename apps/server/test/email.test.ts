import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { FakeClock } from "../src/clock.js";
import { createPool } from "../src/db/pool.js";
import { createEmailHandler, type MailTransport } from "../src/modules/email/handler.js";
import type { Job } from "../src/modules/jobs/queue.js";

const db = createPool(process.env.DATABASE_URL_TEST ?? "");
const clock = new FakeClock(new Date("2031-01-01T12:00:00Z"));

async function makePaidOrder(): Promise<string> {
  const email = `email-${randomUUID()}@test.example`;
  const customer = await db.query<{ id: string }>(
    `INSERT INTO customers (name, email, delivery_country, order_currency)
     VALUES ('Eve', $1, 'GB', 'GBP') RETURNING id`,
    [email],
  );
  const productId = `p-${randomUUID()}`;
  await db.query(
    "INSERT INTO products (id, name, in_stock, category, gbp_minor, eur_minor) VALUES ($1,'Lamp',5,'furniture',1000,1100)",
    [productId],
  );
  const order = await db.query<{ id: string }>(
    `INSERT INTO orders (reference, customer_id, currency, delivery_country, vat_rate_bp,
       subtotal_minor, discount_minor, vat_minor, total_minor, payment_status, created_at, payment_deadline_at)
     VALUES ($1,$2,'GBP','GB',2000,1000,0,167,1000,'paid',$3,$3) RETURNING id`,
    [`EM-${randomUUID().slice(0, 8)}`, customer.rows[0]!.id, clock.now()],
  );
  const orderId = order.rows[0]!.id;
  await db.query(
    `INSERT INTO order_lines (order_id, product_id, product_name, category, unit_price_minor, quantity,
       discount_minor, net_minor, vat_minor, line_total_minor)
     VALUES ($1,$2,'Lamp','furniture',1000,1,0,833,167,1000)`,
    [orderId, productId],
  );
  await db.query("INSERT INTO emails (order_id, to_email, subject) VALUES ($1,$2,'s')", [
    orderId,
    email,
  ]);
  return orderId;
}

const jobFor = (orderId: string, attempts: number): Job => ({
  id: 1,
  type: "send_confirmation_email",
  payload: { orderId },
  attempts,
  maxAttempts: 3,
});

async function emailRow(orderId: string) {
  const result = await db.query("SELECT * FROM emails WHERE order_id = $1", [orderId]);
  return result.rows[0];
}

afterAll(() => db.end());

describe("confirmation email", () => {
  it("I-10 sends the email once the order is paid [F16]", async () => {
    const orderId = await makePaidOrder();
    const sent: Array<{ to: string; subject: string; text: string }> = [];
    const transport: MailTransport = { sendMail: async (m) => void sent.push(m) };
    await createEmailHandler(db, clock, transport)(jobFor(orderId, 0));
    const row = await emailRow(orderId);
    expect(row.status).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Lamp");
    expect(sent[0]!.text).toContain("£10.00");
  });

  it("I-10 email fails: order stays paid, retried, then failed and visible [N5]", async () => {
    const orderId = await makePaidOrder();
    const transport: MailTransport = {
      sendMail: async () => {
        throw new Error("smtp down");
      },
    };
    const handler = createEmailHandler(db, clock, transport);
    for (let tries = 0; tries < 3; tries++) {
      await expect(handler(jobFor(orderId, tries))).rejects.toThrow("smtp down");
      // Still "pending" (retry coming) until the last try.
      expect((await emailRow(orderId)).status).toBe(tries < 2 ? "pending" : "failed");
    }
    const row = await emailRow(orderId);
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(3);
    const events = await db.query("SELECT type FROM order_events WHERE order_id = $1", [orderId]);
    expect(events.rows.map((r) => r.type)).toContain("email_failed");
    const order = await db.query("SELECT payment_status FROM orders WHERE id = $1", [orderId]);
    expect(order.rows[0].payment_status).toBe("paid");
  });
});
