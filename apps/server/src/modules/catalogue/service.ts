import { displayPriceMinor } from "@orders/shared";
import type { Config } from "../../config.js";
import type { Db } from "../../db/pool.js";
import { HttpError } from "../../http/errors.js";
import { findCustomerByEmail, listProducts, type CustomerRow, type ProductRow } from "./repo.js";

// D-07 #1: email is trimmed and lower-cased before any lookup.
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function vatRateFor(config: Config, country: string): number {
  const rate = config.VAT_RATES[country];
  if (rate === undefined)
    throw new HttpError(500, "server_error", "Something went wrong on our side. Please try again.");
  return rate;
}

export async function getCustomerOrFail(db: Db, email: string): Promise<CustomerRow> {
  const customer = await findCustomerByEmail(db, normaliseEmail(email));
  if (!customer) {
    throw new HttpError(
      404,
      "customer_not_found",
      "We couldn't find a customer with this email. Check the spelling, or use the email from your account.",
    );
  }
  return customer;
}

export async function startSession(db: Db, config: Config, email: string) {
  const customer = await getCustomerOrFail(db, email);
  // N16: no counters and no coupons list.
  return {
    name: customer.name,
    deliveryCountry: customer.deliveryCountry,
    currency: customer.currency,
    vatRateBp: vatRateFor(config, customer.deliveryCountry),
  };
}

export type AvailabilityLabel =
  "Not available in your currency" | "Sold out" | "Ships later" | `Only ${number} left` | null;

export interface ProductView {
  id: string;
  name: string;
  shortDescription: string;
  category: string | null;
  priceMinor: number | null; // display price incl. VAT, null = cannot be bought in this currency
  currency: string;
  availability: AvailabilityLabel;
  canAdd: boolean;
  maxQuantity: number;
}

const LOW_STOCK_LIMIT = 5;
const MAX_QUANTITY = 99;

export function toProductView(
  product: ProductRow,
  currency: string,
  vatRateBp: number,
): ProductView {
  const unitPrice = currency === "EUR" ? product.eurMinor : product.gbpMinor;
  const base = {
    id: product.id,
    name: product.name,
    shortDescription: product.shortDescription,
    category: product.category,
    currency,
  };
  // F1, D-10: price shown including VAT, backend stores ex-VAT.
  const priceMinor = unitPrice === null ? null : displayPriceMinor(unitPrice, vatRateBp);

  if (priceMinor === null) {
    return {
      ...base,
      priceMinor,
      availability: "Not available in your currency",
      canAdd: false,
      maxQuantity: 0,
    };
  }
  if (product.inStock <= 0) {
    if (product.allowBackorder) {
      return {
        ...base,
        priceMinor,
        availability: "Ships later",
        canAdd: true,
        maxQuantity: MAX_QUANTITY,
      };
    }
    return { ...base, priceMinor, availability: "Sold out", canAdd: false, maxQuantity: 0 };
  }
  if (product.inStock <= LOW_STOCK_LIMIT) {
    // Backorder products can go past the stock, so the limit only applies when they cannot.
    const maxQuantity = product.allowBackorder ? MAX_QUANTITY : product.inStock;
    return {
      ...base,
      priceMinor,
      availability: `Only ${product.inStock} left`,
      canAdd: true,
      maxQuantity,
    };
  }
  return {
    ...base,
    priceMinor,
    availability: null,
    canAdd: true,
    maxQuantity: Math.min(product.inStock, MAX_QUANTITY),
  };
}

export async function getProductsFor(
  db: Db,
  config: Config,
  email: string,
): Promise<ProductView[]> {
  const customer = await getCustomerOrFail(db, email);
  const vatRateBp = vatRateFor(config, customer.deliveryCountry);
  const products = await listProducts(db);
  return products.map((product) => toProductView(product, customer.currency, vatRateBp));
}
