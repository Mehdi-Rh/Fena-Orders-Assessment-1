import express, { type Express } from "express";
import type { Clock } from "./clock.js";
import type { Config } from "./config.js";
import type { Db } from "./db/pool.js";
import { requestLogger } from "./logger.js";
import { errorHandler, notFoundHandler } from "./http/errors.js";
import { catalogueRoutes } from "./modules/catalogue/routes.js";
import { orderRoutes } from "./modules/orders/routes.js";
import { createHttpBankClient, type BankClient } from "./modules/payments/bank-client.js";
import { paymentRoutes } from "./modules/payments/routes.js";
import { refundRoutes } from "./modules/refunds/routes.js";
import { simRoutes } from "./modules/sim/routes.js";
import { webhookRoutes } from "./modules/payments/webhook.js";

export interface AppDeps {
  db: Db;
  config: Config;
  clock: Clock;
  // Optional: tests pass the in-process fake bank, the real app talks HTTP to BANK_URL.
  bank?: BankClient;
}

// The app is built from its dependencies, so tests can pass a test DB and a fake clock.
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.use(requestLogger);
  // The webhook needs the raw body for its signature, so it is mounted before express.json().
  app.use(webhookRoutes(deps));
  app.use(express.json());

  app.get("/health", async (_req, res) => {
    await deps.db.query("SELECT 1");
    res.json({ status: "ok" });
  });

  app.use("/api", catalogueRoutes(deps));
  app.use("/api", orderRoutes(deps));
  app.use("/api", paymentRoutes(deps, deps.bank ?? createHttpBankClient(deps.config)));
  app.use("/api", refundRoutes(deps));
  app.use("/api", simRoutes(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
