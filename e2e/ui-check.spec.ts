// T39k: takes a picture of every screen at 1280px (desktop design) and 375px (mobile design).
// It checks nothing: a human puts the pictures next to docs/for-ai/design/png.
// Run with `npm run ui:check` (NOT part of test:ci or test:full). Pictures: test-results/ui-check/.
// Orders are made through the API and the fake bank, not through the page, so this script
// keeps working when page texts change. One exception: 05b-bank-tab needs the real click on
// "Demo Bank", because only a click opens the new bank tab (A21).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const ALICE = "alice.gb@example.com"; // GB, GBP, has coupons
// Review item 4: order routes need the customer email in this header (demo identity).
const AS_CUSTOMER = { "X-Customer-Email": ALICE };
const CIARA = "ciara.ie-gbp@example.com"; // never orders here: used for the empty list
const BANK = "http://localhost:4000";
const OUT = "test-results/ui-check";

const SIZES = [
  { name: "desktop", width: 1280, height: 900 },
  { name: "mobile", width: 375, height: 812 },
] as const;

test.describe.configure({ timeout: 300_000 });

async function shot(page: Page, name: string, path: string) {
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/${name}-${size.name}.png`, fullPage: true });
  }
}

async function signIn(page: Page, email: string) {
  await page.goto("/");
  await page.evaluate((value) => localStorage.setItem("orders-demo-email", value), email);
  const res = await page.request.post("/api/session", { data: { email } });
  const customer = (await res.json()) as { deliveryCountry: string; currency: string };
  await page.evaluate(
    (value) => localStorage.setItem("orders-demo-customer", value),
    JSON.stringify(customer),
  );
}

async function setBasket(page: Page, basket: Record<string, number>) {
  await page.evaluate(
    (value) => localStorage.setItem("orders-demo-basket", value),
    JSON.stringify(basket),
  );
}

type Items = { productId: string; quantity: number }[];

async function makeOrder(request: APIRequestContext, items: Items, couponCode?: string) {
  const res = await request.post("/api/orders", {
    data: { email: ALICE, items, ...(couponCode ? { couponCode } : {}) },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

// Starts the payment and answers at the bank: approve, decline or pending.
async function pay(
  request: APIRequestContext,
  id: string,
  action: "approve" | "decline" | "pending",
) {
  const res = await request.post(`/api/orders/${id}/pay`, { data: {}, headers: AS_CUSTOMER });
  expect(res.ok()).toBe(true);
  const { authoriseUrl } = (await res.json()) as { authoriseUrl: string };
  const bankPaymentId = authoriseUrl.split("/").pop() as string;
  await request.post(`${BANK}/authorise/${bankPaymentId}/${action}`, {
    maxRedirects: 0,
    failOnStatusCode: false,
  });
  return { authoriseUrl, bankPaymentId };
}

async function waitForLabel(request: APIRequestContext, id: string, text: string) {
  await expect
    .poll(
      async () =>
        (
          (await (await request.get(`/api/orders/${id}`, { headers: AS_CUSTOMER })).json()) as {
            label: { text: string };
          }
        ).label.text,
      {
        timeout: 60_000,
      },
    )
    .toBe(text);
}

test("E-24 every screen at 1280 and 375", async ({ page, request }) => {
  const basket = { "desk-oak": 1, "chair-ergo": 2, "keyboard-mech": 1 };
  const items: Items = Object.entries(basket).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));

  // 01 Email: empty, then unknown email
  await shot(page, "01-email", "/");
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto("/");
    await page.getByLabel(/email/i).fill("nobody@example.com");
    await page.getByRole("button", { name: /continue/i }).click();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/01-email-unknown-${size.name}.png`, fullPage: true });
  }

  // 06 empty list (Ciara has no orders)
  await signIn(page, CIARA);
  await shot(page, "08-orders-empty", "/orders");

  await signIn(page, ALICE);

  // 02 Products, empty basket then with a basket
  await setBasket(page, {});
  await shot(page, "02-products-empty-basket", "/shop");
  await setBasket(page, basket);
  await shot(page, "02-products", "/shop");

  // 03 Review, with and without a coupon
  await shot(page, "03-review", "/review");
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto("/review");
    const coupon = page.getByLabel(/coupon/i).first();
    await coupon.fill("FURN20");
    await coupon.press("Enter");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/03-review-coupon-${size.name}.png`, fullPage: true });
  }

  // 04 Awaiting payment
  const awaiting = await makeOrder(request, items, "FURN20");
  await shot(page, "04-awaiting", `/orders/${awaiting}`);

  // 05 Choose bank + the fake bank page
  await shot(page, "05-choose-bank", `/orders/${awaiting}/bank`);
  const bankOrder = await makeOrder(request, [{ productId: "lamp-led", quantity: 1 }]);
  const { authoriseUrl } = await (async () => {
    const res = await request.post(`/api/orders/${bankOrder}/pay`, {
      data: {},
      headers: AS_CUSTOMER,
    });
    return (await res.json()) as { authoriseUrl: string };
  })();
  await shot(page, "05-fake-bank", authoriseUrl);

  // 05b Back from the bank: processing, then the slow notice (BANK_SLOW_NOTICE_SECONDS=3)
  const processing = await makeOrder(request, [{ productId: "notebook-a5", quantity: 2 }]);
  await pay(request, processing, "pending");
  await shot(page, "05b-processing", `/orders/${processing}/return`);
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto(`/orders/${processing}/return`);
    await page.waitForTimeout(4_500);
    await page.screenshot({ path: `${OUT}/05b-processing-slow-${size.name}.png`, fullPage: true });
  }

  // 05b The bank opened in a new tab (A21): this tab waits. Needs the real click (it opens the tab),
  // so one new order per size. The picture is taken before the 3-second slow notice.
  for (const size of SIZES) {
    const tabOrder = await makeOrder(request, [{ productId: "notebook-a5", quantity: 1 }]);
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto(`/orders/${tabOrder}/bank`);
    const popup = page.waitForEvent("popup");
    await page.getByRole("button", { name: /Demo Bank/ }).click();
    const bankTab = await popup;
    await page.waitForURL(/\/return$/); // close the bank tab only after this tab moved on
    await bankTab.close();
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/05b-bank-tab-${size.name}.png`, fullPage: true });
  }

  // 07 states
  const paid = await makeOrder(request, items, "SAVE10"); // FURN20 is held by the awaiting order
  await pay(request, paid, "approve");
  await waitForLabel(request, paid, "Paid");
  await shot(page, "07-paid", `/orders/${paid}`);
  await shot(page, "05b-paid", `/orders/${paid}/return`);

  const failed = await makeOrder(request, [{ productId: "lamp-led", quantity: 2 }]);
  await pay(request, failed, "decline");
  await waitForLabel(request, failed, "Payment failed");
  await shot(page, "07-failed", `/orders/${failed}`);
  await shot(page, "05b-failed", `/orders/${failed}/return`);

  const cancelled = await makeOrder(request, [{ productId: "notebook-a5", quantity: 1 }]);
  await request.post(`/api/orders/${cancelled}/cancel`, { data: {}, headers: AS_CUSTOMER });
  await shot(page, "07-cancelled", `/orders/${cancelled}`);

  const refunded = await makeOrder(request, [{ productId: "desk-oak", quantity: 1 }]);
  await pay(request, refunded, "approve");
  await waitForLabel(request, refunded, "Paid");
  await request.post(`/api/orders/${refunded}/refund`, { data: {}, headers: AS_CUSTOMER });
  await waitForLabel(request, refunded, "Refunded");
  await shot(page, "07-refunded", `/orders/${refunded}`);

  const refundFailed = await makeOrder(request, [{ productId: "lamp-led", quantity: 1 }]);
  await pay(request, refundFailed, "approve");
  await waitForLabel(request, refundFailed, "Paid");
  await request.post(`${BANK}/control/refunds-fail`, { data: { refundsFail: true } });
  try {
    await request.post(`/api/orders/${refundFailed}/refund`, { data: {}, headers: AS_CUSTOMER });
    await shot(page, "07-refunding", `/orders/${refundFailed}`);
    await waitForLabel(request, refundFailed, "Refund failed");
    await shot(page, "07-refund-failed", `/orders/${refundFailed}`);
  } finally {
    await request.post(`${BANK}/control/refunds-fail`, { data: { refundsFail: false } });
  }

  await request.put("/api/dev/settings", { data: { emailFails: true } });
  try {
    const noEmail = await makeOrder(request, [{ productId: "notebook-a5", quantity: 1 }]);
    await pay(request, noEmail, "approve");
    await waitForLabel(request, noEmail, "Paid");
    await expect
      .poll(
        async () =>
          (
            (await (
              await request.get(`/api/orders/${noEmail}`, { headers: AS_CUSTOMER })
            ).json()) as {
              emailNote: string | null;
            }
          ).emailNote,
        {
          timeout: 60_000,
        },
      )
      .not.toBeNull();
    await shot(page, "07-email-not-sent", `/orders/${noEmail}`);
  } finally {
    await request.put("/api/dev/settings", { data: { emailFails: false } });
  }

  // Expired (PAYMENT_WINDOW_SECONDS=20 in the E2E config)
  const expired = await makeOrder(request, [{ productId: "notebook-a5", quantity: 1 }]);
  await waitForLabel(request, expired, "Expired");
  await shot(page, "07-expired", `/orders/${expired}`);

  // Paid late: bank silent, shop gives up (BANK_WINDOW_SECONDS=15), then the money arrives
  const late = await makeOrder(request, [{ productId: "lamp-led", quantity: 1 }]);
  const { bankPaymentId } = await pay(request, late, "pending");
  await waitForLabel(request, late, "Expired");
  await request.post(`${BANK}/control/payments/${bankPaymentId}/complete`, {
    maxRedirects: 0,
    failOnStatusCode: false,
  });
  await waitForLabel(request, late, "Refunded");
  await shot(page, "07-paid-late-refunded", `/orders/${late}`);

  // 06 the list with every status above
  await shot(page, "06-orders", "/orders");

  // Demo tools page (keeps its look, uses shared parts)
  await shot(page, "99-demo-tools", "/simulator");
});
