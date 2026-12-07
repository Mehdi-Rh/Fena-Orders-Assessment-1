// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Product, Quote } from "./api.ts";
import { ProductsPage } from "./pages/ProductsPage.tsx";
import { ReviewPage } from "./pages/ReviewPage.tsx";
import { saveEmail } from "./session.ts";
import { fakeApi, jsonResponse, renderPage } from "./test-utils.tsx";

beforeEach(() => saveEmail("alice.gb@example.com"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

// Prices are incl. VAT, as the API sends them (the server works out VAT, the page only shows it).
function product(id: string, name: string, extra: Partial<Product> = {}): Product {
  return {
    id,
    name,
    shortDescription: "",
    category: null,
    priceMinor: 1200,
    currency: "GBP",
    availability: null,
    canAdd: true,
    maxQuantity: 99,
    ...extra,
  };
}

const SHOP = [
  product("desk-oak", "Oak desk", { priceMinor: 29999, category: "furniture" }),
  product("mug", "Ceramic mug", {
    priceMinor: null,
    availability: "Not available in your currency",
    canAdd: false,
    maxQuantity: 0,
  }),
  product("headset", "Studio headset", { availability: "Sold out", canAdd: false, maxQuantity: 0 }),
  product("keyboard", "Mechanical keyboard", { availability: "Ships later" }),
  product("monitor", "27 inch monitor", { availability: "Only 2 left", maxQuantity: 2 }),
];

const card = (name: string) => within(screen.getByRole("listitem", { name }));

describe("shop page", () => {
  it("C-05 prices incl. VAT; products that cannot be ordered have no Add button; Only N left caps the quantity [F1, F8, D-10 #1, #2]", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({ "GET /api/products": () => jsonResponse(200, { products: SHOP }) }),
    );
    renderPage(<ProductsPage />);
    await screen.findByText("Oak desk");

    expect(card("Oak desk").getByText("£299.99")).toBeTruthy();
    expect(card("Ceramic mug").getAllByText("Not available in your currency").length).toBe(1);
    expect(card("Ceramic mug").queryByRole("button", { name: "Add" })).toBeNull();
    expect(card("Studio headset").getAllByText("Sold out").length).toBeGreaterThan(0);
    expect(card("Studio headset").queryByRole("button", { name: "Add" })).toBeNull();
    expect(card("Mechanical keyboard").getByText("Ships later")).toBeTruthy();
    expect(card("Mechanical keyboard").getByRole("button", { name: "Add" })).toBeTruthy();

    // Only 2 left: Add, +1, then the + turns into "Max 2" (no disabled button, rule 11).
    fireEvent.click(card("27 inch monitor").getByRole("button", { name: "Add" }));
    fireEvent.click(
      card("27 inch monitor").getByRole("button", { name: "Add one 27 inch monitor" }),
    );
    expect(card("27 inch monitor").getByLabelText("Quantity of 27 inch monitor").textContent).toBe(
      "2",
    );
    expect(
      card("27 inch monitor").queryByRole("button", { name: "Add one 27 inch monitor" }),
    ).toBeNull();
    expect(card("27 inch monitor").getByText("Max 2")).toBeTruthy();
  });

  it("C-05 the basket total is shown and the basket survives a reload [spec 10]", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({ "GET /api/products": () => jsonResponse(200, { products: SHOP }) }),
    );
    renderPage(<ProductsPage />);
    fireEvent.click(
      (await screen.findByRole("listitem", { name: "Oak desk" })).querySelector("button")!,
    );
    expect(screen.getByText("1 item")).toBeTruthy();
    expect(screen.getAllByText("£299.99").length).toBe(2); // card + basket bar

    cleanup(); // like closing the page; the basket is in localStorage
    renderPage(<ProductsPage />);
    expect(await screen.findByText("1 item")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review order" })).toBeTruthy();
  });
});

// A small fake quote: 10.00 + 20% VAT per item; SAVE10 takes 10% off. Coupon answers come from
// the server in real life (U-05, quote tests); here the page only has to show them.
const COUPON_ANSWERS: Record<string, { applied: boolean; message: string }> = {
  NOPE: { applied: false, message: "We don't recognise this coupon code." },
  OLD15: { applied: false, message: "This coupon has expired." },
  FURN20: { applied: false, message: "This coupon doesn't apply to any item in your basket." },
  HELD: {
    applied: false,
    message: "This coupon is already used in another open order. Cancel that order to use it here.",
  },
  SAVE10: { applied: true, message: "SAVE10 applied: 10% off your order." },
};

