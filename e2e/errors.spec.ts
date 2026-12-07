import { expect, test } from "@playwright/test";

const LEAKS =
  /stack|at .*\(.*:\d+|select |insert |postgres|syntax error|ECONN|node_modules|secret|password/i;

test("E-19 errors never show internals (no stack trace, no SQL) [N15, N23]", async ({
  page,
  request,
}) => {
  const bad = [
    await request.get("/api/orders/not-a-uuid"),
    await request.get("/api/orders/00000000-0000-4000-8000-000000000000"),
    await request.post("/api/orders", { data: { email: "nope", items: "x" } }),
    await request.post("/api/orders", {
      headers: { "Content-Type": "application/json" },
      data: "{broken json",
    }),
    await request.get("/api/does-not-exist"),
  ];
  for (const res of bad) {
    expect(res.status()).toBeGreaterThanOrEqual(400);
    expect(res.status()).toBeLessThan(500);
    const text = await res.text();
    const body = JSON.parse(text) as { error: { code: string; message: string } };
    expect(body.error.code).toBeTruthy();
    expect(body.error.message).toBeTruthy();
    expect(text).not.toMatch(LEAKS);
  }

  // The screen shows friendly text for a missing order.
  await page.goto("/");
  await page.getByLabel("Email address").fill("alice.gb@example.com");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await page.goto("/orders/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("alert")).toBeVisible();
  const shown = (await page.locator("main").innerText()) ?? "";
  expect(shown).not.toMatch(LEAKS);
});
