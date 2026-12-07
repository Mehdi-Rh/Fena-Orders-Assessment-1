import { defineConfig } from "vitest/config";

// Unit tests only: pure code, no database. Integration tests get their own config (T02).
export default defineConfig({
  test: {
    // .test.tsx = React component tests; they ask for jsdom in their first line.
    include: ["packages/**/*.test.ts", "apps/*/src/**/*.test.ts", "apps/web/src/**/*.test.tsx"],
  },
});