function fakeQuote(body: unknown): Quote {
  const { items, couponCode } = body as {
    items: { productId: string; quantity: number }[];
    couponCode?: string;
  };
  const answer = couponCode ? COUPON_ANSWERS[couponCode] : undefined;
  const lines = items.map((item) => ({
    productId: item.productId,
    productName: "Pine bookshelf",
    category: "furniture",
    unitPriceMinor: 1000,
    quantity: item.quantity,
    lineTotalMinor: 1200 * item.quantity,
    unitDisplayMinor: 1200,
    discountDisplayMinor: answer?.applied ? 120 * item.quantity : 0,
  }));
  const items1200 = lines.reduce((sum, line) => sum + 1200 * line.quantity, 0);
  const discount = lines.reduce((sum, line) => sum + line.discountDisplayMinor, 0);
  return {
    currency: "GBP",
    deliveryCountry: "GB",
    vatRateBp: 2000,
    lines,
    subtotalMinor: items1200 / 1.2,
    discountMinor: discount / 1.2,
    vatMinor: (items1200 - discount) / 6,
    totalMinor: items1200 - discount,
    itemsDisplayMinor: items1200,
    discountDisplayMinor: discount,
    coupon: couponCode && answer ? { code: couponCode, category: null, ...answer } : null,
  };
}

function shelf(maxQuantity: number) {
  return product("shelf-pine", "Pine bookshelf", {
    availability: `Only ${maxQuantity} left`,
    maxQuantity,
  });
}

describe("review page", () => {
  it("C-05 every coupon message from the server is shown; an applied coupon shows the discount [F3, D-04]", async () => {
    localStorage.setItem("orders-demo-basket", JSON.stringify({ "shelf-pine": 1 }));
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "GET /api/products": () => jsonResponse(200, { products: [shelf(3)] }),
        "POST /api/quote": (body) => jsonResponse(200, fakeQuote(body)),
      }),
    );
    renderPage(<ReviewPage />);
    await screen.findByLabelText("Coupon code");

    for (const [code, answer] of Object.entries(COUPON_ANSWERS)) {
      fireEvent.change(screen.getByLabelText("Coupon code"), { target: { value: code } });
      const apply = screen.queryByRole("button", { name: "Apply" });
      if (!apply) break; // an applied coupon replaces Apply with Remove
      fireEvent.click(apply);
      expect(await screen.findByText(answer.message)).toBeTruthy();
    }
    expect(screen.getByText("Discount (SAVE10)")).toBeTruthy();
  });

  it("C-05 stock changed while reviewing: the message is shown and the basket shrinks to what is left [N23, D-10 #9]", async () => {
    localStorage.setItem("orders-demo-basket", JSON.stringify({ "shelf-pine": 3 }));
    let left = 3;
    const message =
      "Sorry, only 1 Pine bookshelf are left. We updated your basket. Please check the new total.";
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "GET /api/products": () => jsonResponse(200, { products: [shelf(left)] }),
        "POST /api/quote": (body) => jsonResponse(200, fakeQuote(body)),
        "POST /api/orders": () => {
          left = 1; // another customer bought 2 meanwhile
          return jsonResponse(409, { error: { code: "not_enough_stock", message } });
        },
      }),
    );
    renderPage(<ReviewPage />);
    expect(await screen.findByText(/^3 ×/)).toBeTruthy();
    // Two buttons: the desktop one and the sticky one on mobile. Same handler.
    fireEvent.click((await screen.findAllByRole("button", { name: "Create order" }))[0]!);

    expect(await screen.findByText(message)).toBeTruthy();
    expect(await screen.findByText(/^1 ×/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("orders-demo-basket") ?? "{}")).toEqual({
      "shelf-pine": 1,
    });
  });

  it("C-05 Create order sends ONE order for a double click and empties the basket [N9]", async () => {
    localStorage.setItem("orders-demo-basket", JSON.stringify({ "shelf-pine": 1 }));
    const created = vi.fn(() => jsonResponse(201, { id: "3f1c6a52-1111-4a5b-9c0d-000000000009" }));
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "GET /api/products": () => jsonResponse(200, { products: [shelf(3)] }),
        "POST /api/quote": (body) => jsonResponse(200, fakeQuote(body)),
        "POST /api/orders": created,
      }),
    );
    renderPage(<ReviewPage />);
    const [button] = await screen.findAllByRole("button", { name: "Create order" });
    fireEvent.click(button!);
    fireEvent.click(button!);
    await vi.waitFor(() => expect(localStorage.getItem("orders-demo-basket")).toBe("{}"));
    expect(created).toHaveBeenCalledTimes(1);
  });
});
