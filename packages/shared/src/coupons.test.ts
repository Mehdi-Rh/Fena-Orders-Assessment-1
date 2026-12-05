import { describe, expect, it } from "vitest";
import { checkCoupon, type CouponRecord } from "./coupons.js";

const base: CouponRecord = {
  code: "SAVE10",
  expired: false,
  discountPercentage: 10,
  category: "furniture",
  heldByOrderId: null,
  usedByOrderId: null,
};

describe("U-05 coupon eligibility [F3, D-04]", () => {
  it("U-05 unknown or not this customer's coupon is refused", () => {
    expect(checkCoupon(null, ["furniture"])).toEqual({
      ok: false,
      reason: "unknown",
      message: "We don't recognise this coupon code.",
    });
  });

  it("U-05 expired coupon is refused", () => {
    const result = checkCoupon({ ...base, expired: true }, ["furniture"]);
    expect(result).toMatchObject({
      ok: false,
      reason: "expired",
      message: "This coupon has expired.",
    });
  });

  it("U-05 coupon held by another open order is refused", () => {
    const result = checkCoupon({ ...base, heldByOrderId: "o1" }, ["furniture"]);
    expect(result).toMatchObject({
      ok: false,
      reason: "held",
      message:
        "This coupon is already used in another open order. Cancel that order to use it here.",
    });
  });

  it("U-05 used coupon is refused", () => {
    const result = checkCoupon({ ...base, usedByOrderId: "o1" }, ["furniture"]);
    expect(result).toMatchObject({
      ok: false,
      reason: "used",
      message: "This coupon has already been used.",
    });
  });

  it("U-05 no matching item is refused", () => {
    const result = checkCoupon(base, ["electronics", null]);
    expect(result).toMatchObject({
      ok: false,
      reason: "no_matching_item",
      message: "This coupon doesn't apply to any item in your basket.",
    });
  });

  it("U-05 category coupon with a matching item is accepted", () => {
    expect(checkCoupon(base, ["electronics", "furniture"])).toEqual({
      ok: true,
      message: "SAVE10 applied: 10% off furniture items.",
    });
  });

  it("U-05 coupon without category applies to any basket", () => {
    const result = checkCoupon({ ...base, category: null }, [null]);
    expect(result).toEqual({ ok: true, message: "SAVE10 applied: 10% off your order." });
  });
});
