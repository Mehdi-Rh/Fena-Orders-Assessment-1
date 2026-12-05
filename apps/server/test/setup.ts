import { loadDbConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { resetDatabase } from "../src/db/migrate.js";

// Runs once before all integration tests: fresh, migrated test database.
export default async function setup(): Promise<void> {
  const url = loadDbConfig().DATABASE_URL_TEST;
  if (!url) throw new Error("DATABASE_URL_TEST is not set");
  const db = createPool(url);
  try {
    await resetDatabase(db);
  } finally {
    await db.end();
  }
}
