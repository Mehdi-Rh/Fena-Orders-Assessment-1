import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDbConfig } from "../config.js";
import { createPool, withTransaction, type Db } from "./pool.js";

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");

// Applies every numbered .sql file that has not run yet, in order. Each file runs in its own transaction.
export async function migrate(db: Db): Promise<string[]> {
  await db.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const file of files) {
    const done = await db.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file]);
    if (done.rowCount) continue;
    const sql = await readFile(path.join(migrationsDir, file), "utf8");
    await withTransaction(db, async (tx) => {
      await tx.query(sql);
      await tx.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    });
    applied.push(file);
  }
  return applied;
}

// Test DB only: wipe everything, then migrate from scratch.
export async function resetDatabase(db: Db): Promise<void> {
  await db.query("DROP SCHEMA public CASCADE");
  await db.query("CREATE SCHEMA public");
  await migrate(db);
}

async function main(): Promise<void> {
  const config = loadDbConfig();
  const reset = process.argv.includes("--reset");
  const url = reset ? config.DATABASE_URL_TEST : config.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL_TEST is not set");
  const db = createPool(url);
  try {
    if (reset) await resetDatabase(db);
    else await migrate(db);
    console.log(reset ? "Test database reset" : "Migrations done");
  } finally {
    await db.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
