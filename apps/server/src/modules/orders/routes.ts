import { itemsSchema } from "@orders/shared";
import { Router } from "express";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { parseInput } from "../../http/validate.js";
import { createOrder, getQuote } from "./service.js";

// F2, rule 5: only email, items and coupon are read. Any price/total/status sent is ignored.
const quoteSchema = z.object({
  email: z.string().min(1).max(254),
  items: itemsSchema,
  couponCode: z.string().max(50).optional(),
});

export function orderRoutes({ db, config, clock }: AppDeps): Router {
  const router = Router();

  router.post("/quote", async (req, res) => {
    const input = parseInput(quoteSchema, req.body);
    res.json(await getQuote(db, config, input));
  });

  // Same input as the quote. The client never sends prices, totals or statuses (rule 5).
  router.post("/orders", async (req, res) => {
    const input = parseInput(quoteSchema, req.body);
    res.status(201).json(await createOrder(db, config, clock, input));
  });

  return router;
}
