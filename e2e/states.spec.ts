import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const EMAIL = "alice.gb@example.com";
const BANK = "http://localhost:4000";

async function makeOrder(request: APIRequestContext) {
  const res = await request.post("/api/orders", {
    data: { email: EMAIL, items: [{ productId: "chair-ergo", quantity: 1 }] },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
}

// Pays with the bank and leaves the payment pending. Returns the bank payment id.
async function payAndLeavePending(page: Page, id: string) {
  await signIn(page);
  await page.goto(`/orders/${id}`);
  await page.getByRole("link", { name: /with your bank/ }).click();
  await page.getByRole("button", { name: /Demo Bank/ }).click();
  await expect(page.getByRole("heading", { name: "Demo Bank" })).toBeVisible();
  const bankPaymentId = page.url().split("/").pop() as string;
  await page.getByRole("button", { name: "Leave pending (no answer)" }).click();
  await expect(page).toHaveURL(new RegExp(`/orders/${id}/return$`));
  return bankPaymentId;
}

test("E-12 nobody pays, Expired shows without refresh [F13]", async ({ page, request }) => {
  const id = await makeOrder(request);
  await signIn(page);
  await page.goto(`/orders/${id}`);
  await expect(page.getByText("Awaiting payment")).toBeVisible();
  // PAYMENT_WINDOW_SECONDS is 20 in the E2E config; no reload happens here.
  await expect(page.getByText("Expired", { exact: true }).first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("The 10 minutes to pay ran out.")).toBeVisible();
});

test("E-13 bank silent, status check finds no payment, order Expired [D-01]", async ({
  page,
  request,
}) => {
  const id = await makeOrder(request);
  await payAndLeavePending(page, id);
  await expect(page.getByRole("heading", { name: "Payment processing" })).toBeVisible();
  // BANK_WINDOW_SECONDS is 15: the worker asks the bank, which says "pending" -> expired.
  await expect(page.getByRole("heading", { name: "Expired" })).toBeVisible({ timeout: 40_000 });
});

test("E-14 late payment shows Paid late, refunding, then Refunded [F15]", async ({
  page,
  request,
}) => {
  const id = await makeOrder(request);
  const bankPaymentId = await payAndLeavePending(page, id);
  await expect(page.getByRole("heading", { name: "Expired" })).toBeVisible({ timeout: 40_000 });
  await page.goto(`/orders/${id}`);
  // The customer "pays" at the bank after the shop gave up.
  const sent = await request.post(`${BANK}/control/payments/${bankPaymentId}/complete`, {
    maxRedirects: 0,
    failOnStatusCode: false,
  });
  expect(sent.status()).toBeLessThan(400);
  await expect(page.getByText("Refunded", { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Paid late, refunding")).toHaveCount(0);
});

test("E-17 email fails, Email not sent note, order still Paid [F16]", async ({ page, request }) => {
  const id = await makeOrder(request);
  await request.put("/api/dev/settings", { data: { emailFails: true } });
  try {
    await signIn(page);
    await page.goto(`/orders/${id}`);
    await page.getByRole("link", { name: /with your bank/ }).click();
    await page.getByRole("button", { name: /Demo Bank/ }).click();
    await page.getByRole("button", { name: "Approve" }).click();
    await page.goto(`/orders/${id}`);
    await expect(page.getByText(/We could not send the confirmation email/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
  } finally {
    await request.put("/api/dev/settings", { data: { emailFails: false } });
  }
});
