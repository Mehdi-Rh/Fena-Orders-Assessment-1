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

// D-06: first insert wins. false = we have already seen this eventId.
export async function recordWebhookEvent(
  tx: Tx,
  eventId: string,
  type: string,
  at: Date,
): Promise<boolean> {
  const result = await tx.query(
    `INSERT INTO webhook_events (event_id, type, received_at) VALUES ($1, $2, $3)
     ON CONFLICT (event_id) DO NOTHING`,
    [eventId, type, at],
  );
  return result.rowCount === 1;
}

export interface AttemptForWebhook {
  id: string;
  status: string;
  amountMinor: number;
  currency: string;
  bankPaymentId: string | null;
}

export async function findAttemptForWebhook(
  tx: Tx,
  orderId: string,
): Promise<AttemptForWebhook | null> {
  const result = await tx.query<AttemptForWebhook>(
    `SELECT id, status, amount_minor::int AS "amountMinor", currency,
            bank_payment_id AS "bankPaymentId"
       FROM payment_attempts WHERE order_id = $1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

export async function setAttemptStatus(
  tx: Tx,
  attemptId: string,
  status: string,
  failureReason: string | null,
  at: Date,
): Promise<void> {
  await tx.query(
    `UPDATE payment_attempts SET status = $2, failure_reason = COALESCE($3, failure_reason),
            updated_at = $4 WHERE id = $1`,
    [attemptId, status, failureReason, at],
  );
}

export async function setOrderPaid(tx: Tx, orderId: string): Promise<void> {
  await tx.query("UPDATE orders SET payment_status = 'paid' WHERE id = $1", [orderId]);
}

// Spec 6: coupon is consumed when the order is paid.
export async function useCoupon(tx: Tx, orderId: string): Promise<void> {
  await tx.query(
    `UPDATE coupons SET used_by_order_id = $1, held_by_order_id = NULL
      WHERE held_by_order_id = $1`,
    [orderId],
  );
}

export async function addCompleted(tx: Tx, customerId: string): Promise<void> {
  await tx.query(
    "UPDATE customers SET completed_orders_count = completed_orders_count + 1 WHERE id = $1",
    [customerId],
  );
}

export async function insertEmailRow(tx: Tx, orderId: string, reference: string): Promise<void> {
  await tx.query(
    `INSERT INTO emails (order_id, to_email, subject)
     SELECT o.id, c.email, $2 FROM orders o JOIN customers c ON c.id = o.customer_id
      WHERE o.id = $1`,
    [orderId, `Your order ${reference} is confirmed`],
  );
}

export async function findOrderReference(tx: Tx, orderId: string): Promise<string> {
  const result = await tx.query<{ reference: string }>(
    "SELECT reference FROM orders WHERE id = $1",
    [orderId],
  );
  return result.rows[0]!.reference;
}
