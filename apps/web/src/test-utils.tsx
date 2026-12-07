// Helpers for the component tests (Vitest + Testing Library, run in jsdom).
import { buildLabel, type LabelInput } from "@orders/shared/src/labels.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import type { OrderDetail } from "./api.ts";
import { BasketProvider } from "./basket.tsx";

export const SERVER_NOW = "2026-03-02T14:42:00.000Z";

// The page with the same providers as main.tsx (query client, basket, router), but no retries: a test sees an error at once.
export function renderPage(page: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <BasketProvider>
        <MemoryRouter>{page}</MemoryRouter>
      </BasketProvider>
    </QueryClientProvider>,
  );
}

// An order as the API sends it. The label and actions come from the real buildLabel(),
// so these tests use the same words and actions as the server (status-labels.md).
export function orderFixture(
  state: Partial<LabelInput> & { paymentStatus: string },
  extra: Partial<OrderDetail> = {},
): OrderDetail {
  const { actions, ...label } = buildLabel({
    attemptStatus: null,
    refundStatus: null,
    refundReason: null,
    refundAmountText: "£12.00",
    timeLeftText: "10:00",
    payBeforeText: "14:52",
    bankSlow: false,
    ...state,
  });
  return {
    id: "3f1c6a52-1111-4a5b-9c0d-000000000001",
    reference: "K7Q2-9XFD",
    createdAt: SERVER_NOW,
    currency: "GBP",
    totalMinor: 1200,
    discountMinor: 0,
    discountDisplayMinor: 0,
    vatMinor: 200,
    vatRateBp: 2000,
    deliveryCountry: "GB",
    couponCode: null,
    paymentStatus: state.paymentStatus,
    label,
    actions,
    lines: [
      {
        productId: "lamp",
        productName: "Desk lamp",
        category: null,
        quantity: 1,
        lineTotalMinor: 1200,
      },
    ],
    paymentDeadlineAt: "2026-03-02T14:52:00.000Z",
    serverNow: SERVER_NOW,
    subtotalMinor: 1000,
    emailNote: null,
    refundStatus: state.refundStatus ?? null,
    events: [{ type: "created", createdAt: SERVER_NOW }],
    ...extra,
  };
}

// fetch that answers like our API: JSON, and {error:{code,message}} for errors.
export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// A fake API: answers by "METHOD /path" (query string ignored). Unknown calls fail the test.
export function fakeApi(routes: Record<string, (body: unknown) => Response>) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    const route = routes[key];
    if (!route) throw new Error(`No fake answer for ${key}`);
    return route(init?.body ? JSON.parse(String(init.body)) : null);
  };
}
