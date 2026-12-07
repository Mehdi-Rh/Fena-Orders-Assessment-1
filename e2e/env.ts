// E2E runs against the TEST database with short timers, so nothing waits real minutes.
const testDb =
  process.env.DATABASE_URL_TEST ?? "postgres://postgres:postgres@localhost:5432/orders_test";
export const e2eEnv = {
  DATABASE_URL: testDb,
  DATABASE_URL_TEST: testDb,
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET ?? "e2e-secret",
  API_URL: "http://localhost:3000",
  WEB_URL: "http://localhost:5173",
  BANK_URL: "http://localhost:4000",
  PAYMENT_WINDOW_SECONDS: "20",
  BANK_WINDOW_SECONDS: "15",
  BANK_SLOW_NOTICE_SECONDS: "3",
  VITE_BANK_SLOW_NOTICE_SECONDS: "3", // the web reads this one
  SWEEP_INTERVAL_MS: "1000",
  RETRY_BASE_MS: "200",
  PAY_RATE_LIMIT_PER_MINUTE: "1000", // E2E pays many orders from one IP
  ENABLE_DEV_ENDPOINTS: "true",
};
