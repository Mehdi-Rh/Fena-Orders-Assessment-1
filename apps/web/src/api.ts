import { getSavedEmail } from "./session.ts";

// Small API client. Every error from the server is {error:{code,message}}; we throw it as ApiError.
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    // Review item 4: demo identity (no login). The server checks every order belongs to this
    // email. It goes in a header, never in the URL, so it does not end up in logs.
    const headers: Record<string, string> = {};
    if (options.body) headers["Content-Type"] = "application/json";
    const email = getSavedEmail();
    if (email) headers["X-Customer-Email"] = email;
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      "network",
      "We couldn't reach the server. Check your connection and try again.",
      0,
    );
  }
  const data = (await response.json().catch(() => null)) as T & {
    error?: { code: string; message: string };
  };
  if (!response.ok) {
    const error = data?.error;
    throw new ApiError(
      error?.code ?? "unknown",
      error?.message ?? "Something went wrong. Please try again.",
      response.status,
    );
  }
  return data;
}

export type Customer = {
  name: string;
  deliveryCountry: string;
  currency: string;
  vatRateBp: number;
};

export const startSession = (email: string) =>
  api<Customer>("/api/session", { method: "POST", body: { email } });

export type Product = {
  id: string;
  name: string;
  shortDescription: string;
  category: string | null;
  priceMinor: number | null; // incl. VAT; null = cannot be bought in this currency
  currency: string;
  availability: string | null;
  canAdd: boolean;
  maxQuantity: number;
};

export const fetchProducts = (email: string) =>
  api<{ products: Product[] }>(`/api/products?email=${encodeURIComponent(email)}`).then(
    (r) => r.products,
  );

export type QuoteLine = {
  productId: string;
  productName: string;
  category: string | null;
  unitPriceMinor: number;
  quantity: number;
  lineTotalMinor: number;
  unitDisplayMinor: number; // incl. VAT, as on the shop page
  discountDisplayMinor: number; // incl. VAT, as shown on the review page
};

export type Quote = {
  currency: string;
  deliveryCountry: string;
  vatRateBp: number;
  lines: QuoteLine[];
  subtotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
  itemsDisplayMinor: number;
  discountDisplayMinor: number;
  coupon: { code: string; applied: boolean; message: string; category: string | null } | null;
};

export type BasketItems = { productId: string; quantity: number }[];

export const fetchQuote = (email: string, items: BasketItems, couponCode: string) =>
  api<Quote>("/api/quote", {
    method: "POST",
    body: { email, items, ...(couponCode ? { couponCode } : {}) },
  });

export const createOrder = (email: string, items: BasketItems, couponCode: string) =>
  api<{ id: string }>("/api/orders", {
    method: "POST",
    body: { email, items, ...(couponCode ? { couponCode } : {}) },
  });

export type OrderDetail = {
  id: string;
  reference: string;
  createdAt: string;
  currency: string;
  totalMinor: number;
  discountMinor: number;
  discountDisplayMinor: number; // incl. VAT, as shown ("FURN20 saved you")
  vatMinor: number;
  vatRateBp: number;
  deliveryCountry: string;
  couponCode: string | null;
  paymentStatus: string;
  label: { text: string; colour: string; message: string };
  actions: string[];
  lines: {
    productId: string;
    productName: string;
    category: string | null;
    quantity: number;
    lineTotalMinor: number;
  }[];
  paymentDeadlineAt: string;
  serverNow: string;
  subtotalMinor: number;
  emailNote: string | null;
  refundStatus: string | null;
  events: { type: string; createdAt: string }[];
};

export type OrderSummary = {
  id: string;
  reference: string;
  currency: string;
  totalMinor: number;
  paymentStatus: string;
  createdAt: string;
  itemCount: number; // design 06: "4 items"
  itemsSummary: string; // design 06: "Oak desk ×2, +2 more"
  label: { text: string; colour: string; message: string };
  actions: string[];
};

// The email goes in the X-Customer-Email header (see api() above), not in the URL.
export const fetchOrders = () => api<{ serverNow: string; orders: OrderSummary[] }>("/api/orders");

export const fetchOrder = (id: string) => api<OrderDetail>(`/api/orders/${id}`);

export const cancelOrder = (id: string) =>
  api<{ id: string }>(`/api/orders/${id}/cancel`, { method: "POST", body: {} });

export const requestRefund = (id: string) =>
  api<{ refundId: string; status: string }>(`/api/orders/${id}/refund`, {
    method: "POST",
    body: {},
  });

export const payOrder = (id: string) =>
  api<{ alreadyInProgress: boolean; message: string | null; authoriseUrl: string | null }>(
    `/api/orders/${id}/pay`,
    { method: "POST", body: {} },
  );

export const tryAgain = (id: string) =>
  api<{ id: string; changes: { message: string }[] }>(`/api/orders/${id}/try-again`, {
    method: "POST",
    body: {},
  });
