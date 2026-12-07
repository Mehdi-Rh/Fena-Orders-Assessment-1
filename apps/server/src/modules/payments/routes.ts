import { Router } from "express";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { HttpError } from "../../http/errors.js";
import { rateLimit } from "../../http/rate-limit.js";
import { parseInput } from "../../http/validate.js";
import type { BankClient } from "./bank-client.js";
import { payOrder } from "./service.js";

export function paymentRoutes({ db, config, clock }: AppDeps, bank: BankClient): Router {
  const router = Router();

  router.post(
    "/orders/:id/pay",
    rateLimit(clock, config.PAY_RATE_LIMIT_PER_MINUTE),
    async (req, res) => {
      const { id } = parseInput(z.object({ id: z.string() }), req.params);
      if (!z.string().uuid().safeParse(id).success) {
        throw new HttpError(404, "order_not_found", "We couldn't find that order.");
      }
      res.json(await payOrder(db, config, clock, bank, id));
    },
  );

  return router;
}
