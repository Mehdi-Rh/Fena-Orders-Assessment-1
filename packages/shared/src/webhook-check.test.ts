import { describe, expect, it } from "vitest";
import { checkWebhookMatch } from "./webhook-check.js";

const expected = { orderId: "o1", amountMinor: 1200, currency: "GBP", bankPaymentId: "bp1" };
const message = { orderId: "o1", amountMinor: 1200, currency: "GBP", bankPaymentId: "bp1" };

describe("webhook match", () => {
  it("U-09 matching message is accepted [N14, D-06]", () => {
    expect(checkWebhookMatch(expected, message)).toEqual({ ok: true });
  });
  it("U-09 wrong order is refused [N14]", () => {
    expect(checkWebhookMatch(expected, { ...message, orderId: "o2" })).toEqual({
      ok: false,
      reason: "order",
    });
  });
  it("U-09 wrong amount is refused [N14]", () => {
    expect(checkWebhookMatch(expected, { ...message, amountMinor: 1 })).toEqual({
      ok: false,
      reason: "amount",
    });
  });
  it("U-09 wrong currency is refused [N14]", () => {
    expect(checkWebhookMatch(expected, { ...message, currency: "EUR" })).toEqual({
      ok: false,
      reason: "currency",
    });
  });
  it("U-09 other bank payment id is refused [N14]", () => {
    expect(checkWebhookMatch(expected, { ...message, bankPaymentId: "x" })).toEqual({
      ok: false,
      reason: "payment",
    });
  });
  it("U-09 bank id not saved yet is accepted [N14]", () => {
    expect(checkWebhookMatch({ ...expected, bankPaymentId: null }, message)).toEqual({ ok: true });
  });
});
