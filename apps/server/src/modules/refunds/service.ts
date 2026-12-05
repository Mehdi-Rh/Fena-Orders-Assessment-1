import { assertMove } from "@orders/shared";
import type { Clock } from "../../clock.js";
import type { Config } from "../../config.js";
import { withTransaction, type Db } from "../../db/pool.js";
import { HttpError } from "../../http/errors.js";
import { enqueue } from "../jobs/queue.js";
import { insertOrderEvent } from "../orders/repo.js";
import { findAttemptStatus, lockOrderForPay } from "../payments/repo.js";
import { findRefundByOrder, insertCustomerRefund } from "./repo.js";

export interface RefundResult {
  refundId: string;
  status: string;
  reason: string;
  amountMinor: number;
  currency: string;
}

function toResult(refund: {
  id: string;
  status: string;
  reason: string;
  amountMinor: number;
  currency: string;
}): RefundResult {
  return {
    refundId: refund.id,
    status: refund.status,
    reason: refund.reason,
    amountMinor: refund.amountMinor,
    currency: refund.currency,
  };
}

// F17-F19, D-05: request a full refund. Asking twice returns the same refund (idempotent).
// The bank is never called here: a job row is saved in the same transaction (rule 3).
export async function requestRefund(
  db: Db,
  config: Config,
  clock: Clock,
  orderId: string,
): Promise<RefundResult> {
  return withTransaction(db, async (tx) => {
    const order = await lockOrderForPay(tx, orderId);
    if (!order) throw new HttpError(404, "order_not_found", "We couldn't find that order.");

    const existing = await findRefundByOrder(tx, orderId);
    if (existing) return toResult(existing);

    const attempt = await findAttemptStatus(tx, orderId);
    if (order.paymentStatus !== "paid" || !attempt || attempt.status !== "completed") {
      throw new HttpError(409, "cannot_refund", "Only a paid order can be refunded.");
    }

    const now = clock.now();
    // Always the full paid amount: partial refunds are out of scope.
    const refund = await insertCustomerRefund(
      tx,
      orderId,
      { id: attempt.id, amountMinor: order.totalMinor, currency: order.currency },
      now,
    );
    if (!refund) throw new Error("Refund row missing after conflict");
    assertMove("refund", "requested", "processing"); // sanity: the first move is allowed
    await enqueue(tx, clock, {
      type: "process_refund",
      payload: { orderId },
      maxAttempts: config.REFUND_MAX_ATTEMPTS,
    });
    await insertOrderEvent(tx, orderId, "refund_requested", {}, now);
    return toResult(refund);
  });
}
