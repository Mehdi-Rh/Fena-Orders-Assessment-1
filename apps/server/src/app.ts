import express, { type Express } from "express";
import type { Clock } from "./clock.js";
import type { Config } from "./config.js";
import type { Db } from "./db/pool.js";
import { errorHandler, notFoundHandler } from "./http/errors.js";
import { catalogueRoutes } from "./modules/catalogue/routes.js";
import { orderRoutes } from "./modules/orders/routes.js";

export interface AppDeps {
  db: Db;
  config: Config;
  clock: Clock;
}

// The app is built from its dependencies, so tests can pass a test DB and a fake clock.
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.use(express.json());

  app.get("/health", async (_req, res) => {
    await deps.db.query("SELECT 1");
    res.json({ status: "ok" });
  });

  app.use("/api", catalogueRoutes(deps));
  app.use("/api", orderRoutes(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
