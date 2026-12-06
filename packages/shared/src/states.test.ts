import { describe, expect, it } from "vitest";
import { assertMove, canMove, isFinalStatus, type Entity } from "./states.js";

const ALL: Record<Entity, string[]> = {
  order: ["pending", "processing", "paid", "failed", "expired", "cancelled"],
  attempt: ["initiated", "pending", "completed", "failed"],
  refund: ["requested", "processing", "refunded", "failed"],
};

const ALLOWED: Record<Entity, string[]> = {
  order: [
    "pending>processing",
    "pending>expired",
    "pending>cancelled",
    "processing>paid",
    "processing>failed",
    "processing>expired",
    "processing>cancelled",
  ],
  attempt: [
    "initiated>pending",
    "initiated>completed",
    "initiated>failed",
    "pending>completed",
    "pending>failed",
  ],
  refund: ["requested>processing", "processing>refunded", "processing>failed"],
};

describe("U-06 state table [F25, F14]", () => {
  for (const entity of Object.keys(ALL) as Entity[]) {
    it(`U-06 ${entity}: allowed moves pass, every other move is refused`, () => {
      for (const from of ALL[entity]) {
        for (const to of ALL[entity]) {
          const allowed = ALLOWED[entity].includes(`${from}>${to}`);
          expect(canMove(entity, from, to), `${from} -> ${to}`).toBe(allowed);
          if (allowed) expect(() => assertMove(entity, from, to)).not.toThrow();
          else expect(() => assertMove(entity, from, to)).toThrow();
        }
      }
    });
  }

  it("U-06 paid -> pending and refunded -> refunded are refused", () => {
    expect(() => assertMove("order", "paid", "pending")).toThrow();
    expect(() => assertMove("refund", "refunded", "refunded")).toThrow();
  });

  it("U-06 unknown status is refused", () => {
    expect(() => assertMove("order", "nope", "paid")).toThrow();
  });

  it("U-06 final statuses", () => {
    expect(isFinalStatus("order", "paid")).toBe(true);
    expect(isFinalStatus("order", "pending")).toBe(false);
  });
});
