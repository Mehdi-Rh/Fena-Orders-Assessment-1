// Local Postgres + Mailpit WITHOUT Docker or Homebrew (works on Intel and Apple Silicon Macs).
// Postgres comes from the `embedded-postgres` npm package (ready-made binaries);
// Mailpit is one binary downloaded once from GitHub. Everything lives in ./.local (git-ignored).
//
//   node scripts/local-services.mjs                 start both, keep running until Ctrl+C
//   node scripts/local-services.mjs npm run test:ci start both, run the command, stop both
//
// Settings match .env.example: postgres/postgres on localhost:5432, SMTP 1025, Mailpit web 8025.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const ROOT = path.resolve(import.meta.dirname, "..");
const LOCAL = path.join(ROOT, ".local");
const PG_DIR = path.join(LOCAL, "pg");
const MAILPIT_BIN = path.join(LOCAL, "bin", "mailpit");
const DATABASES = ["orders", "orders_test"];

const pg = new EmbeddedPostgres({
  databaseDir: PG_DIR,
  port: 5432,
  user: "postgres",
  password: "postgres",
  persistent: true, // keep data between runs
  onLog: () => {}, // Postgres is chatty; only errors are shown
  onError: (e) => console.error(String(e)),
});

async function startPostgres() {
  const firstRun = !existsSync(path.join(PG_DIR, "PG_VERSION"));
  if (firstRun) {
    console.log("Postgres: creating the data folder (first run only)");
    await pg.initialise();
  }
  await pg.start();
  const client = pg.getPgClient();
  await client.connect();
  for (const name of DATABASES) {
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (found.rowCount === 0) await pg.createDatabase(name);
  }
  await client.end();
  console.log("Postgres: running on localhost:5432");
  return firstRun;
}

async function downloadMailpit() {
  if (existsSync(MAILPIT_BIN)) return;
  const arch = process.arch === "arm64" ? "arm64" : "amd64";
  const url = `https://github.com/axllent/mailpit/releases/latest/download/mailpit-darwin-${arch}.tar.gz`;
  console.log("Mailpit: downloading (first run only)");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Mailpit download failed: HTTP ${res.status}`);
  const dir = path.dirname(MAILPIT_BIN);
  mkdirSync(dir, { recursive: true });
  const tarFile = path.join(dir, "mailpit.tar.gz");
  const { writeFile, rm } = await import("node:fs/promises");
  await writeFile(tarFile, Buffer.from(await res.arrayBuffer()));
  execFileSync("tar", ["-xzf", tarFile, "-C", dir, "mailpit"]);
  await rm(tarFile);
}

async function startMailpit() {
  await downloadMailpit();
  const child = spawn(MAILPIT_BIN, ["--smtp", "127.0.0.1:1025", "--listen", "127.0.0.1:8025"], {
    stdio: "ignore",
  });
  // Wait until the web page answers, so tests never start too early.
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch("http://127.0.0.1:8025/livez")).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  console.log("Mailpit: SMTP on localhost:1025, inbox at http://localhost:8025");
  return child;
}

function run(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "inherit", cwd: ROOT });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function main() {
  const firstRun = await startPostgres();
  const mailpit = await startMailpit();

  if (!existsSync(path.join(ROOT, ".env"))) {
    execFileSync("cp", [".env.example", ".env"], { cwd: ROOT });
    console.log("Created .env from .env.example");
  }
  if (firstRun) {
    console.log("First run: creating tables and sample data in the dev database");
    await run("npm", ["run", "db:migrate"]);
    await run("npm", ["run", "db:seed"]);
  }

  let stopping = false;
  const stop = async (code) => {
    if (stopping) return;
    stopping = true;
    mailpit.kill();
    await pg.stop();
    console.log("Postgres and Mailpit stopped.");
    process.exit(code);
  };
  process.on("SIGINT", () => stop(0));
  process.on("SIGTERM", () => stop(0));

  const [cmd, ...args] = process.argv.slice(2);
  if (cmd) {
    await stop(await run(cmd, args));
  } else {
    console.log("Ready. Press Ctrl+C to stop.");
  }
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await pg.stop().catch(() => {});
  process.exit(1);
});
