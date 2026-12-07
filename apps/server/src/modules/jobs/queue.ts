import type { Clock } from "../../clock.js";
import type { Db, Tx } from "../../db/pool.js";
import { withTransaction } from "../../db/pool.js";

// The outbox: side effects that must not be lost are rows in `jobs` (CLAUDE.md rule 3).

export type JobType = "send_confirmation_email" | "process_refund";

export interface Job {
  id: number;
  type: JobType;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
}

interface JobRow {
  id: number;
  type: JobType;
  payload: Record<string, unknown>;
  status: "pending" | "running";
  attempts: number;
  max_attempts: number;
}

function toJob(row: JobRow): Job {
  return {
    id: row.id,
    type: row.type,
    payload: row.payload,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
  };
}

// Called inside the same transaction as the business change, so both commit or neither does.
export async function enqueue(
  tx: Tx,
  clock: Clock,
  input: { type: JobType; payload: Record<string, unknown>; maxAttempts: number },
): Promise<void> {
  const now = clock.now();
  await tx.query(
    `INSERT INTO jobs (type, payload, max_attempts, run_after, created_at)
     VALUES ($1, $2, $3, $4, $4)`,
    [input.type, JSON.stringify(input.payload), input.maxAttempts, now],
  );
}

// Takes the oldest due job and marks it running. SKIP LOCKED: two workers never get the same row.
// Jobs are processed AT LEAST ONCE: a job still "running" after lockTimeoutSeconds belongs to a
// worker that stopped (crash, restart), so it is taken again (I-28). Handlers must be safe to run
// twice. The stopped try counts as a failed try, so a job that always kills the worker ends as
// failed instead of looping forever (I-39).
export async function claimNext(
  db: Db,
  clock: Clock,
  lockTimeoutSeconds: number,
): Promise<Job | null> {
  const now = clock.now();
  const stuckBefore = new Date(now.getTime() - lockTimeoutSeconds * 1000);
  return withTransaction(db, async (tx) => {
    const found = await tx.query<JobRow>(
      `SELECT id, type, payload, status, attempts, max_attempts FROM jobs
       WHERE (status = 'pending' AND run_after <= $1)
          OR (status = 'running' AND locked_at <= $2)
       ORDER BY run_after, id
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [now, stuckBefore],
    );
    const row = found.rows[0];
    if (!row) return null;

    if (row.status === "running") {
      row.attempts += 1;
      if (row.attempts >= row.max_attempts) {
        await tx.query(
          `UPDATE jobs SET status = 'failed', attempts = $2, last_error = 'worker stopped',
             locked_at = NULL
           WHERE id = $1`,
          [row.id, row.attempts],
        );
        console.error("ALERT support: job failed, the worker stopped during every try", {
          jobId: row.id,
          type: row.type,
        });
        return null; // the worker looks again on its next loop
      }
      await tx.query("UPDATE jobs SET attempts = $2, last_error = 'worker stopped' WHERE id = $1", [
        row.id,
        row.attempts,
      ]);
    }

    await tx.query("UPDATE jobs SET status = 'running', locked_at = $2 WHERE id = $1", [
      row.id,
      now,
    ]);
    return toJob(row);
  });
}

export async function markDone(db: Db, jobId: number): Promise<void> {
  await db.query("UPDATE jobs SET status = 'done', locked_at = NULL WHERE id = $1", [jobId]);
}

// Wait before the next try: RETRY_BASE_MS * 2^(failed tries so far).
export function backoffMs(retryBaseMs: number, failedTries: number): number {
  return retryBaseMs * 2 ** failedTries;
}

export async function markRetry(
  db: Db,
  clock: Clock,
  job: Job,
  error: string,
  retryBaseMs: number,
): Promise<void> {
  const runAfter = new Date(clock.now().getTime() + backoffMs(retryBaseMs, job.attempts));
  await db.query(
    `UPDATE jobs SET status = 'pending', attempts = attempts + 1, last_error = $2,
       run_after = $3, locked_at = NULL
     WHERE id = $1`,
    [job.id, error, runAfter],
  );
}

export async function markFailed(db: Db, job: Job, error: string): Promise<void> {
  await db.query(
    `UPDATE jobs SET status = 'failed', attempts = attempts + 1, last_error = $2, locked_at = NULL
     WHERE id = $1`,
    [job.id, error],
  );
}
