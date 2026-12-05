import { execFileSync } from "node:child_process";

// E-21 starts its own worker, which Playwright does not know about. Stop every worker at the
// end so none keeps running against the test database.
export default function globalTeardown(): void {
  try {
    execFileSync("pkill", ["-f", "apps/server/src/worker.ts"]);
  } catch {
    // pkill exits 1 when nothing matched
  }
}
