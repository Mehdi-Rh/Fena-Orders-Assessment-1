import { z } from "zod";
import { createBank } from "./bank.js";

// Entry point: node apps/fake-bank/src/index.ts. Config is read here only.
const env = z
  .object({
    BANK_PORT: z.coerce.number().int().default(4000),
    WEBHOOK_SECRET: z.string().min(1),
  })
  .parse(process.env);

const { app } = createBank({
  webhookSecret: env.WEBHOOK_SECRET,
  nowUnix: () => Math.floor(Date.now() / 1000), // simulator, not business code
  webhookRetryDelayMs: 1000,
});

app.listen(env.BANK_PORT, () => {
  console.log(`Demo Bank listening on ${env.BANK_PORT}`);
});
