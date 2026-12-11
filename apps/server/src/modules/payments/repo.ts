import type { Db, Tx } from "../../db/pool.js";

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

// Only fills an empty bank id; a saved one is never replaced (the webhook check compares them).
export async function saveMissingBankPaymentId(
  tx: Tx,
  attemptId: string,
  bankPaymentId: string,
): Promise<void> {
  await tx.query(
    `UPDATE payment_attempts SET bank_payment_id = $2
      WHERE id = $1 AND bank_payment_id IS NULL`,
    [attemptId, bankPaymentId],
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

// D-05: one refund per order (UNIQUE order_id). Late payment refunds are created here.
export async function insertLateRefund(
  tx: Tx,
  orderId: string,
  attempt: { id: string; amountMinor: number; currency: string },
  at: Date,
): Promise<string> {
  const result = await tx.query<{ id: string }>(
    `INSERT INTO refunds (order_id, payment_attempt_id, amount_minor, currency, reason, status,
                          created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'late_payment', 'requested', $5, $5) RETURNING id`,
    [orderId, attempt.id, attempt.amountMinor, attempt.currency, at],
  );
  return result.rows[0]!.id;
}

export interface DueOrder {
  orderId: string;
  bankPaymentId: string | null;
}

// Timer 2: processing orders whose bank window has ended. Plain read: the bank is asked
// outside any transaction, and the decision is re-checked under the row lock.
export async function findOrdersPastBankDeadline(tx: Db | Tx, now: Date): Promise<DueOrder[]> {
  const result = await tx.query<DueOrder>(
    `SELECT o.id AS "orderId", a.bank_payment_id AS "bankPaymentId"
       FROM orders o LEFT JOIN payment_attempts a ON a.order_id = o.id
      WHERE o.payment_status = 'processing' AND o.bank_deadline_at <= $1
      ORDER BY o.bank_deadline_at`,
    [now],
  );
  return result.rows;
}

// Used so a repeated check (each sweep) flags an order only once.
export async function hasOrderEvent(tx: Tx, orderId: string, type: string): Promise<boolean> {
  const result = await tx.query("SELECT 1 FROM order_events WHERE order_id = $1 AND type = $2", [
    orderId,
    type,
  ]);
  return (result.rowCount ?? 0) > 0;
}
