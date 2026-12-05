import {
  checkCoupon,
  priceOrder,
  type BasketItem,
  type CouponCheck,
  type PricedOrder,
} from "@orders/shared";
import type { Config } from "../../config.js";
import type { Db } from "../../db/pool.js";
import { HttpError } from "../../http/errors.js";
import { getCustomerOrFail, vatRateFor } from "../catalogue/service.js";
import { findCoupon, findProductsForCurrency, type CouponRow } from "./repo.js";

export interface QuoteLine {
  productId: string;
  productName: string;
  category: string | null;
  unitPriceMinor: number;
  quantity: number;
  discountMinor: number;
  netMinor: number;
  vatMinor: number;
  lineTotalMinor: number;
}

export interface Quote {
  currency: string;
  deliveryCountry: string;
  vatRateBp: number;
  lines: QuoteLine[];
  subtotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
  coupon: { code: string; applied: boolean; message: string } | null;
}

function notAvailable(): HttpError {
  return new HttpError(
    400,
    "product_not_available",
    "One of the items is not available. Please update your basket.",
  );
}

// F2, N8: prices always come from the DB, never from the client.
export async function buildQuote(
  db: Db,
  config: Config,
  input: { email: string; items: BasketItem[]; couponCode?: string | undefined },
): Promise<{ quote: Quote; couponRow: CouponRow | null }> {
  const customer = await getCustomerOrFail(db, input.email);
  const vatRateBp = vatRateFor(config, customer.deliveryCountry);

  const products = await findProductsForCurrency(
    db,
    input.items.map((item) => item.productId),
    customer.currency,
  );
  const byId = new Map(products.map((p) => [p.id, p]));

  const pricingLines = input.items.map((item) => {
    const product = byId.get(item.productId);
    if (!product || product.unitPriceMinor === null) throw notAvailable();
    return {
      productId: product.id,
      category: product.category,
      unitPriceMinor: product.unitPriceMinor,
      quantity: item.quantity,
    };
  });

  const couponCode = input.couponCode?.trim();
  let couponRow: CouponRow | null = null;
  let check: CouponCheck | null = null;
  if (couponCode) {
    couponRow = await findCoupon(db, customer.id, couponCode);
    check = checkCoupon(
      couponRow,
      pricingLines.map((l) => l.category),
    );
  }
  const usableCoupon = check?.ok && couponRow ? couponRow : null;

  const priced: PricedOrder = priceOrder(pricingLines, usableCoupon, vatRateBp);
  const lines = priced.lines.map((line, index) => ({
    ...line,
    productName: byId.get(line.productId)!.name,
    category: pricingLines[index]!.category,
  }));

  const quote: Quote = {
    currency: customer.currency,
    deliveryCountry: customer.deliveryCountry,
    vatRateBp,
    lines,
    subtotalMinor: priced.subtotalMinor,
    discountMinor: priced.discountMinor,
    vatMinor: priced.vatMinor,
    totalMinor: priced.totalMinor,
    coupon:
      check && couponCode ? { code: couponCode, applied: check.ok, message: check.message } : null,
  };
  // T09 holds couponRow when it creates the order.
  return { quote, couponRow: usableCoupon };
}

export async function getQuote(
  db: Db,
  config: Config,
  input: { email: string; items: BasketItem[]; couponCode?: string | undefined },
): Promise<Quote> {
  return (await buildQuote(db, config, input)).quote;
}
