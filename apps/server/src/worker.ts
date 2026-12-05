import { realClock } from "./clock.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { expireDueOrders } from "./modules/payments/sweep.js";
import { runNextJob, type JobHandlers } from "./modules/jobs/runner.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);

// Later tasks add handlers (email, refunds) and sweeps (bank status check) here.
const handlers: JobHandlers = {};
const sweeps: Array<() => Promise<unknown>> = [() => expireDueOrders(db, realClock)];

let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function runSweeps(): Promise<void> {
  for (const sweep of sweeps) {
    try {
      await sweep();
    } catch (error) {
      console.error("Sweep failed:", error instanceof Error ? error.message : "unknown error");
    }
  }
}

async function main(): Promise<void> {
  console.log("Worker started");
  let lastSweep = 0;
  while (!stopping) {
    if (Date.now() - lastSweep >= config.SWEEP_INTERVAL_MS) {
      lastSweep = Date.now();
      await runSweeps();
    }
    let didWork = false;
    try {
      didWork = await runNextJob(db, realClock, handlers, config.RETRY_BASE_MS);
    } catch (error) {
      console.error("Job loop error:", error instanceof Error ? error.message : "unknown error");
    }
    // Only wait when the queue is empty.
    if (!didWork) await sleep(config.JOB_POLL_INTERVAL_MS);
  }
  // Finish: the current job already completed above; close the pool and exit.
  await db.end();
  console.log("Worker stopped");
}

void main();
