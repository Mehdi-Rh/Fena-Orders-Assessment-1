import { couponAppliesToLine } from "./pricing.js";

// The coupon row as the server loads it for ONE customer and ONE code.
// Pass null when no such coupon exists for this customer (unknown or not theirs).
export interface CouponRecord {
  code: string;
  expired: boolean;
  discountPercentage: number;
  category: string | null;
  heldByOrderId: string | null;
  usedByOrderId: string | null;
}

export type CouponRejectReason = "unknown" | "expired" | "held" | "used" | "no_matching_item";

export type CouponCheck =
  { ok: true; message: string } | { ok: false; reason: CouponRejectReason; message: string };

// F3, D-04: texts are word for word from spec section 7.
const REJECT_MESSAGES: Record<CouponRejectReason, string> = {
  unknown: "We don't recognise this coupon code.",
  expired: "This coupon has expired.",
  held: "This coupon is already used in another open order. Cancel that order to use it here.",
  used: "This coupon has already been used.",
  no_matching_item: "This coupon doesn't apply to any item in your basket.",
};

function reject(reason: CouponRejectReason): CouponCheck {
  return { ok: false, reason, message: REJECT_MESSAGES[reason] };
}

// basketCategories = the category of each basket line (null = no category).
export function checkCoupon(
  coupon: CouponRecord | null,
  basketCategories: (string | null)[],
): CouponCheck {
  if (coupon === null) return reject("unknown");
  if (coupon.expired) return reject("expired");
  if (coupon.usedByOrderId !== null) return reject("used");
  if (coupon.heldByOrderId !== null) return reject("held");
  if (!basketCategories.some((category) => couponAppliesToLine(coupon, category))) {
    return reject("no_matching_item");
  }
  const target = coupon.category === null ? "your order" : `${coupon.category} items`;
  return {
    ok: true,
    message: `${coupon.code} applied: ${coupon.discountPercentage}% off ${target}.`,
  };
}
