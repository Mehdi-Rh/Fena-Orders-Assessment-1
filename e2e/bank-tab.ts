import { expect, type Page } from "@playwright/test";

// A21: "Demo Bank" opens the bank in a NEW tab. This tab moves to the return page,
// shows the new-tab note and updates by itself. Returns the bank tab.
export async function openBankTab(page: Page): Promise<Page> {
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: /Demo Bank/ }).click();
  const bank = await popup;
  await expect(bank.getByRole("heading", { name: "Demo Bank" })).toBeVisible();
  await expect(page).toHaveURL(/\/orders\/[^/]+\/return$/);
  await expect(
    page.getByText(
      "The bank page opened in a new tab. Approve or decline the payment there, then come back here. This page updates by itself.",
    ),
  ).toBeVisible();
  return bank;
}
