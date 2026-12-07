import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const EMAIL = "alice.gb@example.com";

async function makeOrder(request: APIRequestContext) {
  const res = await request.post("/api/orders", {
    data: { email: EMAIL, items: [{ productId: "chair-ergo", quantity: 1 }] },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

async function goToBank(page: Page, id: string) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await page.goto(`/orders/${id}`);
  await page.getByRole("link", { name: /with your bank/ }).click();
  await expect(page.getByRole("heading", { name: "Choose your bank" })).toBeVisible();
  await page.getByRole("button", { name: /Demo Bank/ }).click();
  await expect(page.getByRole("heading", { name: "Demo Bank" })).toBeVisible();
}

test("E-10 choose bank, leave pending, back shows Payment processing then slow text [D-10 #4, #5]", async ({
  page,
  request,
}) => {
  const id = await makeOrder(request);
  await goToBank(page, id);
  await page.getByRole("button", { name: /^Leave pending/ }).click();
  await expect(page).toHaveURL(new RegExp(`/orders/${id}/return$`));
  await expect(page.getByText("Payment processing", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Your bank is taking longer than usual" }),
  ).toBeVisible();
});

test("E-23 bank slow: Cancel order closes the order, with the refund note [A08]", async ({
  page,
  request,
}) => {
  const id = await makeOrder(request);
  await goToBank(page, id);
  await page.getByRole("button", { name: /^Leave pending/ }).click();
  await expect(
    page.getByRole("heading", { name: "Your bank is taking longer than usual" }),
  ).toBeVisible();
  await expect(
    page.getByText("If your bank takes the money after you cancel, we send it back automatically."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByRole("heading", { name: "Cancelled" })).toBeVisible();
});

test("E-11 bank rejects, Payment failed, Try again makes a new order [F12, D-02]", async ({
  page,
  request,
}) => {
  const id = await makeOrder(request);
  await goToBank(page, id);
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page).toHaveURL(new RegExp(`/orders/${id}/return$`));
  await expect(page.getByRole("heading", { name: "Payment failed" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL(/\/orders\/(?!.*return)[^/]+$/);
  expect(page.url()).not.toContain(id);
  await expect(page.getByText("Awaiting payment")).toBeVisible();
  const newId = page.url().split("/").pop();
  await request.post(`/api/orders/${newId}/cancel`);
});
