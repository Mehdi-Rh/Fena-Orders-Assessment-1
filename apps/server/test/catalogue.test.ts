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

beforeAll(() => seed(db));
afterAll(() => db.end());

async function emailWhere(sql: string): Promise<string> {
  const result = await db.query<{ email: string }>(
    `SELECT email FROM customers WHERE ${sql} LIMIT 1`,
  );
  return result.rows[0]?.email ?? "";
}

async function productsFor(email: string) {
  const res = await request(app).get("/api/products").query({ email });
  expect(res.status).toBe(200);
  return new Map(
    (res.body.products as { id: string }[]).map((p) => [
      p.id,
      p as never as Record<string, unknown>,
    ]),
  );
}

describe("T07 catalogue", () => {
  it("T07 health answers ok", async () => {
    const res = await request(app).get("/health");
    expect(res.body).toEqual({ status: "ok" });
  });

  it("T07 unknown email gives the friendly message [F1]", async () => {
    const res = await request(app).post("/api/session").send({ email: "nobody@example.com" });
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe(
      "We couldn't find a customer with this email. Check the spelling, or use the email from your account.",
    );
  });

  it("T07 session trims and lower-cases the email, hides counters", async () => {
    const email = await emailWhere("delivery_country = 'GB'");
    const res = await request(app)
      .post("/api/session")
      .send({ email: `  ${email.toUpperCase()} ` });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual([
      "currency",
      "deliveryCountry",
      "name",
      "vatRateBp",
    ]);
    expect(res.body.vatRateBp).toBe(2000);
  });

  it("T07 invalid input is a 400 without internals", async () => {
    const res = await request(app).post("/api/session").send({ email: 42 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });

  it("T07 labels, VAT price and max quantity [F1, F2]", async () => {
    const gb = await productsFor(
      await emailWhere("order_currency = 'GBP' AND delivery_country = 'GB'"),
    );
    expect(gb.get("desk-oak")).toMatchObject({
      priceMinor: 29999,
      currency: "GBP",
      availability: null,
    });
    expect(gb.get("monitor-27")).toMatchObject({
      availability: "Only 2 left",
      maxQuantity: 2,
      canAdd: true,
    });
    expect(gb.get("keyboard-mech")).toMatchObject({ availability: "Ships later", canAdd: true });
    expect(gb.get("headset-pro")).toMatchObject({ availability: "Sold out", canAdd: false });
  });

  it("T07 product without EUR price is not available to a EUR customer [F1]", async () => {
    const eur = await productsFor(await emailWhere("order_currency = 'EUR'"));
    expect(eur.get("mug-ceramic")).toMatchObject({
      availability: "Not available in your currency",
      canAdd: false,
      priceMinor: null,
    });
  });
});
