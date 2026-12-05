import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../src/clock.js";
import { createPool, withTransaction } from "../src/db/pool.js";
import { claimNext } from "../src/modules/jobs/queue.js";
import { enqueue } from "../src/modules/jobs/queue.js";
import { runNextJob } from "../src/modules/jobs/runner.js";

const db = createPool(process.env.DATABASE_URL_TEST ?? "");
const clock = new FakeClock();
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
    const claims = await Promise.all(Array.from({ length: 10 }, () => claimNext(db, clock)));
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

    await runNextJob(db, clock, handlers, 1000);
    let [job] = await ownJobs();
    expect(job.status).toBe("pending");
    expect(job.attempts).toBe(1);
    expect(job.last_error).toBe("smtp down");
    expect(new Date(job.run_after).getTime()).toBe(clock.now().getTime() + 1000);

    // Not due yet: nobody claims it.
    expect(await claimNext(db, clock)).toBeNull();

    clock.advanceSeconds(3);
    await runNextJob(db, clock, handlers, 1000);
    [job] = await ownJobs();
    expect(job.status).toBe("failed");
    expect(job.attempts).toBe(2);
  });

  it("I-17 successful job is marked done [N1]", async () => {
    await add();
    await runNextJob(db, clock, { send_confirmation_email: async () => {} }, 1000);
    const [job] = await ownJobs();
    expect(job.status).toBe("done");
  });
});
