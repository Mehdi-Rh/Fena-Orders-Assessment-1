import { Router } from "express";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { parseInput } from "../../http/validate.js";
import { getProductsFor, startSession } from "./service.js";

const emailSchema = z.string().min(1).max(254);

export function catalogueRoutes({ db, config }: AppDeps): Router {
  const router = Router();

  router.post("/session", async (req, res) => {
    const { email } = parseInput(z.object({ email: emailSchema }), req.body);
    res.json(await startSession(db, config, email));
  });

  router.get("/products", async (req, res) => {
    const { email } = parseInput(z.object({ email: emailSchema }), req.query);
    res.json({ products: await getProductsFor(db, config, email) });
  });

  return router;
}
