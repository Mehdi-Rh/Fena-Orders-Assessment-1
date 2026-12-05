import { describe, expect, it } from "vitest";
import { itemsSchema, quantitySchema } from "./schemas.js";

describe("U-08 quantity and items rules [N11, D-07 #9]", () => {
  it.each([1, 50, 99])("U-08 quantity %s is accepted", (q) => {
    expect(quantitySchema.safeParse(q).success).toBe(true);
  });

  it.each([0, 100, -1, 1.5, "3", null, NaN])("U-08 quantity %s is refused", (q) => {
    expect(quantitySchema.safeParse(q).success).toBe(false);
  });

  it("U-08 empty items list is refused", () => {
    expect(itemsSchema.safeParse([]).success).toBe(false);
  });

  it("U-08 duplicate productId is refused", () => {
    const items = [
      { productId: "a", quantity: 1 },
      { productId: "a", quantity: 2 },
    ];
    expect(itemsSchema.safeParse(items).success).toBe(false);
  });

  it("U-08 valid items are accepted", () => {
    const items = [
      { productId: "a", quantity: 1 },
      { productId: "b", quantity: 2 },
    ];
    expect(itemsSchema.safeParse(items).success).toBe(true);
  });
});
