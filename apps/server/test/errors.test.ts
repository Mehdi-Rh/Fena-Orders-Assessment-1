import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
const app = createApp({ db, config, clock: new FakeClock() });

// A database we cannot log in to: every query fails, so the API must answer a plain 500.
const brokenDb = createPool("postgres://postgres:wrong-password@localhost:5432/no_such_db");
const brokenApp = createApp({ db: brokenDb, config, clock: new FakeClock() });

const LEAKS =
  /stack|at .*\(.*:\d+|select |insert |postgres|syntax error|ECONN|node_modules|secret|password/i;

afterAll(async () => {
  await db.end();
  await brokenDb.end();
});

function expectFriendlyError(res: request.Response) {
  const body = res.body as { error: { code: string; message: string } };
  expect(body.error.code).toBeTruthy();
  expect(body.error.message).toBeTruthy();
  expect(res.text).not.toMatch(LEAKS);
}

describe("errors", () => {
  it("I-40 bad requests get {error:{code,message}} with friendly text, never internals [N15, N23]", async () => {
    const answers = [
      await request(app).get("/api/orders/not-a-uuid"),
      await request(app).get("/api/orders/00000000-0000-4000-8000-000000000000"),
      await request(app).post("/api/orders").send({ email: "nope", items: "x" }),
      await request(app)
        .post("/api/orders")
        .set("Content-Type", "application/json")
        .send("{broken json"),
      await request(app).get("/api/does-not-exist"),
    ];
    for (const res of answers) {
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expectFriendlyError(res);
    }
  });

  it("I-40 an unexpected server error is a plain 500: no SQL, no database name, no password [N15]", async () => {
    const res = await request(brokenApp)
      .get("/api/orders")
      .set("X-Customer-Email", "alice.gb@example.com");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("server_error");
    expectFriendlyError(res);
  });
});
