import { assertMove } from "@orders/shared";
import { logStatusChange } from "../../logger.js";
import type { Clock } from "../../clock.js";
import type { Config } from "../../config.js";
import { withTransaction, type Db } from "../../db/pool.js";
import { HttpError } from "../../http/errors.js";
import { insertOrderEvent } from "../orders/repo.js";
import { closeOrder } from "../orders/service.js";
import type { BankClient } from "./bank-client.js";
import {
  findAttemptStatus,
  insertAttempt,
  lockOrderForPay,
  setAttemptFailed,
  setAttemptPending,
  setOrderProcessing,
} from "./repo.js";

export interface PayResult {
  alreadyInProgress: boolean;
  message: string;
  authoriseUrl: string | null;
}

const IN_PROGRESS_MESSAGE =
  "Your payment is already in progress. Please wait for your bank; don't pay twice.";

function authoriseUrlFor(config: Config, bankPaymentId: string | null): string | null {
  return bankPaymentId
    ? `${config.BANK_PUBLIC_URL ?? config.BANK_URL}/authorise/${bankPaymentId}`
    : null;
}

// Step 1 (own transaction): lock the order, make the ONE attempt, order -> processing.
// Returns null when an attempt already exists (D-01, N9: double click is safe).
async function startAttempt(db: Db, config: Config, clock: Clock, orderId: string) {
  return withTransaction(db, async (tx) => {
    const order = await lockOrderForPay(tx, orderId);
    if (!order) throw new HttpError(404, "order_not_found", "We couldn't find that order.");

    // "Already in progress" only while the bank is working on it. A closed order (paid, failed,
    // expired, cancelled) is refused below, even if it has an attempt (I-27).
    const existing = await findAttemptStatus(tx, orderId);
    if (existing && order.paymentStatus === "processing") {
      return { kind: "existing" as const, existing };
    }

    const now = clock.now();
    if (order.paymentStatus !== "pending") {
      throw new HttpError(
        409,
        "cannot_pay",
        "This order can no longer be paid. Open it to see what you can do next.",
      );
    }
    if (now >= order.paymentDeadlineAt) {
      throw new HttpError(409, "payment_window_ended", "The time to pay for this order has ended.");
    }

    assertMove("order", order.paymentStatus, "processing");
    logStatusChange("order", orderId, order.paymentStatus, "processing");
    const attemptId = await insertAttempt(tx, orderId, order.totalMinor, order.currency, now);
    // Timer 2 (D-01): how long we wait for the bank before asking it for the real status.
    const bankDeadline = new Date(now.getTime() + config.BANK_WINDOW_SECONDS * 1000);
    await setOrderProcessing(tx, orderId, bankDeadline);
    await insertOrderEvent(tx, orderId, "payment_started", {}, now);
    return { kind: "new" as const, attemptId, order };
  });
}

// D-01, D-02, N9: Pay. The bank is called OUTSIDE any transaction (rule 3), after the attempt is saved.
export async function payOrder(
  db: Db,
  config: Config,
  clock: Clock,
  bank: BankClient,
  orderId: string,
): Promise<PayResult> {
  const started = await startAttempt(db, config, clock, orderId);
  if (started.kind === "existing") {
    return {
      alreadyInProgress: true,
      message: IN_PROGRESS_MESSAGE,
      authoriseUrl: authoriseUrlFor(config, started.existing.bankPaymentId),
    };
  }

  const { attemptId, order } = started;
  try {
    const created = await bank.createPayment({
      amount: order.totalMinor,
      currency: order.currency,
      reference: order.reference,
      orderId,
      callbackUrl: `${config.API_URL}/webhooks/bank`,
      returnUrl: `${config.WEB_URL}/orders/${orderId}/return`,
      idempotencyKey: attemptId,
    });
    await withTransaction(db, async (tx) => {
      await setAttemptPending(tx, attemptId, created.bankPaymentId, clock.now());
    });
    return {
      alreadyInProgress: false,
      message: "Taking you to your bank.",
      authoriseUrl: authoriseUrlFor(config, created.bankPaymentId),
    };
  } catch {
    // The bank never accepted the payment, so nothing can be paid: fail the order and release stock.
    await withTransaction(db, async (tx) => {
      const now = clock.now();
      await setAttemptFailed(tx, attemptId, "bank_unreachable", now);
      await closeOrder(tx, orderId, "failed", "bank_unreachable", now);
    });
    throw new HttpError(
      502,
      "bank_unavailable",
      "We couldn't reach the bank. Nothing was charged. Please try again.",
    );
  }
}
