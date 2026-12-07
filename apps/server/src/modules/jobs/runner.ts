import type { Clock } from "../../clock.js";
import type { Db } from "../../db/pool.js";
import { claimNext, markDone, markFailed, markRetry, type Job, type JobType } from "./queue.js";

// One handler per job type. A handler throws when it fails; the runner decides retry or give up.
export type JobHandler = (job: Job) => Promise<void>;
export type JobHandlers = Partial<Record<JobType, JobHandler>>;

// Never store a stack trace or long text in the DB.
function shortError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.slice(0, 500);
}

// Both come from config: RETRY_BASE_MS and JOB_LOCK_TIMEOUT_SECONDS.
export interface JobTimings {
  retryBaseMs: number;
  lockTimeoutSeconds: number;
}

// Runs one due job. Returns false when there was nothing to do.
export async function runNextJob(
  db: Db,
  clock: Clock,
  handlers: JobHandlers,
  timings: JobTimings,
): Promise<boolean> {
  const job = await claimNext(db, clock, timings.lockTimeoutSeconds);
  if (!job) return false;

  try {
    const handler = handlers[job.type];
    if (!handler) throw new Error(`No handler for job type ${job.type}`);
    await handler(job);
    await markDone(db, job.id);
  } catch (error) {
    const message = shortError(error);
    // attempts counts failed tries so far, so this failure is try number attempts + 1.
    if (job.attempts + 1 >= job.maxAttempts) {
      await markFailed(db, job, message);
    } else {
      await markRetry(db, clock, job, message, timings.retryBaseMs);
    }
  }
  return true;
}
