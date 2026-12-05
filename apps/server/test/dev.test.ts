import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";

const testUrl = process.env.DATABASE_URL_TEST ?? "";
const db = createPool(testUrl);
const clock = new FakeClock(new Date("2020-03-01T10:00:00Z"));
const base = { ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" };
const on = createApp({ db, clock, config: loadConfig({ ...base, ENABLE_DEV_ENDPOINTS: "true" }) });
const off = createApp({
  db,
  clock,
  config: loadConfig({ ...base, ENABLE_DEV_ENDPOINTS: "false" }),
});

afterAll(async () => {
  await db.query("UPDATE simulator_settings SET value = 'false'");
  await db.end();
});

describe("T21 dev endpoints [D4]", () => {
  it("T21 all dev endpoints are 404 when disabled", async () => {
    for (const path of ["/api/dev/jobs", "/api/dev/emails", "/api/dev/settings"]) {
      expect((await request(off).get(path)).status).toBe(404);
    }
    expect((await request(off).put("/api/dev/settings").send({ emailFails: true })).status).toBe(
      404,
    );
  });

  it("T21 jobs and emails lists answer when enabled", async () => {
    const jobs = await request(on).get("/api/dev/jobs");
    expect(jobs.status).toBe(200);
    expect(Array.isArray(jobs.body.jobs)).toBe(true);
    const emails = await request(on).get("/api/dev/emails");
    expect(emails.status).toBe(200);
    expect(Array.isArray(emails.body.emails)).toBe(true);
  });

  it("T21 settings can be read and changed", async () => {
    const put = await request(on).put("/api/dev/settings").send({ emailFails: true });
    expect(put.body).toEqual({ emailFails: true, refundsFail: false });
    const get = await request(on).get("/api/dev/settings");
    expect(get.body.emailFails).toBe(true);
    const bad = await request(on).put("/api/dev/settings").send({ emailFails: "yes" });
    expect(bad.status).toBe(400);
  });
});
