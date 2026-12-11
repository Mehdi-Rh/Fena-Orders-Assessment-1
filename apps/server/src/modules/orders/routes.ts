import { itemsSchema } from "@orders/shared";
import { Router } from "express";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { customerEmail, ownOrderId } from "../../http/customer.js";
import { parseInput } from "../../http/validate.js";
import {
  cancelOrder,
  createOrderWithKey,
  getOrderDetail,
  getQuote,
  listOrders,
  tryAgain,
} from "./service.js";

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
    const { key } = parseInput(z.object({ key: z.string().trim().min(1).max(200).nullable() }), {
      key: req.header("Idempotency-Key") ?? null,
    });
    const { order, replayed } = await createOrderWithKey(db, config, clock, input, key);
    res.status(replayed ? 200 : 201).json(order);
  });

  router.get("/orders", async (req, res) => {
    res.json(await listOrders(db, config, clock, customerEmail(req)));
  });

  router.get("/orders/:id", async (req, res) => {
    const id = await ownOrderId(db, req);
    res.json(await getOrderDetail(db, config, clock, id));
  });

  router.post("/orders/:id/cancel", async (req, res) => {
    const id = await ownOrderId(db, req);
    res.json(await cancelOrder(db, config, clock, id));
  });

  router.post("/orders/:id/try-again", async (req, res) => {
    const id = await ownOrderId(db, req);
    res.status(201).json(await tryAgain(db, config, clock, id));
  });

  return router;
}
