import type { Tx } from "../../db/pool.js";

export interface PayableOrder {
  paymentStatus: string;
  reference: string;
  totalMinor: number;
  currency: string;
  paymentDeadlineAt: Date;
}

// Locks the order row first (rule 2), so a second Pay click waits until the first one is done.
export async function lockOrderForPay(tx: Tx, orderId: string): Promise<PayableOrder | null> {
  const result = await tx.query<PayableOrder>(
    `SELECT payment_status AS "paymentStatus", reference, total_minor AS "totalMinor", currency,
            payment_deadline_at AS "paymentDeadlineAt"
       FROM orders WHERE id = $1 FOR UPDATE`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

export async function findAttemptStatus(
  tx: Tx,
  orderId: string,
): Promise<{ id: string; status: string; bankPaymentId: string | null } | null> {
  const result = await tx.query<{ id: string; status: string; bankPaymentId: string | null }>(
    `SELECT id, status, bank_payment_id AS "bankPaymentId"
       FROM payment_attempts WHERE order_id = $1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

export async function insertAttempt(
  tx: Tx,
  orderId: string,
  amountMinor: number,
  currency: string,
  at: Date,
): Promise<string> {
  const result = await tx.query<{ id: string }>(
    `INSERT INTO payment_attempts (order_id, status, amount_minor, currency, created_at, updated_at)
     VALUES ($1, 'initiated', $2, $3, $4, $4) RETURNING id`,
    [orderId, amountMinor, currency, at],
  );
  return result.rows[0]!.id;
}

export async function setOrderProcessing(
  tx: Tx,
  orderId: string,
  bankDeadlineAt: Date,
): Promise<void> {
  await tx.query(
    "UPDATE orders SET payment_status = 'processing', bank_deadline_at = $2 WHERE id = $1",
    [orderId, bankDeadlineAt],
  );
}

export async function setAttemptPending(
  tx: Tx,
  attemptId: string,
  bankPaymentId: string,
  at: Date,
): Promise<void> {
  await tx.query(
    `UPDATE payment_attempts SET status = 'pending', bank_payment_id = $2, updated_at = $3
      WHERE id = $1`,
    [attemptId, bankPaymentId, at],
  );
}

export async function setAttemptFailed(
  tx: Tx,
  attemptId: string,
  reason: string,
  at: Date,
): Promise<void> {
  await tx.query(
    `UPDATE payment_attempts SET status = 'failed', failure_reason = $2, updated_at = $3
      WHERE id = $1`,
    [attemptId, reason, at],
  );
}
