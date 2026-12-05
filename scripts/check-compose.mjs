// Checks docker-compose.yml without Docker: services, ports, healthchecks and env names.
import { readFileSync } from "node:fs";

const text = readFileSync("docker-compose.yml", "utf8");
const problems = [];

// Top-level service names are the lines with exactly two spaces of indent under "services:".
const servicesPart = text.slice(text.indexOf("\nservices:"));
const services = {};
let current = null;
for (const line of servicesPart.split("\n")) {
  const name = line.match(/^ {2}([a-z-]+):\s*$/);
  if (name) {
    current = name[1];
    services[current] = "";
  } else if (current) {
    services[current] += line + "\n";
  }
}

const wanted = { postgres: "5432", mailpit: "8025", "fake-bank": "4000", api: "3000", web: "5173" };
for (const name of ["postgres", "mailpit", "api", "worker", "fake-bank", "web"]) {
  if (!services[name]) problems.push(`missing service: ${name}`);
}
for (const [name, port] of Object.entries(wanted)) {
  if (services[name] && !services[name].includes(`"${port}:${port}"`)) {
    problems.push(`${name}: port ${port} is not published`);
  }
}
for (const name of ["postgres", "mailpit", "api", "web", "fake-bank"]) {
  if (services[name] && !services[name].includes("healthcheck:"))
    problems.push(`${name}: no healthcheck`);
}

// Every env name in the compose file must exist in config.ts or the fake bank.
const known =
  readFileSync("apps/server/src/config.ts", "utf8") +
  readFileSync("apps/fake-bank/src/index.ts", "utf8");
const envNames = [...text.matchAll(/^ +([A-Z][A-Z0-9_]+): /gm)].map((m) => m[1]);
const extra = new Set(["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB"]);
for (const env of new Set(envNames)) {
  if (!extra.has(env) && !known.includes(env)) problems.push(`unknown env name: ${env}`);
}

for (const app of ["server", "fake-bank", "web"]) {
  try {
    readFileSync(`apps/${app}/Dockerfile`);
  } catch {
    problems.push(`missing apps/${app}/Dockerfile`);
  }
}
if (
  !services.api?.includes("apps/server/Dockerfile") ||
  !services.worker?.includes("apps/server/Dockerfile")
) {
  problems.push("api and worker must both build apps/server/Dockerfile");
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("docker-compose.yml looks right");
