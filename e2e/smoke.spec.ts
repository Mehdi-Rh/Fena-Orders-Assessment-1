import { expect, test } from "@playwright/test";

const MAILPIT = "http://localhost:8025";

test("E-01 happy path: shop, coupon, pay, paid, email in Mailpit, refund, Refunded [F1-F20]", async ({
  page,
  request,
}) => {
  const email = "alice.gb@example.com"; // SAVE10 belongs to Alice
  await request.delete(`${MAILPIT}/api/v1/messages`);

  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);

  await page.getByRole("button", { name: /^Add/ }).first().click();
  await page.getByRole("link", { name: /Review order/ }).click();
  await page.getByLabel("Coupon code").fill("SAVE10");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText(/SAVE10 applied/)).toBeVisible();
  await page.getByRole("button", { name: "Create order" }).click();
  await expect(page.getByText("Awaiting payment")).toBeVisible();

  await page.getByRole("link", { name: /with your bank/ }).click();
  await page.getByRole("button", { name: /Demo Bank/ }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Thank you! Your payment is confirmed.").first()).toBeVisible();

  // The worker sends the email through Mailpit.
  await expect
    .poll(async () => {
      const res = await request.get(`${MAILPIT}/api/v1/messages`);
      return ((await res.json()) as { total: number }).total;
    })
    .toBeGreaterThan(0);

  await page.goto(page.url().replace(/\/return$/, ""));
  await page.getByRole("button", { name: "Request refund" }).click();
  await expect(page.getByText(/You can only refund an order once\./)).toBeVisible();
  await page.getByRole("button", { name: "Confirm refund" }).click();
  await expect(page.getByText("Refunded", { exact: true }).first()).toBeVisible();
});
