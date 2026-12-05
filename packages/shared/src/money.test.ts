import { describe, expect, it } from "vitest";
import { formatMoney, roundHalfUp } from "./money.js";

describe("money", () => {
  it("U-02 half a penny rounds up [D-07 #4]", () => {
    expect(roundHalfUp(1, 1, 2)).toBe(1); // 0.5 -> 1
    expect(roundHalfUp(5, 1, 10)).toBe(1); // 0.5 -> 1
    expect(roundHalfUp(4, 1, 10)).toBe(0); // 0.4 -> 0
    expect(roundHalfUp(15, 1, 10)).toBe(2); // 1.5 -> 2
    expect(roundHalfUp(0, 20, 100)).toBe(0);
  });

  it("formats minor units", () => {
    expect(formatMoney(1999, "GBP")).toBe("£19.99");
    expect(formatMoney(5, "EUR")).toBe("€0.05");
    expect(formatMoney(-250, "GBP")).toBe("-£2.50");
  });
});
