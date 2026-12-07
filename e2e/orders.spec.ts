import { expect, test } from "@playwright/test";

async function signIn(page: import("@playwright/test").Page, email: string) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
}

test("E-18 my orders: empty state, this email only, detail with history [F20, F22, D-07 #13]", async ({
  page,
  request,
}) => {
  // ciara has no orders in the fresh test DB
  await signIn(page, "ciara.ie-gbp@example.com");
  await page.getByRole("link", { name: "My orders" }).click();
  await expect(page.getByRole("heading", { name: "No orders yet" })).toBeVisible();

  const res = await request.post("/api/orders", {
    data: { email: "alice.gb@example.com", items: [{ productId: "chair-ergo", quantity: 1 }] },
  });
  const { id, reference } = (await res.json()) as { id: string; reference: string };

  // ciara still sees nothing of alice's order
  await page.reload();
  await expect(page.getByRole("heading", { name: "No orders yet" })).toBeVisible();

  await signIn(page, "alice.gb@example.com");
  await page.getByRole("link", { name: "My orders" }).click();
  const row = page.getByTestId("order-row").filter({ hasText: reference });
  await expect(row).toContainText("Awaiting payment");
  await row.getByRole("link", { name: reference }).click();
  await expect(page).toHaveURL(new RegExp(`/orders/${id}$`));
  // Design 04 (awaiting payment) has no history; the detail page (07) shows it once the order
  // is closed, so cancel first. The page refreshes by itself.
  await request.post(`/api/orders/${id}/cancel`);
  // History is newest first (design 07): the oldest line is the creation.
  await expect(page.getByTestId("order-event").last()).toContainText("Order created");
});
