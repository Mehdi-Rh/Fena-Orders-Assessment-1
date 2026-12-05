import { execSync } from "node:child_process";

// Fresh, migrated and seeded test database before every E2E run.
export default function globalSetup(): void {
  const testDb =
    process.env.DATABASE_URL_TEST ?? "postgres://postgres:postgres@localhost:5432/orders_test";
  const env = { ...process.env, DATABASE_URL: testDb, DATABASE_URL_TEST: testDb };
  execSync("npm run db:reset", { stdio: "inherit", env });
  execSync("npm run db:seed", { stdio: "inherit", env });
}
