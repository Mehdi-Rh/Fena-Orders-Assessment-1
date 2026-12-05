import { assertMove } from "@orders/shared";
import { logStatusChange } from "../../logger.js";
import type { Clock } from "../../clock.js";
import { withTransaction, type Db } from "../../db/pool.js";
import type { Job } from "../jobs/queue.js";
import type { JobHandler } from "../jobs/runner.js";
import { insertOrderEvent } from "../orders/repo.js";
import type { BankClient } from "../payments/bank-client.js";
import { addRefundTry, findRefundByOrder, setRefundStatus } from "./repo.js";

async function refundsFail(db: Db): Promise<boolean> {
  const result = await db.query<{ value: string }>(
    "SELECT value FROM simulator_settings WHERE key = 'refunds_fail'",
  );
  return result.rows[0]?.value === "true";
}

async function bankPaymentIdFor(db: Db, orderId: string): Promise<string> {
  const result = await db.query<{ bank_payment_id: string | null }>(
    "SELECT bank_payment_id FROM payment_attempts WHERE order_id = $1",
    [orderId],
  );
  const id = result.rows[0]?.bank_payment_id;
  if (!id) throw new Error("No bank payment to refund");
  return id;
}

// requested -> processing (retries stay inside processing).
async function startProcessing(
  db: Db,
  clock: Clock,
  orderId: string,
  refundId: string,
  status: string,
) {
  if (status !== "requested") return;
  await withTransaction(db, async (tx) => {
    assertMove("refund", "requested", "processing");
    logStatusChange("refund", orderId, "requested", "processing");
    await setRefundStatus(tx, refundId, "processing", null, clock.now());
  });
}

async function recordSuccess(db: Db, clock: Clock, orderId: string, refundId: string) {
  await withTransaction(db, async (tx) => {
    const now = clock.now();
    assertMove("refund", "processing", "refunded");
    await addRefundTry(tx, refundId, null, now);
    logStatusChange("refund", orderId, "processing", "refunded");
    await setRefundStatus(tx, refundId, "refunded", null, now);
    await insertOrderEvent(tx, orderId, "refunded", {}, now);
  });
}

async function recordFailure(
  db: Db,
  clock: Clock,
  orderId: string,
  refundId: string,
  error: string,
  isFinal: boolean,
) {
  await withTransaction(db, async (tx) => {
    const now = clock.now();
    await addRefundTry(tx, refundId, error, now);
    if (!isFinal) return;
    // N6: only after the last try does the refund become failed; it is never shown as refunded.
    assertMove("refund", "processing", "failed");
    logStatusChange("refund", orderId, "processing", "failed");
    await setRefundStatus(tx, refundId, "failed", error, now);
    await insertOrderEvent(tx, orderId, "refund_failed", {}, now);
  });
  if (isFinal) console.error("ALERT support: refund failed after all tries", { refundId });
}

export function createRefundHandler(db: Db, clock: Clock, bank: BankClient): JobHandler {
  return async (job: Job) => {
    const orderId = String(job.payload.orderId);
    const refund = await findRefundByOrder(db, orderId);
    if (!refund) throw new Error("Refund not found");
    // A finished refund is never sent again.
    if (refund.status === "refunded" || refund.status === "failed") return;

    await startProcessing(db, clock, orderId, refund.id, refund.status);
    const isFinal = job.attempts + 1 >= job.maxAttempts;
    try {
      if (await refundsFail(db)) throw new Error("Refunds are failing (simulated)");
      await bank.refund({
        bankPaymentId: await bankPaymentIdFor(db, orderId),
        amountMinor: refund.amountMinor,
        currency: refund.currency,
        refundId: refund.id,
      });
    } catch (error) {
      const text = (error instanceof Error ? error.message : "Refund failed").slice(0, 500);
      await recordFailure(db, clock, orderId, refund.id, text, isFinal);
      throw error; // the runner schedules the retry (or marks the job failed)
    }
    await recordSuccess(db, clock, orderId, refund.id);
  };
}
