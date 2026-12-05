import { describe, expect, it } from "vitest";
import { add } from "./sample.js";

describe("sample", () => {
  it("adds two integers", () => {
    expect(add(2, 3)).toBe(5);
  });
});
