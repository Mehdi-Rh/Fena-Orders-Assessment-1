import type { Request } from "express";
import { z } from "zod";
import type { Db } from "../db/pool.js";
import { normaliseEmail } from "../modules/catalogue/service.js";
import { HttpError } from "./errors.js";
import { parseInput } from "./validate.js";

// Review item 4: a DEMO identity, not real login (login is out of scope).
// The web app sends the email it saved at "sign in" in this header, never in the URL,
// so it does not end up in access logs.
export const CUSTOMER_HEADER = "X-Customer-Email";

const emailSchema = z.object({ email: z.string().trim().min(1).max(254) });

export function customerEmail(req: Request): string {
  return parseInput(emailSchema, { email: req.header(CUSTOMER_HEADER) }).email;
}

function notFound(): HttpError {
  return new HttpError(404, "order_not_found", "We couldn't find that order.");
}

// Every /orders/:id route calls this first. A bad id, a missing email or someone else's order
// all get the same 404, so nobody can find out which order ids exist.
// The owner of an order never changes, so this check can run before the route's transaction.
export async function ownOrderId(db: Db, req: Request): Promise<string> {
  const id = req.params.id;
  const email = req.header(CUSTOMER_HEADER);
  if (typeof id !== "string" || !z.string().uuid().safeParse(id).success || !email) {
    throw notFound();
  }
  const result = await db.query(
    `SELECT 1 FROM orders o JOIN customers c ON c.id = o.customer_id
      WHERE o.id = $1 AND c.email = $2`,
    [id, normaliseEmail(email)],
  );
  if (result.rowCount !== 1) throw notFound();
  return id;
}
