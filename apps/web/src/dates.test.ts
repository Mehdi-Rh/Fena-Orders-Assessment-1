import { describe, expect, it } from "vitest";
import { createdText } from "./dates.ts";

describe("created date text", () => {
  it("U-13 Today with London time, Yesterday, then day + month, from serverNow [T39h]", () => {
    const now = "2026-12-07T15:00:00Z";
    expect(createdText("2026-12-07T14:42:00Z", now)).toBe("Today, 14:42");
    expect(createdText("2026-12-06T23:59:00Z", now)).toBe("Yesterday");
    expect(createdText("2026-12-02T10:00:00Z", now)).toBe("2 Dec");
    expect(createdText("2025-12-02T10:00:00Z", now)).toBe("2 Dec 2025");
    expect(createdText("2026-12-01T10:14:00Z", now, true)).toBe("1 Dec, 10:14");
    expect(createdText("2026-12-06T09:00:00Z", now, true)).toBe("Yesterday, 09:00");
    // Summer: London is UTC+1, so 23:30 UTC on 1 Jul is already 2 Jul in London.
    expect(createdText("2026-07-01T23:30:00Z", "2026-07-02T08:00:00Z")).toBe("Today, 00:30");
  });
});
