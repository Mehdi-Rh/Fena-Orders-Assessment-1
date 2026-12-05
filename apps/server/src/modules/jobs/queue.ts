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
export async function claimNext(db: Db, clock: Clock): Promise<Job | null> {
  const now = clock.now();
  return withTransaction(db, async (tx) => {
    const found = await tx.query<JobRow>(
      `SELECT id, type, payload, attempts, max_attempts FROM jobs
       WHERE status = 'pending' AND run_after <= $1
       ORDER BY run_after, id
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [now],
    );
    const row = found.rows[0];
    if (!row) return null;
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
