import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import pino from "pino";

// N15: no secrets and no personal data in logs. Redact by field name, and mask any email
// that ends up inside a free-text message.
const REDACTED_FIELDS = [
  "email",
  "*.email",
  "password",
  "*.password",
  "secret",
  "*.secret",
  "authorization",
  "*.authorization",
  'req.headers["authorization"]',
  'req.headers["x-bank-signature"]',
  "WEBHOOK_SECRET",
  "*.WEBHOOK_SECRET",
  "DATABASE_URL",
  "*.DATABASE_URL",
];

const EMAIL_PATTERN = /[^\s@"']+@[^\s@"']+\.[^\s@"']+/g;

export function maskEmails(text: string): string {
  return text.replace(EMAIL_PATTERN, "[email]");
}

export function createLogger(destination?: pino.DestinationStream) {
  return pino(
    {
      level: process.env.LOG_LEVEL ?? (process.env.VITEST ? "silent" : "info"),
      redact: { paths: REDACTED_FIELDS, censor: "[redacted]" },
      formatters: {
        // Run on every log line, so a typed email in a message cannot leak.
        log: (object) => JSON.parse(maskEmails(JSON.stringify(object))),
      },
      hooks: { logMethod: maskMessage },
    },
    destination,
  );
}

// pino calls this with the raw arguments; the message is the last string argument.
function maskMessage(this: pino.Logger, args: unknown[], method: (...a: unknown[]) => void) {
  const last = args.length - 1;
  if (typeof args[last] === "string") args[last] = maskEmails(args[last]);
  method.apply(this, args);
}

export const logger = createLogger();

// Gives every request an id (also sent back as X-Request-Id) and logs one line when it ends.
export const requestLogger: RequestHandler = (req, res, next) => {
  const requestId = randomUUID();
  res.setHeader("X-Request-Id", requestId);
  res.on("finish", () => {
    // req.path only: the query string and body can hold personal data.
    logger.info(
      { requestId, method: req.method, path: req.path, status: res.statusCode },
      "request",
    );
  });
  next();
};

// N24: every status change is logged with the order id (never the customer's email).
export function logStatusChange(entity: string, orderId: string, from: string, to: string): void {
  logger.info({ entity, orderId, from, to }, "status change");
}
