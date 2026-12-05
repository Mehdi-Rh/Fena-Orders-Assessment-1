import { defineConfig } from "vitest/config";

// Unit tests only: pure code, no database. Integration tests get their own config (T02).
export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts", "apps/*/src/**/*.test.ts"],
  },
});
