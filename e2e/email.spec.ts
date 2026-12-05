import { expect, test } from "@playwright/test";

test("E-02 unknown email shows a clear message [D-07 #2]", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill("nobody@example.com");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByText(
      "We couldn't find a customer with this email. Check the spelling, or use the email from your account.",
    ),
  ).toBeVisible();
});

test("E-02 wrong format is caught before the server", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill("amira@example");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Please enter a full email, like name@example.com.")).toBeVisible();
});

test("E-02 a known email goes to the shop", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill("alice.gb@example.com");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
});
