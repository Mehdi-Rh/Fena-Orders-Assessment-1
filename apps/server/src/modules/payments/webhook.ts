import { assertMove, canMove, checkWebhookMatch, verifyWebhook } from "@orders/shared";
import { logStatusChange } from "../../logger.js";
import express, { Router } from "express";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import type { Clock } from "../../clock.js";
import type { Config } from "../../config.js";
import { withTransaction, type Db, type Tx } from "../../db/pool.js";
import { HttpError } from "../../http/errors.js";
import { enqueue } from "../jobs/queue.js";
import { insertOrderEvent, lockOrderStatus } from "../orders/repo.js";
import { closeOrder } from "../orders/service.js";
import { findRefundByOrder } from "../refunds/repo.js";
import {
  addCompleted,
  findAttemptForWebhook,
  findOrderReference,
  insertLateRefund,
  insertEmailRow,
  recordWebhookEvent,
  saveMissingBankPaymentId,
  setAttemptStatus,
  setOrderPaid,
  useCoupon,
  type AttemptForWebhook,
} from "./repo.js";

const bankEventSchema = z.object({
  eventId: z.string().min(1),
  type: z.enum(["payment.pending", "payment.completed", "payment.failed"]),
  bankPaymentId: z.string().min(1),
  orderId: z.string().uuid(),
  amountMinor: z.number().int(),
  currency: z.string().min(1),
  failureReason: z.string().optional(),
});
export type BankEvent = z.infer<typeof bankEventSchema>;

// Spec 6, "-> paid": everything below shares ONE transaction, so there is never a paid order
// without its email job (I-09, rule 3).
export async function markPaid(
  tx: Tx,
  config: Config,
  clock: Clock,
  orderId: string,
  customerId: string,
  attempt: AttemptForWebhook,
): Promise<void> {
  const now = clock.now();
  assertMove("attempt", attempt.status, "completed");
  assertMove("order", "processing", "paid");
  logStatusChange("order", orderId, "processing", "paid");
  await setAttemptStatus(tx, attempt.id, "completed", null, now);
  await setOrderPaid(tx, orderId);
  await useCoupon(tx, orderId);
  await addCompleted(tx, customerId);
  await insertEmailRow(tx, orderId, await findOrderReference(tx, orderId));
  await enqueue(tx, clock, {
    type: "send_confirmation_email",
    payload: { orderId },
    maxAttempts: config.EMAIL_MAX_ATTEMPTS,
  });
  await insertOrderEvent(tx, orderId, "paid", {}, now);
}

// F15, D-01: the money arrived after the order expired (or, A08, after the customer cancelled it
// while the bank was slow). The order stays closed; we refund at once.
// The refund row and its job are in the same transaction (rule 3).
async function startLateRefund(
  tx: Tx,
  config: Config,
  clock: Clock,
  orderId: string,
  attempt: AttemptForWebhook,
): Promise<void> {
  const now = clock.now();
  assertMove("attempt", attempt.status, "completed");
  await setAttemptStatus(tx, attempt.id, "completed", null, now);
  await insertLateRefund(tx, orderId, attempt, now);
  await enqueue(tx, clock, {
    type: "process_refund",
    payload: { orderId },
    maxAttempts: config.REFUND_MAX_ATTEMPTS,
  });
  await insertOrderEvent(tx, orderId, "paid_late", {}, now);
}

// Review item 2: the order is already failed (for example the bank call timed out, so we
// failed it), but the bank took the money after all. We must send it back. The attempt stays
// "failed" (a final status in the state table); the order is flagged for support and refunded.
async function refundAfterFailure(
  tx: Tx,
  config: Config,
  clock: Clock,
  event: BankEvent,
  attempt: AttemptForWebhook,
): Promise<void> {
  // A second "completed" message for the same order must not make a second refund (D-05).
  if (await findRefundByOrder(tx, event.orderId)) return;
  const now = clock.now();
  // After a timeout we never saved the bank's payment id; the refund needs it.
  await saveMissingBankPaymentId(tx, attempt.id, event.bankPaymentId);
  await insertOrderEvent(
    tx,
    event.orderId,
    "payment_flagged",
    { reason: "paid_after_failed" },
    now,
  );
  await insertLateRefund(tx, event.orderId, attempt, now);
  await enqueue(tx, clock, {
    type: "process_refund",
    payload: { orderId: event.orderId },
    maxAttempts: config.REFUND_MAX_ATTEMPTS,
  });
  await insertOrderEvent(tx, event.orderId, "paid_late", {}, now);
}

