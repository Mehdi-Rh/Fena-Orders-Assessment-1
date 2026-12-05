import { defineConfig } from "vitest/config";

// Integration tests: real Postgres test DB, reset once per run (apps/server/test/setup.ts).
export default defineConfig({
  test: {
    include: ["apps/server/test/**/*.test.ts"],
    globalSetup: ["apps/server/test/setup.ts"],
    fileParallelism: false, // tests share one database
  },
});
