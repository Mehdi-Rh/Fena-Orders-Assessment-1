import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../src/clock.js";
import { loadConfig } from "../src/config.js";
import { createPool, withTransaction } from "../src/db/pool.js";
import { claimNext } from "../src/modules/jobs/queue.js";
import { enqueue } from "../src/modules/jobs/queue.js";
import { runNextJob } from "../src/modules/jobs/runner.js";

const db = createPool(process.env.DATABASE_URL_TEST ?? "");
const clock = new FakeClock();
const testUrl = process.env.DATABASE_URL_TEST ?? "";
const config = loadConfig({ ...process.env, DATABASE_URL: testUrl, WEBHOOK_SECRET: "test-secret" });
const LOCK = config.JOB_LOCK_TIMEOUT_SECONDS;
const timings = { retryBaseMs: 1000, lockTimeoutSeconds: LOCK };
// Marker in the payload so this file only touches its own jobs (test files run in parallel).
const MARK = "t12";

async function add(maxAttempts = 3) {
  await withTransaction(db, (tx) =>
    enqueue(tx, clock, { type: "send_confirmation_email", payload: { mark: MARK }, maxAttempts }),
  );
}

async function ownJobs() {
  const result = await db.query("SELECT * FROM jobs WHERE payload->>'mark' = $1 ORDER BY id", [
    MARK,
  ]);
  return result.rows;
}

beforeEach(async () => {
  await db.query("DELETE FROM jobs WHERE payload->>'mark' = $1", [MARK]);
});
afterAll(async () => {
  await db.query("DELETE FROM jobs WHERE payload->>'mark' = $1", [MARK]);
  await db.end();
});

describe("jobs", () => {
  it("I-15 two workers never claim the same job [N1]", async () => {
    for (let i = 0; i < 5; i++) await add();
    const claims = await Promise.all(Array.from({ length: 10 }, () => claimNext(db, clock, LOCK)));
    const ids = claims.filter((job) => job?.payload.mark === MARK).map((job) => job!.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("I-16 failed job is retried later with backoff, then marked failed [N2]", async () => {
    await add(2);
    const handlers = {
      send_confirmation_email: async () => {
        throw new Error("smtp down");
      },
    };

    await runNextJob(db, clock, handlers, timings);
    let [job] = await ownJobs();
    expect(job.status).toBe("pending");
    expect(job.attempts).toBe(1);
    expect(job.last_error).toBe("smtp down");
    expect(new Date(job.run_after).getTime()).toBe(clock.now().getTime() + 1000);

    // Not due yet: nobody claims it.
    expect(await claimNext(db, clock, LOCK)).toBeNull();

    clock.advanceSeconds(3);
    await runNextJob(db, clock, handlers, timings);
    [job] = await ownJobs();
    expect(job.status).toBe("failed");
    expect(job.attempts).toBe(2);
  });

  it("I-17 successful job is marked done [N1]", async () => {
    await add();
    await runNextJob(db, clock, { send_confirmation_email: async () => {} }, timings);
    const [job] = await ownJobs();
    expect(job.status).toBe("done");
  });

  // A worker that claimed a job and then stopped (crash, restart) never marks it done.
  async function claimAndStop() {
    const job = await claimNext(db, clock, LOCK);
    expect(job?.payload.mark).toBe(MARK);
    return job!;
  }

  it("I-37 a job a live worker took recently is not taken by another worker; after JOB_LOCK_TIMEOUT_SECONDS it is [N4]", async () => {
    await add();
    const first = await claimAndStop();

    clock.advanceSeconds(LOCK - 1);
    expect(await claimNext(db, clock, LOCK)).toBeNull();

    clock.advanceSeconds(1);
    const again = await claimNext(db, clock, LOCK);
    expect(again?.id).toBe(first.id);
    expect(again?.attempts).toBe(1); // the stopped try counts as a failed try
    const [job] = await ownJobs();
    expect(job.status).toBe("running");
    expect(job.last_error).toBe("worker stopped");
  });

  it("I-38 two workers try to take the same stuck job at once: only one gets it [N1, N4]", async () => {
    await add();
    await claimAndStop();
    clock.advanceSeconds(LOCK + 1);

    const claims = await Promise.all(Array.from({ length: 10 }, () => claimNext(db, clock, LOCK)));
    expect(claims.filter((job) => job?.payload.mark === MARK)).toHaveLength(1);
  });

  it("I-39 a job that stops the worker on every try ends as failed, it does not loop forever [N2, N4]", async () => {
    await add(2);
    await claimAndStop(); // try 1: the worker stops
    clock.advanceSeconds(LOCK + 1);
    const last = await claimNext(db, clock, LOCK); // try 2 (the last one): the worker stops again
    expect(last?.attempts).toBe(1);

    clock.advanceSeconds(LOCK + 1);
    expect(await claimNext(db, clock, LOCK)).toBeNull();
    const [job] = await ownJobs();
    expect(job.status).toBe("failed");
    expect(job.attempts).toBe(2);
    expect(job.last_error).toBe("worker stopped");
  });
});
