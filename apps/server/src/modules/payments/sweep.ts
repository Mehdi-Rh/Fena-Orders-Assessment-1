import type { Clock } from "../../clock.js";
import { withTransaction, type Db } from "../../db/pool.js";
import type { Config } from "../../config.js";
import { lockOrderStatus } from "../orders/repo.js";
import { closeOrder } from "../orders/service.js";
import type { BankClient } from "./bank-client.js";
import { findAttemptForWebhook, findOrdersPastBankDeadline } from "./repo.js";
import { markPaid } from "./webhook.js";

// F13, N1, N2: expire pending orders whose Timer 1 has ended.
// One order per transaction: SKIP LOCKED means two workers never take the same order,
// and a failure on one order does not roll back the others.
async function expireNextOrder(db: Db, clock: Clock): Promise<boolean> {
  return withTransaction(db, async (tx) => {
    const now = clock.now();
    const due = await tx.query<{ id: string }>(
      `SELECT id FROM orders
       WHERE payment_status = 'pending' AND payment_deadline_at <= $1
       ORDER BY payment_deadline_at
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [now],
    );
    const orderId = due.rows[0]?.id;
    if (!orderId) return false;
    await closeOrder(tx, orderId, "expired", "payment_window_ended", now);
    return true;
  });
}

// Returns how many orders were expired.
export async function expireDueOrders(db: Db, clock: Clock): Promise<number> {
  let count = 0;
  while (await expireNextOrder(db, clock)) count += 1;
  return count;
}

// D-01, spec 7 (Timer 2): the bank was silent. Ask it: completed -> paid, anything else -> expired.
// The bank is asked outside a transaction; the order is then locked and re-read, so a webhook
// that arrived meanwhile wins (I-07: never both paid and expired).
async function settleOrder(
  db: Db,
  config: Config,
  clock: Clock,
  bank: BankClient,
  orderId: string,
  bankPaymentId: string | null,
): Promise<void> {
  let bankStatus = "unknown";
  if (bankPaymentId) {
    try {
      bankStatus = await bank.getPaymentStatus(bankPaymentId);
    } catch {
      return; // Bank unreachable: leave the order processing, try again next sweep.
    }
  }
  await withTransaction(db, async (tx) => {
    const order = await lockOrderStatus(tx, orderId);
    if (!order || order.paymentStatus !== "processing") return;
    const now = clock.now();
    const attempt = await findAttemptForWebhook(tx, orderId);
    if (bankStatus === "completed" && attempt) {
      await markPaid(tx, config, clock, orderId, order.customerId, attempt);
      return;
    }
    await closeOrder(tx, orderId, "expired", "bank_window_ended", now);
  });
}

// Returns how many orders were looked at.
export async function checkSilentBankOrders(
  db: Db,
  config: Config,
  clock: Clock,
  bank: BankClient,
): Promise<number> {
  const due = await findOrdersPastBankDeadline(db, clock.now());
  for (const item of due) {
    await settleOrder(db, config, clock, bank, item.orderId, item.bankPaymentId);
  }
  return due.length;
}
