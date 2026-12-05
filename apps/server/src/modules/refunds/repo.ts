import type { Db, Tx } from "../../db/pool.js";

export interface RefundRow {
  id: string;
  status: string;
  reason: string;
  amountMinor: number;
  currency: string;
  attempts: number;
}

const REFUND_COLUMNS = `id, status, reason, amount_minor::int AS "amountMinor", currency, attempts`;

export async function findRefundByOrder(db: Db | Tx, orderId: string): Promise<RefundRow | null> {
  const result = await db.query<RefundRow>(
    `SELECT ${REFUND_COLUMNS} FROM refunds WHERE order_id = $1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

// D-05: UNIQUE order_id. Returns null when a refund already exists (the caller reads it).
export async function insertCustomerRefund(
  tx: Tx,
  orderId: string,
  attempt: { id: string; amountMinor: number; currency: string },
  at: Date,
): Promise<RefundRow | null> {
  const result = await tx.query<RefundRow>(
    `INSERT INTO refunds (order_id, payment_attempt_id, amount_minor, currency, reason, status,
                          created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'customer_request', 'requested', $5, $5)
     ON CONFLICT (order_id) DO NOTHING
     RETURNING ${REFUND_COLUMNS}`,
    [orderId, attempt.id, attempt.amountMinor, attempt.currency, at],
  );
  return result.rows[0] ?? null;
}

export async function setRefundStatus(
  tx: Tx,
  refundId: string,
  status: string,
  lastError: string | null,
  at: Date,
): Promise<void> {
  await tx.query("UPDATE refunds SET status = $2, last_error = $3, updated_at = $4 WHERE id = $1", [
    refundId,
    status,
    lastError,
    at,
  ]);
}

export async function addRefundTry(
  tx: Tx,
  refundId: string,
  lastError: string | null,
  at: Date,
): Promise<void> {
  await tx.query(
    "UPDATE refunds SET attempts = attempts + 1, last_error = $2, updated_at = $3 WHERE id = $1",
    [refundId, lastError, at],
  );
}
