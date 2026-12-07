import { describe, expect, it } from "vitest";
import { buildLabel, emailNote, type LabelInput } from "./labels.js";

const base: LabelInput = {
  paymentStatus: "pending",
  attemptStatus: null,
  refundStatus: null,
  refundReason: null,
  refundAmountText: "£10.00",
  timeLeftText: "09:42",
  payBeforeText: "14:52",
  bankSlow: false,
};

describe("U-07 labels [F21, D-10]", () => {
  it("U-07 pending", () => {
    expect(buildLabel(base)).toEqual({
      text: "Awaiting payment",
      colour: "amber",
      message: "09:42 left. Pay before 14:52 to keep your items and coupon.",
      actions: ["pay", "cancel"],
    });
  });

  it("U-07 processing has no actions", () => {
    const l = buildLabel({ ...base, paymentStatus: "processing", attemptStatus: "initiated" });
    expect(l.text).toBe("Payment processing");
    expect(l.colour).toBe("blue");
    expect(l.actions).toEqual([]);
  });

  it("U-07 processing with a slow bank offers cancel [A08]", () => {
    const l = buildLabel({
      ...base,
      paymentStatus: "processing",
      attemptStatus: "pending",
      bankSlow: true,
    });
    expect(l.text).toBe("Payment processing");
    expect(l.actions).toEqual(["cancel"]);
  });

  it("U-07 paid offers refund", () => {
    const l = buildLabel({ ...base, paymentStatus: "paid", attemptStatus: "completed" });
    expect(l.text).toBe("Paid");
    expect(l.colour).toBe("green");
    expect(l.actions).toEqual(["refund"]);
  });

  it("U-07 cancelled, failed, expired", () => {
    expect(buildLabel({ ...base, paymentStatus: "cancelled" })).toMatchObject({
      text: "Cancelled",
      colour: "grey",
      actions: ["new_order"],
    });
    expect(buildLabel({ ...base, paymentStatus: "failed" })).toMatchObject({
      text: "Payment failed",
      colour: "red",
      actions: ["try_again"],
    });
    expect(buildLabel({ ...base, paymentStatus: "expired" })).toMatchObject({
      text: "Expired",
      colour: "grey",
      message: "The 10 minutes to pay ran out. No money was taken.",
      actions: ["new_order"],
    });
  });

  it("U-07 late payment refund", () => {
    const l = buildLabel({
      ...base,
      paymentStatus: "expired",
      attemptStatus: "completed",
      refundStatus: "requested",
      refundReason: "late_payment",
    });
    expect(l.text).toBe("Paid late, refunding");
    expect(l.colour).toBe("blue");
    expect(l.actions).toEqual(["new_order"]);
    expect(l.message).toBe(
      "Your payment arrived after the order expired. We are sending the money back automatically.",
    );
  });

  it("U-07 late payment after the customer cancelled [A08]", () => {
    const l = buildLabel({
      ...base,
      paymentStatus: "cancelled",
      attemptStatus: "completed",
      refundStatus: "requested",
      refundReason: "late_payment",
    });
    expect(l.text).toBe("Paid late, refunding");
    expect(l.message).toBe(
      "Your payment arrived after you cancelled the order. We are sending the money back automatically.",
    );
  });

  it("U-07 refund steps", () => {
    const paid = { ...base, paymentStatus: "paid", refundReason: "customer_request" };
    expect(buildLabel({ ...paid, refundStatus: "requested" }).message).toBe(
      "We have your refund request for £10.00. It goes to Current ····4821.",
    );
    expect(buildLabel({ ...paid, refundStatus: "processing" }).text).toBe("Refund being processed");
    expect(buildLabel({ ...paid, refundStatus: "refunded" })).toMatchObject({
      text: "Refunded",
      colour: "green",
      message: "£10.00 was sent back to your bank account.",
      actions: [],
    });
    expect(buildLabel({ ...paid, refundStatus: "failed" })).toMatchObject({
      text: "Refund failed",
      colour: "red",
    });
  });

  it("U-07 email failed note", () => {
    expect(emailNote("failed")).toContain("could not send the confirmation email");
    expect(emailNote("sent")).toBeNull();
    expect(emailNote(null)).toBeNull();
  });
});
