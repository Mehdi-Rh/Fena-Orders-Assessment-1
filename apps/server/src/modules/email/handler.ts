import nodemailer from "nodemailer";
import type { Clock } from "../../clock.js";
import type { Config } from "../../config.js";
import type { Db } from "../../db/pool.js";
import { withTransaction } from "../../db/pool.js";
import type { Job } from "../jobs/queue.js";
import type { JobHandler } from "../jobs/runner.js";
import { insertOrderEvent } from "../orders/repo.js";
import { renderConfirmationEmail, type EmailOrder } from "./render.js";

// Small interface so tests can use a fake transport instead of SMTP.
export interface MailTransport {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<unknown>;
}

export function createSmtpTransport(config: Config): MailTransport {
  return nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: false,
  });
}

const FROM = "Orders demo <orders@demo.example>";

interface OrderRow {
  reference: string;
  currency: string;
  vat_rate_bp: number;
  subtotal_minor: string;
  discount_minor: string;
  vat_minor: string;
  total_minor: string;
  name: string;
  email: string;
}

async function loadEmailOrder(db: Db, orderId: string): Promise<{ order: EmailOrder; to: string }> {
  const found = await db.query<OrderRow>(
    `SELECT o.reference, o.currency, o.vat_rate_bp, o.subtotal_minor, o.discount_minor,
            o.vat_minor, o.total_minor, c.name, c.email
       FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`,
    [orderId],
  );
  const row = found.rows[0];
  if (!row) throw new Error("Order not found for email");
  const lines = await db.query<{
    product_name: string;
    quantity: number;
    line_total_minor: string;
  }>(
    "SELECT product_name, quantity, line_total_minor FROM order_lines WHERE order_id = $1 ORDER BY product_id",
    [orderId],
  );
  return {
    to: row.email,
    order: {
      reference: row.reference,
      customerName: row.name,
      currency: row.currency,
      vatRateBp: row.vat_rate_bp,
      subtotalMinor: Number(row.subtotal_minor),
      discountMinor: Number(row.discount_minor),
      vatMinor: Number(row.vat_minor),
      totalMinor: Number(row.total_minor),
      lines: lines.rows.map((line) => ({
        name: line.product_name,
        quantity: line.quantity,
        lineTotalMinor: Number(line.line_total_minor),
      })),
    },
  };
}

async function emailsFail(db: Db): Promise<boolean> {
  const result = await db.query<{ value: string }>(
    "SELECT value FROM simulator_settings WHERE key = 'email_fails'",
  );
  return result.rows[0]?.value === "true";
}

async function recordAttempt(
  db: Db,
  orderId: string,
  error: string | null,
  now: Date,
  isFinal: boolean,
) {
  await withTransaction(db, async (tx) => {
    if (error === null) {
      await tx.query(
        "UPDATE emails SET status = 'sent', attempts = attempts + 1, last_error = NULL, sent_at = $2 WHERE order_id = $1",
        [orderId, now],
      );
      await insertOrderEvent(tx, orderId, "email_sent", {}, now);
      return;
    }
    // N5: only the last failed try marks the email failed; the order stays paid.
    await tx.query(
      "UPDATE emails SET status = $3, attempts = attempts + 1, last_error = $2 WHERE order_id = $1",
      [orderId, error, isFinal ? "failed" : "pending"],
    );
    if (isFinal) await insertOrderEvent(tx, orderId, "email_failed", {}, now);
  });
}

// Jobs are processed at least once, so the same job can run again (e.g. the worker sent the email,
// then stopped before it marked the job done). Already sent = nothing to do (I-34).
async function alreadySent(db: Db, orderId: string): Promise<boolean> {
  const result = await db.query<{ status: string }>(
    "SELECT status FROM emails WHERE order_id = $1",
    [orderId],
  );
  return result.rows[0]?.status === "sent";
}

export function createEmailHandler(db: Db, clock: Clock, transport: MailTransport): JobHandler {
  return async (job: Job) => {
    const orderId = String(job.payload.orderId);
    if (await alreadySent(db, orderId)) return;
    const isFinal = job.attempts + 1 >= job.maxAttempts;
    try {
      // Simulator switch: behaves like a temporary mail server outage.
      if (await emailsFail(db)) throw new Error("Mail server unavailable (simulated)");
      const { order, to } = await loadEmailOrder(db, orderId);
      const mail = renderConfirmationEmail(order);
      await transport.sendMail({ from: FROM, to, ...mail });
    } catch (error) {
      const text = (error instanceof Error ? error.message : "Email failed").slice(0, 500);
      await recordAttempt(db, orderId, text, clock.now(), isFinal);
      throw error; // the runner schedules the retry (or marks the job failed)
    }
    await recordAttempt(db, orderId, null, clock.now(), false);
  };
}
