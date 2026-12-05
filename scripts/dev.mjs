// npm run dev: starts api, worker, fake bank and web together. Postgres and Mailpit must already run.
import { spawn } from "node:child_process";

const commands = [
  ["api", "node --env-file-if-exists=.env --import tsx apps/server/src/api.ts"],
  ["worker", "node --env-file-if-exists=.env --import tsx apps/server/src/worker.ts"],
  ["bank", "npm -w apps/fake-bank run start"],
  ["web", "npm -w apps/web run dev"],
];

const children = commands.map(([name, command]) => {
  const child = spawn(command, { shell: true, stdio: "inherit" });
  child.on("exit", (code) => console.log(`[${name}] stopped (${code})`));
  return child;
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    children.forEach((child) => child.kill());
    process.exit(0);
  });
}
