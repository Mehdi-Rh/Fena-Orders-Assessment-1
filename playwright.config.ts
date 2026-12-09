import { defineConfig, devices } from "@playwright/test";

import { e2eEnv as env } from "./e2e/env.js";

const run = (file: string) => `node --import tsx ${file}`;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  use: { baseURL: "http://localhost:5173", channel: "chromium" },
  // 10 browser journeys in all (docs/for-ai/strategy/test-plan.md). Rules and screens are checked by
  // unit, component and API tests instead, which are faster and fail more clearly.
  projects: [
    // test:ci, every push: the 2 smoke journeys.
    { name: "smoke", testMatch: "**/smoke.spec.ts", use: { ...devices["Desktop Chrome"] } },
    // test:full: the other journeys at desktop size.
    {
      name: "desktop",
      testIgnore: [
        "**/smoke.spec.ts",
        "**/mobile.spec.ts",
        // T39k: the screenshot script only runs through `npm run ui:check` (it checks nothing).
        ...(process.env.UI_CHECK ? [] : ["**/ui-check.spec.ts"]),
      ],
      use: { ...devices["Desktop Chrome"] },
    },
    // test:full: one phone-size smoke journey (E-20).
    {
      name: "phone",
      testMatch: "**/mobile.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 700 }, hasTouch: true },
    },
  ],
  webServer: [
    {
      command: run("apps/server/src/api.ts"),
      url: "http://localhost:3000/health",
      env,
      reuseExistingServer: false,
    },
    { command: run("apps/server/src/worker.ts"), env, wait: { stdout: /./ } },
    { command: run("apps/fake-bank/src/index.ts"), url: "http://localhost:4000/", env },
    { command: "npm run dev -w @orders/web", url: "http://localhost:5173", env },
  ],
});
