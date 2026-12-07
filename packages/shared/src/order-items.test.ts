import { describe, expect, it } from "vitest";
import { summariseItems } from "./order-items.js";

describe("order items summary", () => {
  it("U-12 first line with quantity, then +n more; count = sum of quantities [T39h]", () => {
    expect(
      summariseItems([
        { productName: "Oak desk", quantity: 2 },
        { productName: "LED desk lamp", quantity: 1 },
        { productName: "A5 notebook", quantity: 3 },
      ]),
    ).toEqual({ itemCount: 6, itemsSummary: "Oak desk ×2, +2 more" });
    expect(summariseItems([{ productName: "Ceramic mug", quantity: 1 }])).toEqual({
      itemCount: 1,
      itemsSummary: "Ceramic mug ×1",
    });
    expect(summariseItems([])).toEqual({ itemCount: 0, itemsSummary: "" });
  });
});
