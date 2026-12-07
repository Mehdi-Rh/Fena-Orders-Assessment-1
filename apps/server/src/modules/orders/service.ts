import {
  displayDiscountMinor,
  displayPriceMinor,
  assertMove,
  buildLabel,
  checkCoupon,
  emailNote,
  formatMoney,
  priceOrder,
  summariseItems,
  type BasketItem,
  type CouponCheck,
  type PricedOrder,
} from "@orders/shared";
import { logStatusChange } from "../../logger.js";
import type { Config } from "../../config.js";
import { randomInt } from "node:crypto";
import type { Clock } from "../../clock.js";
import { withTransaction, type Db, type Tx } from "../../db/pool.js";
import { HttpError } from "../../http/errors.js";
import { getCustomerOrFail, vatRateFor } from "../catalogue/service.js";
import {
  addAbandoned,
  findCoupon,
  freeCoupon,
  lockOrderStatus,
  restoreStock,
  setOrderClosed,
  findOrderById,
  findOrderForRetry,
  findOrderEvents,
  findOrderIdByKey,
  findOrderLines,
  findLinesForOrders,
  findOrdersByCustomer,
  findProductsForCurrency,
  getStock,
  holdCoupon,
  insertOrder,
  insertOrderEvent,
  insertOrderLine,
  takeStock,
  type CouponRow,
  type OrderRow,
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
  // Display only, incl. VAT (design 03, T39d): unit price as on the shop, discount as shown.
  unitDisplayMinor: number;
  discountDisplayMinor: number;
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
  // Display only, incl. VAT: itemsDisplayMinor - discountDisplayMinor = totalMinor.
  itemsDisplayMinor: number;
  discountDisplayMinor: number;
  coupon: { code: string; applied: boolean; message: string; category: string | null } | null;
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
    unitDisplayMinor: displayPriceMinor(line.unitPriceMinor, vatRateBp),
    discountDisplayMinor: displayDiscountMinor(line, vatRateBp),
  }));
  const discountDisplayMinor = lines.reduce((sum, line) => sum + line.discountDisplayMinor, 0);

  const quote: Quote = {
    currency: customer.currency,
    deliveryCountry: customer.deliveryCountry,
    vatRateBp,
    lines,
    subtotalMinor: priced.subtotalMinor,
    discountMinor: priced.discountMinor,
    vatMinor: priced.vatMinor,
    totalMinor: priced.totalMinor,
    itemsDisplayMinor: priced.totalMinor + discountDisplayMinor,
    discountDisplayMinor,
    coupon:
      check && couponCode
        ? {
            code: couponCode,
            applied: check.ok,
            message: check.message,
            category: couponRow?.category ?? null,
          }
        : null,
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
  retryOfOrderId: string | null = null,
  idempotencyKey: string | null = null,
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
      retryOfOrderId,
      idempotencyKey,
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

// N9: same customer + same Idempotency-Key = same order (double click, network retry).
// A replay returns the stored order (no new stock, coupon or event).
export async function createOrderWithKey(
  db: Db,
  config: Config,
  clock: Clock,
  input: { email: string; items: BasketItem[]; couponCode?: string | undefined },
  key: string | null,
): Promise<{ order: object; replayed: boolean }> {
  if (key === null) {
    return { order: await createOrder(db, config, clock, input), replayed: false };
  }
  const customer = await getCustomerOrFail(db, input.email);
  const existingId = await findOrderIdByKey(db, customer.id, key);
  if (existingId) {
    return { order: await getOrderDetail(db, config, clock, existingId), replayed: true };
  }
  try {
    return { order: await createOrder(db, config, clock, input, null, key), replayed: false };
  } catch (error) {
    // Two requests with the same key at the same time: the unique index lets only one win.
    // The loser's transaction is rolled back, so it only has to return the winner's order.
    if ((error as { code?: string }).code !== "23505") throw error;
    const winnerId = await findOrderIdByKey(db, customer.id, key);
    if (!winnerId) throw error;
    return { order: await getOrderDetail(db, config, clock, winnerId), replayed: true };
  }
}

// Label text needs "09:42 left" and "pay before 14:52".
// A06: clock times use London time. GB and IE always share the same clock (GMT in winter,
// summer time in summer), so this is right for every customer; plain UTC is 1 hour off in summer.
function timeLeftText(deadline: Date, now: Date): string {
  const seconds = Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / 1000));
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

