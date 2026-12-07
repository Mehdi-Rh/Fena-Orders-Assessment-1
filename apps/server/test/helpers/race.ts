import type { Db } from "../../src/db/pool.js";

// Makes a race REAL, not just "two calls in Promise.all that may still run one after the other".
// 1. A separate DB connection locks the order row (SELECT ... FOR UPDATE).
// 2. All operations start. Each one opens its own connection and blocks on that lock.
// 3. We wait until Postgres itself shows that many sessions waiting for a lock.
// 4. We release the lock. Now the operations truly overlap, and Postgres decides who goes first.
export async function raceOnOrder<T>(
  db: Db,
  orderId: string,
  operations: Array<() => Promise<T>>,
): Promise<PromiseSettledResult<T>[]> {
  const blocker = await db.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    const running = Promise.allSettled(operations.map((operation) => operation()));
    await waitForLockWaiters(db, operations.length);
    await blocker.query("ROLLBACK");
    return await running;
  } finally {
    blocker.release();
  }
}

// Integration test files run one after the other (vitest.int.config.ts), so every session
// waiting for a lock in this database belongs to this test.
async function waitForLockWaiters(db: Db, count: number): Promise<void> {
  for (let tries = 0; tries < 200; tries += 1) {
    const result = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((result.rows[0]?.n ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Expected ${count} sessions waiting for the order lock`);
}
