import { Router } from "express";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { HttpError } from "../../http/errors.js";
import { parseInput } from "../../http/validate.js";

const settingsInput = z
  .object({ emailFails: z.boolean().optional(), refundsFail: z.boolean().optional() })
  .strict();

// Names the web uses -> keys in simulator_settings.
const KEYS = { emailFails: "email_fails", refundsFail: "refunds_fail" } as const;

// D4: demo tools for the Simulator page. The whole router is off unless ENABLE_DEV_ENDPOINTS=true.
export function simRoutes({ db, config }: AppDeps): Router {
  const router = Router();

  router.use("/dev", (_req, _res, next) => {
    if (!config.ENABLE_DEV_ENDPOINTS) {
      next(new HttpError(404, "not_found", "We couldn't find that page."));
      return;
    }
    next();
  });

  async function readSettings() {
    const { rows } = await db.query<{ key: string; value: string }>(
      "SELECT key, value FROM simulator_settings",
    );
    const isOn = (key: string) => rows.find((row) => row.key === key)?.value === "true";
    return { emailFails: isOn(KEYS.emailFails), refundsFail: isOn(KEYS.refundsFail) };
  }

  router.get("/dev/jobs", async (_req, res) => {
    const { rows } = await db.query(
      `SELECT id, type, payload, status, attempts, max_attempts AS "maxAttempts",
              run_after AS "runAfter", last_error AS "lastError", created_at AS "createdAt"
         FROM jobs ORDER BY id DESC LIMIT 50`,
    );
    res.json({ jobs: rows });
  });

  router.get("/dev/emails", async (_req, res) => {
    const { rows } = await db.query(
      `SELECT e.id, o.reference, e.to_email AS "toEmail", e.subject, e.status, e.attempts,
              e.last_error AS "lastError", e.sent_at AS "sentAt"
         FROM emails e JOIN orders o ON o.id = e.order_id
        ORDER BY e.id DESC LIMIT 50`,
    );
    res.json({ emails: rows });
  });

  router.get("/dev/settings", async (_req, res) => {
    res.json(await readSettings());
  });

  router.put("/dev/settings", async (req, res) => {
    const input = parseInput(settingsInput, req.body);
    for (const [name, key] of Object.entries(KEYS)) {
      const value = input[name as keyof typeof KEYS];
      if (value === undefined) continue;
      await db.query("UPDATE simulator_settings SET value = $1 WHERE key = $2", [
        String(value),
        key,
      ]);
    }
    res.json(await readSettings());
  });

  return router;
}
