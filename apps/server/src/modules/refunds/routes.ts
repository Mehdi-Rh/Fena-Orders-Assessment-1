import { Router } from "express";
import type { AppDeps } from "../../app.js";
import { ownOrderId } from "../../http/customer.js";
import { requestRefund } from "./service.js";

export function refundRoutes({ db, config, clock }: AppDeps): Router {
  const router = Router();

  router.post("/orders/:id/refund", async (req, res) => {
    const id = await ownOrderId(db, req);
    res.json(await requestRefund(db, config, clock, id));
  });

  return router;
}
