import { describe, expect, it } from "vitest";
import { basketCount, headerFor } from "./header.ts";

describe("header", () => {
  it("U-10 basket count is the sum of quantities", () => {
    expect(basketCount({})).toBe(0);
    expect(basketCount({ desk: 2, lamp: 1, mug: 1 })).toBe(4);
  });

  it("U-10 header follows the page: title, back link, nav", () => {
    expect(headerFor("/")).toEqual({ title: "Orders demo", backTo: null, showNav: false });
    expect(headerFor("/shop")).toEqual({ title: "Products", backTo: null, showNav: true });
    expect(headerFor("/review").backTo).toBe("/shop");
    expect(headerFor("/orders").title).toBe("My orders");
    expect(headerFor("/orders/abc")).toEqual({
      title: "Your order",
      backTo: "/orders",
      showNav: true,
    });
    expect(headerFor("/orders/abc/bank")).toEqual({
      title: "Choose your bank",
      backTo: "/orders/abc",
      showNav: false,
    });
    expect(headerFor("/orders/abc/return").backTo).toBeNull();
    expect(headerFor("/unknown").showNav).toBe(true);
  });
});
