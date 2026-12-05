import pg from "pg";

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

// bigint columns (money) come back as strings by default; money is always integer minor units,
// and amounts stay far below 2^53, so we parse them to numbers.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export function createPool(connectionString: string): Db {
  return new pg.Pool({ connectionString });
}

// Runs fn inside one transaction: commit if it returns, roll back if it throws.
export async function withTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  try {
    await tx.query("BEGIN");
    const result = await fn(tx);
    await tx.query("COMMIT");
    return result;
  } catch (error) {
    await tx.query("ROLLBACK");
    throw error;
  } finally {
    tx.release();
  }
}
