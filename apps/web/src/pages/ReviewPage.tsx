import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import { ApiError, createOrder, fetchProducts, fetchQuote } from "../api.ts";
import { useBasket } from "../basket.tsx";
import { getSavedEmail } from "../session.ts";

export function ReviewPage() {
  const email = getSavedEmail();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { basket, setQuantity, clearBasket } = useBasket();
  const [couponInput, setCouponInput] = useState("");
  const [appliedCode, setAppliedCode] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const productsQuery = useQuery({
    queryKey: ["products", email],
    queryFn: () => fetchProducts(email),
    enabled: email !== "",
  });

  // Only lines that can still be bought, capped to the allowed quantity.
  const items = (productsQuery.data ?? [])
    .filter((p) => p.canAdd && p.priceMinor !== null && (basket[p.id] ?? 0) > 0)
    .map((p) => ({ productId: p.id, quantity: Math.min(basket[p.id] ?? 0, p.maxQuantity) }));

  const quoteQuery = useQuery({
    queryKey: ["quote", email, items, appliedCode],
    queryFn: () => fetchQuote(email, items, appliedCode),
    enabled: email !== "" && items.length > 0,
  });

  if (email === "") return <Navigate to="/" replace />;
  if (productsQuery.isPending) return <p className="text-slate">Loading your basket…</p>;
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="m-0">Your basket is empty. Add an item to continue.</p>
        <Link to="/shop" className="flex min-h-11 items-center font-semibold text-navy">
          Back to products
        </Link>
      </div>
    );
  }

  const quote = quoteQuery.data;
  const coupon = quote?.coupon ?? null;

  async function onCreate() {
    if (creating) return; // one click = one order
    setCreating(true);
    setCreateError("");
    try {
      const order = await createOrder(email, items, coupon?.applied ? appliedCode : "");
      clearBasket();
      navigate(`/orders/${order.id}`);
    } catch (err) {
      setCreateError((err as Error).message);
      if (err instanceof ApiError && err.code === "not_enough_stock") {
        // N23: stock changed under us. Load the new limits and shrink the basket to match.
        const fresh = await queryClient.fetchQuery({
          queryKey: ["products", email],
          queryFn: () => fetchProducts(email),
          staleTime: 0,
        });
        for (const p of fresh) {
          const wanted = basket[p.id] ?? 0;
          if (wanted > p.maxQuantity) setQuantity(p.id, p.maxQuantity);
        }
      }
      setCreating(false);
    }
  }

  return (
    <div className="flex w-full max-w-2xl flex-col gap-6">
      <h1 className="m-0 text-3xl font-bold">Review your order</h1>

      {quoteQuery.isError && (
        <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
          {quoteQuery.error.message}
        </p>
      )}

      <ul className="m-0 flex list-none flex-col gap-3 rounded-card border border-line bg-white p-5">
        {quote?.lines.map((line) => (
          <li key={line.productId} className="flex justify-between gap-4">
            <span>
              {line.productName} × {line.quantity}
            </span>
            <span className="font-semibold">
              {formatMoney(line.lineTotalMinor, quote.currency)}
            </span>
          </li>
        ))}
      </ul>

      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setAppliedCode(couponInput.trim());
        }}
      >
        <label htmlFor="coupon" className="text-sm font-semibold">
          Coupon code
        </label>
        <div className="flex gap-2">
          <input
            id="coupon"
            value={couponInput}
            onChange={(e) => setCouponInput(e.target.value)}
            className="min-h-11 flex-1 rounded-input border border-line px-3 text-base"
          />
          <button
            type="submit"
            className="min-h-11 cursor-pointer rounded-full border-[1.5px] border-navy bg-white px-5 font-semibold text-navy"
          >
            Apply
          </button>
        </div>
        {coupon && (
          <p
            role="status"
            className={`m-0 text-sm ${coupon.applied ? "text-green-800" : "text-red-fg"}`}
          >
            {coupon.message}
          </p>
        )}
      </form>

      {quote && (
        <div className="flex flex-col gap-2 rounded-card border border-line bg-white p-5">
          {quote.discountMinor > 0 && (
            <div className="flex justify-between">
              <span>Discount</span>
              <span>−{formatMoney(quote.discountMinor, quote.currency)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm text-slate">
            <span>
              Includes VAT {quote.vatRateBp / 100}% ({quote.deliveryCountry})
            </span>
            <span>{formatMoney(quote.vatMinor, quote.currency)}</span>
          </div>
          <div className="flex justify-between text-xl font-bold">
            <span>Total</span>
            <span>{formatMoney(quote.totalMinor, quote.currency)}</span>
          </div>
        </div>
      )}

      {createError && (
        <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
          {createError}
        </p>
      )}

      <button
        type="button"
        onClick={onCreate}
        className="min-h-12 cursor-pointer rounded-full border-0 bg-mint px-6 text-base font-semibold text-navy"
      >
        {creating ? "Creating order…" : !quote ? "Checking prices…" : "Create order"}
      </button>
      <Link to="/shop" className="flex min-h-11 items-center font-semibold text-navy">
        Back to products
      </Link>
    </div>
  );
}