const LONDON_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function payBeforeText(deadline: Date): string {
  return LONDON_TIME.format(deadline);
}

// A08: the bank has been silent longer than the "taking longer" notice. Same rule decides the
// Cancel button (label actions) and whether cancelOrder accepts a processing order.
function isBankSlow(order: OrderRow, config: Config, now: Date): boolean {
  if (order.paymentStatus !== "processing" || !order.attemptCreatedAt) return false;
  const slowAt = order.attemptCreatedAt.getTime() + config.BANK_SLOW_NOTICE_SECONDS * 1000;
  return now.getTime() >= slowAt;
}

function labelFor(order: OrderRow, config: Config, now: Date) {
  return buildLabel({
    paymentStatus: order.paymentStatus,
    attemptStatus: order.attemptStatus,
    refundStatus: order.refundStatus,
    refundReason: order.refundReason,
    refundAmountText: formatMoney(order.refundAmountMinor ?? order.totalMinor, order.currency),
    timeLeftText: timeLeftText(order.paymentDeadlineAt, now),
    payBeforeText: payBeforeText(order.paymentDeadlineAt),
    bankSlow: isBankSlow(order, config, now),
  });
}

function summary(order: OrderRow, config: Config, now: Date) {
  const { text, colour, message, actions } = labelFor(order, config, now);
  return {
    id: order.id,
    reference: order.reference,
    currency: order.currency,
    totalMinor: order.totalMinor,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt.toISOString(),
    label: { text, colour, message },
    actions,
  };
}

// F20: only this customer's orders, newest first.
export async function listOrders(db: Db, config: Config, clock: Clock, email: string) {
  const customer = await getCustomerOrFail(db, email);
  const now = clock.now();
  const orders = await findOrdersByCustomer(db, customer.id);
  const lines = await findLinesForOrders(
    db,
    orders.map((order) => order.id),
  );
  return {
    serverNow: now.toISOString(),
    orders: orders.map((order) => ({
      ...summary(order, config, now),
      // T39h, design 06: "Oak desk ×2, +2 more" and "4 items".
      ...summariseItems(lines.filter((line) => line.orderId === order.id)),
    })),
  };
}

// F20, F21: full detail. serverNow lets the browser show a countdown without trusting its own clock.
export async function getOrderDetail(db: Db, config: Config, clock: Clock, orderId: string) {
  const order = await findOrderById(db, orderId);
  if (!order) {
    throw new HttpError(404, "order_not_found", "We couldn't find that order.");
  }
  const now = clock.now();
  const [lines, events] = await Promise.all([
    findOrderLines(db, orderId),
    findOrderEvents(db, orderId),
  ]);
  return {
    ...summary(order, config, now),
    deliveryCountry: order.deliveryCountry,
    vatRateBp: order.vatRateBp,
    couponCode: order.couponCode,
    subtotalMinor: order.subtotalMinor,
    discountMinor: order.discountMinor,
    // Display only, incl. VAT (A15): "FURN20 saved you £60.00" on the order page.
    discountDisplayMinor: lines.reduce(
      (sum, line) => sum + displayDiscountMinor(line, order.vatRateBp),
      0,
    ),
    vatMinor: order.vatMinor,
    lines,
    attemptStatus: order.attemptStatus,
    refundStatus: order.refundStatus,
    emailStatus: order.emailStatus,
    emailNote: emailNote(order.emailStatus),
    paymentDeadlineAt: order.paymentDeadlineAt.toISOString(),
    bankDeadlineAt: order.bankDeadlineAt?.toISOString() ?? null,
    events: events.map((e) => ({
      type: e.type,
      data: e.data,
      createdAt: e.createdAt.toISOString(),
    })),
    serverNow: now.toISOString(),
  };
}

