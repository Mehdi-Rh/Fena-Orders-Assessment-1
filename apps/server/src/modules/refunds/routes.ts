import { Router } from "express";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { HttpError } from "../../http/errors.js";
import { parseInput } from "../../http/validate.js";
import { requestRefund } from "./service.js";

export function refundRoutes({ db, config, clock }: AppDeps): Router {
  const router = Router();

  router.post("/orders/:id/refund", async (req, res) => {
    const { id } = parseInput(z.object({ id: z.string() }), req.params);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(404, "order_not_found", "We couldn't find that order.");
    }
    res.json(await requestRefund(db, config, clock, id));
  });

  return router;
}
