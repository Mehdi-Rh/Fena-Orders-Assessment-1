import { Router } from "express";
import type { AppDeps } from "../../app.js";
import { ownOrderId } from "../../http/customer.js";
import { rateLimit } from "../../http/rate-limit.js";
import type { BankClient } from "./bank-client.js";
import { payOrder } from "./service.js";

export function paymentRoutes({ db, config, clock }: AppDeps, bank: BankClient): Router {
  const router = Router();

  router.post(
    "/orders/:id/pay",
    rateLimit(clock, config.PAY_RATE_LIMIT_PER_MINUTE),
    async (req, res) => {
      const id = await ownOrderId(db, req);
      res.json(await payOrder(db, config, clock, bank, id));
    },
  );

  return router;
}
