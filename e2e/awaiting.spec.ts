import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const EMAIL = "alice.gb@example.com";

async function makeOrder(request: APIRequestContext, couponCode?: string) {
  const res = await request.post("/api/orders", {
    data: { email: EMAIL, items: [{ productId: "chair-ergo", quantity: 1 }], couponCode },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

async function openOrder(page: Page, id: string) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await page.goto(`/orders/${id}`);
}

test("E-08 awaiting payment shows countdown, Pay and Cancel [F23, D-10 #7]", async ({
  page,
  request,
}) => {
  const id = await makeOrder(request);
  await openOrder(page, id);
  await expect(page.getByText("Awaiting payment")).toBeVisible();
  await expect(page.getByRole("timer")).toContainText(/\d\d:\d\d left/);
  await expect(page.getByRole("timer")).toContainText(/Pay before \d\d:\d\d/);
  await expect(page.getByRole("link", { name: /with your bank/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel order" })).toBeVisible();
  await request.post(`/api/orders/${id}/cancel`);
});

test("E-09 cancel shows Cancelled and the coupon works again [F9b, D-09]", async ({
  page,
  request,
}) => {
  const id = await makeOrder(request, "FURN20");
  await openOrder(page, id);
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(page.getByText("No money was taken.")).toBeVisible();
  const again = await request.post("/api/orders", {
    data: {
      email: EMAIL,
      items: [{ productId: "chair-ergo", quantity: 1 }],
      couponCode: "FURN20",
    },
  });
  expect(again.ok()).toBe(true);
  const { id: newId } = (await again.json()) as { id: string };
  await request.post(`/api/orders/${newId}/cancel`);
});
