import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const EMAIL = "alice.gb@example.com";

async function paidOrderPage(page: Page, request: APIRequestContext) {
  const res = await request.post("/api/orders", {
    data: { email: EMAIL, items: [{ productId: "chair-ergo", quantity: 1 }] },
  });
  const { id } = (await res.json()) as { id: string };
  await page.goto("/");
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await page.goto(`/orders/${id}`);
  await page.getByRole("link", { name: /with your bank/ }).click();
  await page.getByRole("button", { name: /Demo Bank/ }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Thank you! Your payment is confirmed.").first()).toBeVisible();
  await page.goto(`/orders/${id}`);
}

test("E-15 refund: confirm text, requested, then Refunded [F17, F18]", async ({
  page,
  request,
}) => {
  await paidOrderPage(page, request);
  await page.getByRole("button", { name: "Request refund" }).click();
  await expect(
    page.getByText(/We will send £\d+\.\d\d back to the account you paid from\./),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm refund" }).click();
  await expect(page.getByRole("list", { name: "Refund progress" })).toBeVisible();
  await expect(page.getByText("Refunded", { exact: true }).first()).toBeVisible();
});

test("E-16 refund fails after retries: Refund failed, support text, never Refunded [F19, D-05]", async ({
  page,
  request,
}) => {
  await paidOrderPage(page, request);
  await request.put("/api/dev/settings", { data: { refundsFail: true } });
  try {
    await page.getByRole("button", { name: "Request refund" }).click();
    await page.getByRole("button", { name: "Confirm refund" }).click();
    await expect(page.getByText("Refund failed", { exact: true }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByText(/Our support team will email you within 1 working day/).first(),
    ).toBeVisible();
    await expect(page.getByText("Refunded", { exact: true })).toHaveCount(0);
  } finally {
    await request.put("/api/dev/settings", { data: { refundsFail: false } });
  }
});
