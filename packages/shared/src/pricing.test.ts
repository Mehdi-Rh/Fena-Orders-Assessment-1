import { describe, expect, it } from "vitest";
import { displayDiscountMinor, displayPriceMinor, priceOrder } from "./pricing.js";

const desk = { productId: "desk", category: "furniture", unitPriceMinor: 10000, quantity: 2 };
const cable = { productId: "cable", category: "electronics", unitPriceMinor: 999, quantity: 1 };

describe("pricing", () => {
  it("U-01 two lines in GB: discount, then 20% VAT, total = sum of lines [F4, N8]", () => {
    const coupon = { discountPercentage: 10, category: null };
    const result = priceOrder([desk, cable], coupon, 2000);
    // desk: gross 20000, discount 2000, net 18000, vat 3600, total 21600
    expect(result.lines[0]).toMatchObject({
      discountMinor: 2000,
      netMinor: 18000,
      vatMinor: 3600,
      lineTotalMinor: 21600,
    });
    // cable: gross 999, discount 100 (99.9), net 899, vat 180 (179.8), total 1079
    expect(result.lines[1]).toMatchObject({
      discountMinor: 100,
      netMinor: 899,
      vatMinor: 180,
      lineTotalMinor: 1079,
    });
    expect(result).toMatchObject({
      subtotalMinor: 20999,
      discountMinor: 2100,
      vatMinor: 3780,
      totalMinor: 22679,
    });
  });

  it("U-02 half a penny rounds up per line [D-07 #4]", () => {
    // net 25 * 20% = 5.0 ; net 5 * 10% = 0.5 -> 1 ; net 15 * 10% = 1.5 -> 2
    const line = (unitPriceMinor: number) => ({
      productId: "p",
      category: null,
      unitPriceMinor,
      quantity: 1,
    });
    expect(priceOrder([line(5)], null, 1000).vatMinor).toBe(1);
    expect(priceOrder([line(15)], null, 1000).vatMinor).toBe(2);
    expect(priceOrder([line(4)], null, 1000).vatMinor).toBe(0);
    // rounding is per line, not on the total: 2 x 0.5 -> 2, not 1
    expect(priceOrder([line(5), line(5)], null, 1000).vatMinor).toBe(2);
  });

  it("U-03 IE 23% and GB 20% on the same EUR prices [F4, D-07 #5]", () => {
    const lines = [{ productId: "p", category: null, unitPriceMinor: 10000, quantity: 1 }];
    expect(priceOrder(lines, null, 2300).totalMinor).toBe(12300);
    expect(priceOrder(lines, null, 2000).totalMinor).toBe(12000);
  });

  it("U-04 category coupon only discounts that category; null = all [D-04]", () => {
    const furniture = { discountPercentage: 10, category: "furniture" };
    const result = priceOrder([desk, cable], furniture, 2000);
    expect(result.lines[0]?.discountMinor).toBe(2000);
    expect(result.lines[1]?.discountMinor).toBe(0);
    const all = priceOrder([desk, cable], { discountPercentage: 10, category: null }, 2000);
    expect(all.lines[1]?.discountMinor).toBe(100);
  });

  it("shows display price including VAT [F1]", () => {
    expect(displayPriceMinor(1000, 2000)).toBe(1200);
    expect(displayPriceMinor(999, 2300)).toBe(1229); // 229.77 -> 230
  });

  it("U-11 shown discount incl. VAT makes items - discount = total; no coupon = 0 [T39d]", () => {
    const table = { productId: "t", category: "furniture", unitPriceMinor: 8900, quantity: 2 };
    const speaker = { productId: "s", category: "electronics", unitPriceMinor: 5900, quantity: 1 };
    const order = priceOrder(
      [table, speaker],
      { discountPercentage: 10, category: "furniture" },
      2000,
    );
    const [tableLine, speakerLine] = order.lines;
    // 2 x £106.80 = £213.60 shown; pays £192.24 -> discount shown £21.36 (design 03)
    expect(displayDiscountMinor(tableLine!, 2000)).toBe(2136);
    expect(displayDiscountMinor(speakerLine!, 2000)).toBe(0);
    const mug = priceOrder(
      [{ productId: "m", category: null, unitPriceMinor: 899, quantity: 3 }],
      null,
      2000,
    );
    expect(displayDiscountMinor(mug.lines[0]!, 2000)).toBe(0); // 1p rounding gap is not a discount
  });
});
