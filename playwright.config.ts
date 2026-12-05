import { defineConfig, devices } from "@playwright/test";

// E2E runs against the TEST database with short timers, so nothing waits real minutes.
const testDb = process.env.DATABASE_URL_TEST ?? "postgres://postgres:postgres@localhost:5432/orders_test";
const env = {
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
  ENABLE_DEV_ENDPOINTS: "true",
};
const run = (file: string) => `node --import tsx ${file}`;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  use: { baseURL: "http://localhost:5173", channel: "chromium" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 700 }, hasTouch: true } },
  ],
  webServer: [
    { command: run("apps/server/src/api.ts"), url: "http://localhost:3000/health", env, reuseExistingServer: false },
    { command: run("apps/server/src/worker.ts"), env, wait: { stdout: /./ } },
    { command: run("apps/fake-bank/src/index.ts"), url: "http://localhost:4000/", env },
    { command: "npm run dev -w @orders/web", url: "http://localhost:5173", env },
  ],
});
