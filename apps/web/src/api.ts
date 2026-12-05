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
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers: options.body ? { "Content-Type": "application/json" } : undefined,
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
