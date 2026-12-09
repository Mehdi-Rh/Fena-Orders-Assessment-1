import { roundHalfUp } from "./money.js";

export interface PricingLineInput {
  productId: string;
  category: string | null;
  unitPriceMinor: number;
  quantity: number;
}

// percentage is a whole number, e.g. 10 = 10% off. category null = all lines.
export interface PricingCoupon {
  discountPercentage: number;
  category: string | null;
}

export interface PricedLine {
  productId: string;
  unitPriceMinor: number;
  quantity: number;
  discountMinor: number;
  netMinor: number;
  vatMinor: number;
  lineTotalMinor: number;
}

export interface PricedOrder {
  lines: PricedLine[];
  subtotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
}

// D-04: a coupon with a category only discounts lines of that category.
export function couponAppliesToLine(
  coupon: PricingCoupon | null,
  category: string | null,
): boolean {
  if (coupon === null) return false;
  return coupon.category === null || coupon.category === category;
}

// D-07 #3, #4: per line, discount first, then VAT on the discounted price,
// each rounded half-up. Order totals are the sum of the lines.
export function priceLine(
  line: PricingLineInput,
  coupon: PricingCoupon | null,
  vatRateBp: number,
): PricedLine {
  const gross = line.unitPriceMinor * line.quantity;
  const discountMinor = couponAppliesToLine(coupon, line.category)
    ? roundHalfUp(gross, coupon!.discountPercentage, 100)
    : 0;
  const netMinor = gross - discountMinor;
  const vatMinor = roundHalfUp(netMinor, vatRateBp, 10000);
  return {
    productId: line.productId,
    unitPriceMinor: line.unitPriceMinor,
    quantity: line.quantity,
    discountMinor,
    netMinor,
    vatMinor,
    lineTotalMinor: netMinor + vatMinor,
  };
}

export function priceOrder(
  lines: PricingLineInput[],
  coupon: PricingCoupon | null,
  vatRateBp: number,
): PricedOrder {
  const priced = lines.map((line) => priceLine(line, coupon, vatRateBp));
  const sum = (pick: (l: PricedLine) => number) => priced.reduce((total, l) => total + pick(l), 0);
  return {
    lines: priced,
    subtotalMinor: sum((l) => l.unitPriceMinor * l.quantity),
    discountMinor: sum((l) => l.discountMinor),
    vatMinor: sum((l) => l.vatMinor),
    totalMinor: sum((l) => l.lineTotalMinor),
  };
}

// F1: price shown to the customer includes VAT (display only, not stored).
export function displayPriceMinor(unitPriceMinor: number, vatRateBp: number): number {
  return unitPriceMinor + roundHalfUp(unitPriceMinor, vatRateBp, 10000);
}

// Design 03/04 (docs/for-ai/ui-spec.md rule 2c): every price on screen includes VAT, so the discount the
// customer sees is "price incl. VAT x quantity" minus what they pay for the line. This keeps
// "Items - Discount = Total" true on screen. Display only: nothing here is stored or charged.
// Lines without a discount show 0 (per-unit rounding can make q x unit differ by 1p from the line).
export function displayDiscountMinor(line: PricedLine, vatRateBp: number): number {
  if (line.discountMinor === 0) return 0;
  return displayPriceMinor(line.unitPriceMinor, vatRateBp) * line.quantity - line.lineTotalMinor;
}
