// Runs one npm script and prints how long it took. Used by test:ci, which must stay under 2 min.
//
//   node scripts/timed.mjs test:ci:steps 120
//   (npm script to run, optional time budget in seconds: over it = a warning, not a failure)
import { spawnSync } from "node:child_process";

const [script, budgetText] = process.argv.slice(2);
if (!script) {
  console.error("Usage: node scripts/timed.mjs <npm script> [budget seconds]");
  process.exit(2);
}

const started = Date.now();
const result = spawnSync("npm", ["run", script], { stdio: "inherit", shell: false });
const seconds = Math.round((Date.now() - started) / 1000);
const time = `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;

console.log(`\n${script}: ${result.status === 0 ? "passed" : "FAILED"} in ${time}`);
const budget = Number(budgetText);
if (budget > 0 && seconds > budget) {
  console.log(`Warning: slower than the ${budget}s budget. Move slow tests to test:full.`);
}
process.exit(result.status ?? 1);
