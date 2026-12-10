import { expect, test, type Page } from "@playwright/test";
import { openBankTab } from "./bank-tab.js";

test.use({ viewport: { width: 375, height: 700 }, hasTouch: true });

// N22: no sideways scrolling, and every button/link/input is at least 44px high.
async function checkScreen(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const small = await page.evaluate(() => {
    const found: string[] = [];
    for (const el of document.querySelectorAll("button, a[href], input:not([type=hidden])")) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      // Links inside a sentence are exempt; nav and buttons must be big.
      if (el.tagName === "A" && getComputedStyle(el).display === "inline") continue;
      if (box.height < 43.5)
        found.push(`${el.tagName} "${(el.textContent ?? "").trim().slice(0, 30)}" ${box.height}px`);
    }
    return found;
  });
  expect(small).toEqual([]);
}

test("E-20 phone size: full happy path, buttons usable [N22, D-10 #10]", async ({ page }) => {
  await page.goto("/");
  await checkScreen(page);
  await page.getByLabel("Email address").fill("brian.ie@example.com");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await checkScreen(page);

  await page.getByRole("button", { name: /^Add/ }).first().click();
  await page.getByRole("link", { name: /Review order/ }).click();
  await expect(page.getByRole("button", { name: "Create order" })).toBeVisible();
  await checkScreen(page);
  await page.getByRole("button", { name: "Create order" }).click();
  await expect(page.getByText("Awaiting payment")).toBeVisible();
  await checkScreen(page);

  await page.getByRole("link", { name: /with your bank/ }).click();
  await checkScreen(page);
  const bank = await openBankTab(page);
  await checkScreen(page); // the waiting page with the new-tab note (A21)
  await bank.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Thank you! Your payment is confirmed.").first()).toBeVisible();
  await bank.close();
  await checkScreen(page);

  await page.getByRole("link", { name: "My orders" }).click();
  await expect(page.getByTestId("order-row").first()).toBeVisible();
  await checkScreen(page);
});
