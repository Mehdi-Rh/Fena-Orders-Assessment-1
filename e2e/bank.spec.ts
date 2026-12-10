import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { openBankTab } from "./bank-tab.js";

const EMAIL = "alice.gb@example.com";

async function makeOrder(request: APIRequestContext) {
  const res = await request.post("/api/orders", {
    data: { email: EMAIL, items: [{ productId: "chair-ergo", quantity: 1 }] },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

// Returns the bank tab (A21: the bank opens in a new tab).
async function goToBank(page: Page, id: string): Promise<Page> {
  await page.goto("/");
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await page.goto(`/orders/${id}`);
  await page.getByRole("link", { name: /with your bank/ }).click();
  await expect(page.getByRole("heading", { name: "Choose your bank" })).toBeVisible();
  return openBankTab(page);
}

test("E-23 bank slow: Cancel order closes the order, with the refund note [A08]", async ({
  page,
  request,
}) => {
  const id = await makeOrder(request);
  const bank = await goToBank(page, id);
  await bank.getByRole("button", { name: /^Leave pending/ }).click();
  await expect(bank).toHaveURL(/\/return$/); // the bank finished before we close its tab
  await bank.close();
  await expect(
    page.getByRole("heading", { name: "Your bank is taking longer than usual" }),
  ).toBeVisible();
  await expect(
    page.getByText("If your bank takes the money after you cancel, we send it back automatically."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByRole("heading", { name: "Cancelled" })).toBeVisible();
});
