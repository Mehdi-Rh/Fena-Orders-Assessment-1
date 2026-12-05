import { expect, test } from "@playwright/test";

test("D4 simulator page toggles a setting and lists tools", async ({ page, request }) => {
  await page.goto("/simulator");
  await expect(page.getByRole("heading", { name: "Demo tools" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Mailpit/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Demo Bank control panel/ })).toBeVisible();

  const toggle = page.getByRole("button", { name: /Refunds fail/ });
  try {
    await expect(toggle).toContainText("OFF");
    await toggle.click();
    await expect(toggle).toContainText("ON (click");
    const res = await request.get("/api/dev/settings");
    expect(((await res.json()) as { refundsFail: boolean }).refundsFail).toBe(true);
  } finally {
    await request.put("/api/dev/settings", { data: { refundsFail: false } });
  }
});
