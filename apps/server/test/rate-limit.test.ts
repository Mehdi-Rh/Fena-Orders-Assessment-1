import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });

describe("rate limit on pay", () => {
  it("I-20 11th pay in a minute gets a friendly 429 [N18]", async () => {
    const clock = new FakeClock();
    const app = createApp({ db, config, clock });
    const url = "/api/orders/00000000-0000-4000-8000-000000000000/pay";
    for (let i = 0; i < 10; i++) {
      expect((await request(app).post(url)).status).toBe(404);
    }
    const blocked = await request(app).post(url);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("too_many_requests");

    clock.advanceSeconds(61);
    expect((await request(app).post(url)).status).toBe(404);
  });
});
