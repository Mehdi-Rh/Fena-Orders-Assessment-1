import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const card = (page: Page, name: string) => page.getByRole("listitem", { name });

async function startReview(
  page: Page,
  email: string,
  products: { name: string; times?: number }[],
) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  for (const product of products) {
    await card(page, product.name).getByRole("button", { name: "Add", exact: true }).click();
    for (let i = 1; i < (product.times ?? 1); i++) {
      await card(page, product.name)
        .getByRole("button", { name: `Add one ${product.name}` })
        .click();
    }
  }
  await page.getByRole("link", { name: "Review order" }).click();
  await expect(page).toHaveURL(/\/review$/);
}

async function applyCoupon(page: Page, code: string) {
  await page.getByLabel("Coupon code").fill(code);
  await page.getByRole("button", { name: "Apply" }).click();
}

test("E-05 every coupon message [F3, D-04]", async ({ page }) => {
  // Alice: unknown, expired, no match is Brian's. "In use" needs an open order holding FURN20.
  await startReview(page, "alice.gb@example.com", [{ name: "A5 notebook" }]);
  await applyCoupon(page, "NOPE");
  await expect(page.getByText("We don't recognise this coupon code.")).toBeVisible();
  await applyCoupon(page, "OLD15");
  await expect(page.getByText("This coupon has expired.")).toBeVisible();
  await applyCoupon(page, "FURN20");
  await expect(
    page.getByText("This coupon doesn't apply to any item in your basket."),
  ).toBeVisible();
  await applyCoupon(page, "SAVE10");
  await expect(page.getByText("SAVE10 applied: 10% off your order.")).toBeVisible();
  await expect(page.getByText("Discount")).toBeVisible();
});

test("E-05 coupon held by another open order [D-04]", async ({ page, request }) => {
  await startReview(page, "alice.gb@example.com", [{ name: "Oak desk" }]);
  // Hold FURN20 with an order made through the API (it frees itself when the order expires).
  const held = await request.post("/api/orders", {
    data: {
      email: "alice.gb@example.com",
      items: [{ productId: "chair-ergo", quantity: 1 }],
      couponCode: "FURN20",
    },
  });
  expect(held.ok()).toBe(true);
  await applyCoupon(page, "FURN20");
  await expect(
    page.getByText(
      "This coupon is already used in another open order. Cancel that order to use it here.",
    ),
  ).toBeVisible();
  // Cancel it so the coupon is free for later tests.
  const { id } = (await held.json()) as { id: string };
  await request.post(`/api/orders/${id}/cancel`);
});

test("E-06 review shows the same numbers as the API [F5]", async ({ page, request }) => {
  await startReview(page, "alice.gb@example.com", [
    { name: "Oak desk" },
    { name: "LED desk lamp" },
  ]);
  await applyCoupon(page, "SAVE10");
  await expect(page.getByText("SAVE10 applied: 10% off your order.")).toBeVisible();

  const response = await request.post("/api/quote", {
    data: {
      email: "alice.gb@example.com",
      items: [
        { productId: "desk-oak", quantity: 1 },
        { productId: "lamp-led", quantity: 1 },
      ],
      couponCode: "SAVE10",
    },
  });
  const quote = (await response.json()) as {
    totalMinor: number;
    vatMinor: number;
    discountDisplayMinor: number;
  };
  const pounds = (minor: number) =>
    `£${(minor / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 })}`;
  await expect(page.getByText("Includes VAT 20% (GB)")).toBeVisible();
  await expect(page.getByText(pounds(quote.vatMinor), { exact: true })).toBeVisible();
  await expect(page.getByText(pounds(quote.totalMinor), { exact: true }).last()).toBeVisible();
  // Design 03: the discount is shown incl. VAT, so Items - Discount = Total on screen (A15).
  await expect(page.getByText(`−${pounds(quote.discountDisplayMinor)}`)).toBeVisible();
});

test("E-06 Create order makes one order and goes to it", async ({ page }) => {
  await startReview(page, "alice.gb@example.com", [{ name: "A5 notebook" }]);
  await page.getByRole("button", { name: "Create order" }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
});

async function drainStock(request: APIRequestContext) {
  // Another customer buys 2 of the 3 shelves while Alice is looking at the review page.
  const res = await request.post("/api/orders", {
    data: { email: "brian.ie@example.com", items: [{ productId: "shelf-pine", quantity: 2 }] },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

test("E-07 stock changed: message shown and basket updated [N23, D-10 #9]", async ({
  page,
  request,
}) => {
  await startReview(page, "alice.gb@example.com", [{ name: "Pine bookshelf", times: 3 }]);
  await expect(card(page, "Pine bookshelf")).toContainText("3 ×");
  const otherOrder = await drainStock(request);
  await page.getByRole("button", { name: "Create order" }).click();
  await expect(
    page.getByText(
      "Sorry, only 1 Pine bookshelf are left. We updated your basket. Please check the new total.",
    ),
  ).toBeVisible();
  await expect(card(page, "Pine bookshelf")).toContainText("1 ×");
  await request.post(`/api/orders/${otherOrder}/cancel`);
});