export type CloseStatus = "cancelled" | "expired" | "failed";

// D-09, spec 6: the ONE place that closes an unpaid order (cancel now, expiry and failed later).
// Must run inside a transaction. Locks the order, checks the move, then releases stock and coupon.
export async function closeOrder(
  tx: Tx,
  orderId: string,
  to: CloseStatus,
  reason: string,
  now: Date,
): Promise<void> {
  const order = await lockOrderStatus(tx, orderId);
  if (!order) throw new HttpError(404, "order_not_found", "We couldn't find that order.");
  assertMove("order", order.paymentStatus, to);
  logStatusChange("order", orderId, order.paymentStatus, to);
  await setOrderClosed(tx, orderId, to, now);
  await restoreStock(tx, orderId);
  await freeCoupon(tx, orderId);
  await addAbandoned(tx, order.customerId);
  await insertOrderEvent(tx, orderId, to, { reason }, now);
}

// F9b, D-09: an order awaiting payment can be cancelled.
// A08: so can a processing order once the bank is slow; if the bank pays later, the webhook
// refunds it automatically (late payment).
export async function cancelOrder(db: Db, config: Config, clock: Clock, orderId: string) {
  await withTransaction(db, async (tx) => {
    const locked = await lockOrderStatus(tx, orderId);
    if (!locked) throw new HttpError(404, "order_not_found", "We couldn't find that order.");
    // Re-read after the lock, so the slow-bank check uses the current status.
    const order = await findOrderById(tx, orderId);
    const allowed =
      order?.paymentStatus === "pending" ||
      (order !== null && isBankSlow(order, config, clock.now()));
    if (!allowed) {
      throw new HttpError(
        409,
        "cannot_cancel",
        "This order can no longer be cancelled. Open it to see what you can do next.",
      );
    }
    await closeOrder(tx, orderId, "cancelled", "customer_cancelled", clock.now());
  });
  return getOrderDetail(db, config, clock, orderId);
}

const RETRY_FROM = ["failed", "expired", "cancelled"];

// D-02: a failed/expired/cancelled order is never reopened. Try again makes a NEW order from the
// old lines and coupon, using the normal create rules (current price, stock and coupon check).
export async function tryAgain(db: Db, config: Config, clock: Clock, orderId: string) {
  const old = await findOrderForRetry(db, orderId);
  if (!old) throw new HttpError(404, "order_not_found", "We couldn't find that order.");
  if (!RETRY_FROM.includes(old.paymentStatus)) {
    throw new HttpError(
      409,
      "cannot_try_again",
      "This order can't be tried again. Open it to see what you can do next.",
    );
  }
  const oldLines = await findOrderLines(db, orderId);
  const items = oldLines.map((l) => ({ productId: l.productId, quantity: l.quantity }));
  const created = await createOrder(
    db,
    config,
    clock,
    { email: old.email, items, couponCode: old.couponCode ?? undefined },
    orderId,
  );

  // Tell the customer about price changes (stock problems already stop create with a 409).
  const changes = [];
  for (const line of created.lines) {
    const before = oldLines.find((l) => l.productId === line.productId);
    if (before && before.unitPriceMinor !== line.unitPriceMinor) {
      const now = formatMoney(line.unitPriceMinor, created.currency);
      const was = formatMoney(before.unitPriceMinor, created.currency);
      changes.push({
        type: "price_changed" as const,
        productId: line.productId,
        oldUnitPriceMinor: before.unitPriceMinor,
        newUnitPriceMinor: line.unitPriceMinor,
        message: `The ${line.productName} is now ${now} (was ${was}). Please check the new total before you pay.`,
      });
    }
  }
  return { ...created, retryOfOrderId: orderId, changes };
}
