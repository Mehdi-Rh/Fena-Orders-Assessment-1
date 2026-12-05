import { describe, expect, it } from "vitest";
import { signWebhook, verifyWebhook } from "./webhook-signature.js";

const body = '{"eventId":"e1"}';

describe("webhook signature", () => {
  it("U-09 good signature is accepted [N14]", () => {
    const header = signWebhook("secret", body, 1000);
    expect(verifyWebhook("secret", body, header, 1010)).toEqual({ ok: true });
  });

  it("U-09 wrong secret is refused [N14]", () => {
    const header = signWebhook("other", body, 1000);
    expect(verifyWebhook("secret", body, header, 1000)).toEqual({
      ok: false,
      reason: "bad_signature",
    });
  });

  it("U-09 changed body is refused [N14]", () => {
    const header = signWebhook("secret", body, 1000);
    expect(verifyWebhook("secret", body + " ", header, 1000).ok).toBe(false);
  });

  it("U-09 older than 5 minutes is refused [N14]", () => {
    const header = signWebhook("secret", body, 1000);
    expect(verifyWebhook("secret", body, header, 1000 + 301)).toEqual({
      ok: false,
      reason: "too_old",
    });
  });

  it("U-09 missing or broken header is refused [N14]", () => {
    expect(verifyWebhook("secret", body, undefined, 1000)).toEqual({
      ok: false,
      reason: "malformed",
    });
    expect(verifyWebhook("secret", body, "t=abc,v1=zz", 1000)).toEqual({
      ok: false,
      reason: "malformed",
    });
    expect(verifyWebhook("secret", body, "t=1000,v1=short", 1000).ok).toBe(false);
  });
});
