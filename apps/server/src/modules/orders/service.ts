import {
  checkCoupon,
  priceOrder,
  type BasketItem,
  type CouponCheck,
  type PricedOrder,
} from "@orders/shared";
import type { Config } from "../../config.js";
import { randomInt } from "node:crypto";
import type { Clock } from "../../clock.js";
import { withTransaction, type Db } from "../../db/pool.js";
import { HttpError } from "../../http/errors.js";
import { getCustomerOrFail, vatRateFor } from "../catalogue/service.js";
import {
  findCoupon,
  findProductsForCurrency,
  getStock,
  holdCoupon,
  insertOrder,
  insertOrderEvent,
  insertOrderLine,
  takeStock,
  type CouponRow,
} from "./repo.js";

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

// Reference like K7Q2-9XFD. No 0/O/1/I/L so it is easy to read out loud.
const REFERENCE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function randomReference(): string {
  let text = "";
  for (let i = 0; i < 8; i++) text += REFERENCE_CHARS[randomInt(REFERENCE_CHARS.length)];
  return `${text.slice(0, 4)}-${text.slice(4)}`;
}

export interface CreatedOrder extends Quote {
  id: string;
  reference: string;
  paymentStatus: "pending";
  createdAt: string;
  paymentDeadlineAt: string;
  serverNow: string;
}

// F6, F8, N3, N10: everything is computed here from DB data; the client only sends what it wants.
export async function createOrder(
  db: Db,
  config: Config,
  clock: Clock,
  input: { email: string; items: BasketItem[]; couponCode?: string | undefined },
): Promise<CreatedOrder> {
  const { quote, couponRow } = await buildQuote(db, config, input);
  const customer = await getCustomerOrFail(db, input.email);
  const couponCode = input.couponCode?.trim() ?? "";

  // A coupon the customer typed but cannot use: refuse, so they never pay a price they did not see.
  if (quote.coupon && !quote.coupon.applied) {
    throw new HttpError(409, "coupon_not_usable", quote.coupon.message);
  }

  const now = clock.now();
  const deadline = new Date(now.getTime() + config.PAYMENT_WINDOW_SECONDS * 1000);

  return withTransaction(db, async (tx) => {
    const newOrder = {
      customerId: customer.id,
      currency: quote.currency,
      deliveryCountry: quote.deliveryCountry,
      vatRateBp: quote.vatRateBp,
      couponCode: couponRow ? couponCode : null,
      couponId: couponRow?.id ?? null,
      subtotalMinor: quote.subtotalMinor,
      discountMinor: quote.discountMinor,
      vatMinor: quote.vatMinor,
      totalMinor: quote.totalMinor,
      createdAt: now,
      paymentDeadlineAt: deadline,
    };
    let orderId: string | null = null;
    let reference = "";
    while (orderId === null) {
      reference = randomReference();
      orderId = await insertOrder(tx, { ...newOrder, reference });
    }

    if (couponRow && !(await holdCoupon(tx, couponRow.id, orderId))) {
      throw new HttpError(
        409,
        "coupon_not_usable",
        "This coupon is already used in another open order. Cancel that order to use it here.",
      );
    }

    // Sorted by product id so two orders never wait for each other's rows in a different order.
    const sorted = [...quote.lines].sort((a, b) => a.productId.localeCompare(b.productId));
    for (const line of sorted) {
      if (!(await takeStock(tx, line.productId, line.quantity))) {
        const left = Math.max(0, await getStock(tx, line.productId));
        throw new HttpError(
          409,
          "not_enough_stock",
          `Sorry, only ${left} ${line.productName} are left. We updated your basket. Please check the new total.`,
        );
      }
      await insertOrderLine(tx, orderId, line);
    }

    await insertOrderEvent(tx, orderId, "created", { reference }, now);

    return {
      ...quote,
      id: orderId,
      reference,
      paymentStatus: "pending" as const,
      createdAt: now.toISOString(),
      paymentDeadlineAt: deadline.toISOString(),
      serverNow: now.toISOString(),
    };
  });
}
