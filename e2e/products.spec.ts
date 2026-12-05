import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

async function openShop(page: Page, email = "alice.gb@example.com") {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
}

const card = (page: Page, name: string) => page.getByRole("listitem", { name });

// Other specs pay for the first product (the monitor) on the same DB, so E-04 puts the
// seeded stock back before it checks "Only 2 left".
async function resetMonitorStock() {
  const url =
    process.env.DATABASE_URL_TEST ?? "postgres://postgres:postgres@localhost:5432/orders_test";
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  await db.query("UPDATE products SET in_stock = 2 WHERE id = 'monitor-27'");
  await db.end();
}

test("E-03 prices include VAT in the customer currency [F1, D-10 #1]", async ({
  page,
}) => {
  await openShop(page);
  // 24999 ex VAT + 20% = £299.99 (rounded half up)
  await expect(card(page, "Oak desk")).toContainText("£299.99");
});

test("E-03 a product with no EUR price cannot be added by a EUR customer [D-10 #1]", async ({
  page,
}) => {
  await openShop(page, "brian.ie@example.com");
  const mug = card(page, "Ceramic mug");
  await expect(mug).toContainText("Not available in your currency");
  await expect(mug.getByRole("button", { name: "Add" })).toHaveCount(0);
});

test("E-04 stock labels: Ships later orderable, Sold out not, Only N left caps quantity [F8, D-10 #2]", async ({
  page,
}) => {
  await resetMonitorStock();
  await openShop(page);
  await expect(card(page, "Mechanical keyboard")).toContainText("Ships later");
  await expect(
    card(page, "Mechanical keyboard").getByRole("button", { name: "Add" }),
  ).toBeVisible();

  const headset = card(page, "Studio headset");
  await expect(headset).toContainText("Sold out");
  await expect(headset.getByRole("button", { name: "Add" })).toHaveCount(0);

  const monitor = card(page, "27 inch monitor");
  await expect(monitor).toContainText("Only 2 left");
  await monitor.getByRole("button", { name: "Add", exact: true }).click();
  await monitor.getByRole("button", { name: "Add one 27 inch monitor" }).click();
  await expect(monitor.getByLabel("Quantity of 27 inch monitor")).toHaveText("2");
  await expect(monitor.getByRole("button", { name: "Add one 27 inch monitor" })).toHaveCount(0);
  await expect(monitor).toContainText("Max 2");
});

test("E-03 basket total and it survives a reload", async ({ page }) => {
  await openShop(page);
  await card(page, "A5 notebook").getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("1 item")).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 item")).toBeVisible();
  await expect(page.getByRole("link", { name: "Review order" })).toBeVisible();
});
