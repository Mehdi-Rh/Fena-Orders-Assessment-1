import { afterAll, describe, expect, it } from "vitest";
import { loadDbConfig } from "../src/config.js";
import { createPool, withTransaction } from "../src/db/pool.js";
import { migrate } from "../src/db/migrate.js";
import { FakeClock } from "../src/clock.js";

const db = createPool(loadDbConfig().DATABASE_URL_TEST ?? "");
afterAll(() => db.end());

const TABLES = [
  "customers",
  "coupons",
  "products",
  "orders",
  "order_lines",
  "payment_attempts",
  "refunds",
  "webhook_events",
  "jobs",
  "emails",
  "order_events",
  "simulator_settings",
];

describe("T02 database", () => {
  it("T02 every table of spec section 5 exists", async () => {
    const result = await db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
    );
    const names = result.rows.map((row) => row.table_name);
    for (const table of TABLES) expect(names).toContain(table);
  });

  it("T02 migrating twice applies nothing the second time", async () => {
    expect(await migrate(db)).toEqual([]);
  });

  it("T02 withTransaction rolls back when the function throws", async () => {
    await expect(
      withTransaction(db, async (tx) => {
        await tx.query("INSERT INTO simulator_settings (key, value) VALUES ('temp', 'x')");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const rows = await db.query("SELECT 1 FROM simulator_settings WHERE key = 'temp'");
    expect(rows.rowCount).toBe(0);
  });

  it("T02 unique order_id on payment_attempts and refunds", async () => {
    const unique = await db.query<{ table_name: string }>(
      `SELECT DISTINCT tc.table_name FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage k USING (constraint_name, table_name)
       WHERE tc.constraint_type = 'UNIQUE' AND k.column_name = 'order_id'`,
    );
    expect(unique.rows.map((r) => r.table_name).sort()).toEqual(["payment_attempts", "refunds"]);
  });

  it("T02 fake clock moves only when told", () => {
    const clock = new FakeClock(new Date("2026-01-01T00:00:00Z"));
    clock.advanceSeconds(90);
    expect(clock.now().toISOString()).toBe("2026-01-01T00:01:30.000Z");
  });
});
