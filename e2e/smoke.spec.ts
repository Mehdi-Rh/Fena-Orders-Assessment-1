import { expect, test } from "@playwright/test";
import { openBankTab } from "./bank-tab.js";

const MAILPIT = "http://localhost:8025";

// Two smoke journeys run on every push (test:ci). All other journeys run in test:full.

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
  const bank = await openBankTab(page);
  await bank.getByRole("button", { name: "Approve" }).click();
  // A21: the shop tab updates by itself, without a reload.
  await expect(page.getByText("Thank you! Your payment is confirmed.").first()).toBeVisible();
  await bank.close();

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
  await page.getByRole("button", { name: "Yes, refund" }).click();
  await expect(page.getByText("Refunded", { exact: true }).first()).toBeVisible();
});

test("E-11 pay fails, Try again makes a new order, then Cancel [F12, D-02, F9b, D-09]", async ({
  page,
  request,
}) => {
  const email = "alice.gb@example.com";
  const res = await request.post("/api/orders", {
    data: { email, items: [{ productId: "chair-ergo", quantity: 1 }] },
  });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: string };

  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await page.goto(`/orders/${id}`);
  await page.getByRole("link", { name: /with your bank/ }).click();
  const bank = await openBankTab(page);
  await bank.getByRole("button", { name: "Decline" }).click();
  await expect(bank).toHaveURL(/\/return$/); // the bank finished before we close its tab
  await bank.close();
  await expect(page).toHaveURL(new RegExp(`/orders/${id}/return$`));
  await expect(page.getByRole("heading", { name: "Payment failed" })).toBeVisible();

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL(/\/orders\/(?!.*return)[^/]+$/);
  expect(page.url()).not.toContain(id);
  await expect(page.getByText("Awaiting payment")).toBeVisible();

  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByText("Cancelled", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("No money was taken.")).toBeVisible();
});
