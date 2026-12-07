import { priceOrder } from "@orders/shared";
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

const ALICE = "alice.gb@example.com"; // GB, GBP, SAVE10 (all), FURN20 (furniture), OLD15 expired

async function firstProduct(where: string) {
  const r = await db.query<{ id: string; category: string | null; gbp_minor: number }>(
    `SELECT id, category, gbp_minor FROM products WHERE gbp_minor IS NOT NULL AND in_stock > 5 AND ${where} LIMIT 1`,
  );
  return r.rows[0]!;
}

describe("T08 quote", () => {
  it("T08 totals equal pricing.ts and client price is ignored [F2, N8]", async () => {
    const p = await firstProduct("category = 'furniture'");
    const res = await request(app)
      .post("/api/quote")
      .send({
        email: ALICE,
        items: [{ productId: p.id, quantity: 3, unitPriceMinor: 1, totalMinor: 1 }],
        couponCode: "furn20",
        totalMinor: 1,
      });
    expect(res.status).toBe(200);
    const expected = priceOrder(
      [{ productId: p.id, category: p.category, unitPriceMinor: p.gbp_minor, quantity: 3 }],
      { discountPercentage: 20, category: "furniture" },
      2000,
    );
    expect(res.body.totalMinor).toBe(expected.totalMinor);
    expect(res.body.discountMinor).toBe(expected.discountMinor);
    expect(res.body.vatMinor).toBe(expected.vatMinor);
    expect(res.body.coupon).toEqual({
      code: "furn20",
      applied: true,
      message: "FURN20 applied: 20% off furniture items.",
      category: "furniture",
    });
    expect(res.body.couponRow).toBeUndefined();
  });

  it("T08 quote changes nothing in the DB", async () => {
    const p = await firstProduct("true");
    const count = () =>
      db.query("SELECT (SELECT count(*) FROM orders) o, (SELECT sum(in_stock) FROM products) s");
    const before = await count();
    await request(app)
      .post("/api/quote")
      .send({ email: ALICE, items: [{ productId: p.id, quantity: 1 }], couponCode: "SAVE10" });
    expect((await count()).rows).toEqual(before.rows);
  });

  it("T08 rejected coupon gives the message and full price", async () => {
    const p = await firstProduct("true");
    const res = await request(app)
      .post("/api/quote")
      .send({ email: ALICE, items: [{ productId: p.id, quantity: 1 }], couponCode: "OLD15" });
    expect(res.status).toBe(200);
    expect(res.body.coupon).toMatchObject({ applied: false, message: "This coupon has expired." });
    expect(res.body.discountMinor).toBe(0);
  });

  it("T08 product without a price in the currency is refused", async () => {
    const r = await db.query<{ id: string }>(
      "SELECT id FROM products WHERE gbp_minor IS NULL LIMIT 1",
    );
    const eur = await db.query<{ id: string }>(
      "SELECT id FROM products WHERE eur_minor IS NULL LIMIT 1",
    );
    const id = r.rows[0]?.id ?? eur.rows[0]!.id;
    const email = r.rows[0] ? ALICE : "brian.ie@example.com";
    const res = await request(app)
      .post("/api/quote")
      .send({ email, items: [{ productId: id, quantity: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("product_not_available");
  });

  it("T08 bad input and unknown email are refused", async () => {
    const bad = await request(app).post("/api/quote").send({ email: ALICE, items: [] });
    expect(bad.status).toBe(400);
    const unknown = await request(app)
      .post("/api/quote")
      .send({ email: "x@example.com", items: [{ productId: "a", quantity: 1 }] });
    expect(unknown.status).toBe(404);
  });

  it("I-23 quote sends display amounts incl. VAT and the coupon category [T39d]", async () => {
    const res = await request(app)
      .post("/api/quote")
      .send({
        email: ALICE,
        items: [
          { productId: "desk-oak", quantity: 1 },
          { productId: "lamp-led", quantity: 2 },
        ],
        couponCode: "FURN20",
      });
    expect(res.status).toBe(200);
    const q = res.body;
    const [desk, lamp] = q.lines;
    expect(desk.unitDisplayMinor).toBe(29999); // as on the shop page
    expect(desk.discountDisplayMinor).toBe(desk.unitDisplayMinor - desk.lineTotalMinor);
    expect(lamp.discountDisplayMinor).toBe(0); // FURN20 is for furniture only
    expect(q.itemsDisplayMinor - q.discountDisplayMinor).toBe(q.totalMinor);
    expect(q.coupon).toMatchObject({ code: "FURN20", applied: true, category: "furniture" });
  });
});
