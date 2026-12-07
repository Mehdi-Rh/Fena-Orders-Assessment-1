import { z } from "zod";

// Config only comes from here (CLAUDE.md rule 7). Env vars are validated once at start-up.
const intFromEnv = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  DATABASE_URL_TEST: z.string().min(1).optional(),
  API_URL: z.string().default("http://localhost:3000"),
  WEB_URL: z.string().default("http://localhost:5173"),
  BANK_URL: z.string().default("http://localhost:4000"),
  // The address the customer's browser uses for the bank. Differs from BANK_URL inside docker compose.
  BANK_PUBLIC_URL: z.string().optional(),
  WEBHOOK_SECRET: z.string().min(1),
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: intFromEnv(1025),
  PAYMENT_WINDOW_SECONDS: intFromEnv(600), // Timer 1
  BANK_WINDOW_SECONDS: intFromEnv(900), // Timer 2
  BANK_SLOW_NOTICE_SECONDS: intFromEnv(120),
  SWEEP_INTERVAL_MS: intFromEnv(30000),
  JOB_POLL_INTERVAL_MS: intFromEnv(1000),
  EMAIL_MAX_ATTEMPTS: intFromEnv(5),
  REFUND_MAX_ATTEMPTS: intFromEnv(3),
  RETRY_BASE_MS: intFromEnv(2000),
  // A job still "running" after this long belongs to a worker that stopped; another worker takes it.
  // Must be much longer than the slowest job (bank calls time out after 5 s).
  JOB_LOCK_TIMEOUT_SECONDS: intFromEnv(300),
  PAY_RATE_LIMIT_PER_MINUTE: intFromEnv(10), // N18
  // VAT rates in basis points per delivery country, e.g. {"GB":2000,"IE":2300}
  VAT_RATES: z
    .string()
    .default('{"GB":2000,"IE":2300}')
    .transform((text) => JSON.parse(text) as unknown)
    .pipe(z.record(z.string(), z.number().int().nonnegative())),
  ENABLE_DEV_ENDPOINTS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Only names of the bad variables, never their values (they may be secrets).
    const names = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Invalid configuration: ${names}`);
  }
  return result.data;
}

// Migration scripts and the test setup only need the database URLs, not the whole config.
const dbSchema = schema.pick({ DATABASE_URL: true, DATABASE_URL_TEST: true });

export function loadDbConfig(env: NodeJS.ProcessEnv = process.env): z.infer<typeof dbSchema> {
  const result = dbSchema.safeParse(env);
  if (!result.success) throw new Error("Invalid configuration: DATABASE_URL");
  return result.data;
}