async function applyEvent(
  tx: Tx,
  config: Config,
  clock: Clock,
  event: BankEvent,
  attempt: AttemptForWebhook,
  order: { paymentStatus: string; customerId: string },
): Promise<void> {
  const now = clock.now();
  if (event.type === "payment.pending") {
    // Older status never overwrites newer: only an initiated attempt can become pending.
    if (canMove("attempt", attempt.status, "pending")) {
      await setAttemptStatus(tx, attempt.id, "pending", null, now);
    }
    return;
  }
  const closedWithoutPayment =
    order.paymentStatus === "expired" || order.paymentStatus === "cancelled";
  if (closedWithoutPayment && event.type === "payment.completed") {
    if (canMove("attempt", attempt.status, "completed")) {
      await startLateRefund(tx, config, clock, event.orderId, attempt);
    }
    return;
  }
  if (order.paymentStatus === "failed" && event.type === "payment.completed") {
    await refundAfterFailure(tx, config, clock, event, attempt);
    return;
  }
  // Only a processing order can be paid or failed here.
  if (order.paymentStatus !== "processing") return;
  if (event.type === "payment.completed") {
    await markPaid(tx, config, clock, event.orderId, order.customerId, attempt);
    return;
  }
  const reason = event.failureReason ?? "payment_failed";
  assertMove("attempt", attempt.status, "failed");
  await setAttemptStatus(tx, attempt.id, "failed", reason, now);
  await closeOrder(tx, event.orderId, "failed", reason, now);
}

// F14, N14, D-06: one transaction for dedupe + checks + state change.
export async function handleBankEvent(
  db: Db,
  config: Config,
  clock: Clock,
  event: BankEvent,
): Promise<void> {
  await withTransaction(db, async (tx) => {
    const order = await lockOrderStatus(tx, event.orderId);
    if (!order) {
      console.warn("Bank webhook for unknown order");
      return;
    }
    // Locking the order first means a second copy of the same event waits here, then sees it as seen.
    if (!(await recordWebhookEvent(tx, event.eventId, event.type, clock.now()))) return;

    const attempt = await findAttemptForWebhook(tx, event.orderId);
    const match = attempt ? checkWebhookMatch({ ...attempt, orderId: event.orderId }, event) : null;
    if (!attempt || !match?.ok) {
      console.warn("Bank webhook does not match the payment", match && !match.ok && match.reason);
      await insertOrderEvent(
        tx,
        event.orderId,
        "payment_flagged",
        { eventType: event.type },
        clock.now(),
      );
      return;
    }
    await applyEvent(tx, config, clock, event, attempt, order);
  });
}

export function webhookRoutes({ db, config, clock }: AppDeps): Router {
  const router = Router();

  // The signature covers the exact bytes, so this route reads the raw body (not express.json).
  router.post("/webhooks/bank", express.raw({ type: "*/*" }), async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    const nowUnix = Math.floor(clock.now().getTime() / 1000);
    const header = req.header("X-Bank-Signature");
    if (!verifyWebhook(config.WEBHOOK_SECRET, rawBody, header, nowUnix).ok) {
      throw new HttpError(401, "bad_signature", "Signature check failed.");
    }
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new HttpError(400, "bad_request", "The request could not be read.");
    }
    const parsed = bankEventSchema.safeParse(json);
    if (!parsed.success) throw new HttpError(400, "bad_request", "The request could not be read.");

    await handleBankEvent(db, config, clock, parsed.data);
    res.json({ ok: true });
  });

  return router;
}
