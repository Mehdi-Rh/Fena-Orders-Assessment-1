import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import {
  ApiError,
  createOrder,
  fetchProducts,
  fetchQuote,
  type Product,
  type Quote,
} from "../api.ts";
import { useBasket } from "../basket.tsx";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { ProductIcon } from "../components/ProductIcon.tsx";
import {
  buttonClass,
  Card,
  ClockIcon,
  Eyebrow,
  InfoBox,
  inputClass,
  PageTitle,
  Spinner,
} from "../components/ui.tsx";
import { getSavedEmail } from "../session.ts";
import { CREATE_FAILED_TITLE } from "@orders/shared/src/labels.ts";

// T39d: design 03 (Desktop-03-Review.png, M3). All amounts come from the server quote.
const COUNTRY_NAMES: Record<string, string> = { GB: "Great Britain", IE: "Ireland" };

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      className="size-4 flex-none"
    >
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}

function LineRow({
  line,
  quote,
  product,
}: {
  line: Quote["lines"][number];
  quote: Quote;
  product?: Product;
}) {
  const coupon = quote.coupon?.applied ? quote.coupon : null;
  const skipped = coupon !== null && coupon.category !== null && coupon.category !== line.category;
  return (
    <li
      aria-label={line.productName}
      className="flex items-center gap-4 border-b border-line py-4 last:border-b-0"
    >
      <ProductIcon productId={line.productId} category={line.category} size="small" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <b>{line.productName}</b>
          {product?.availability === "Ships later" && (
            <LabelBadge label={{ text: "Ships later", colour: "amber" }} />
          )}
        </div>
        <div className="mt-1 text-sm text-slate">
          {line.quantity} × {formatMoney(line.unitDisplayMinor, quote.currency)}
          {coupon && line.discountDisplayMinor > 0 && (
            <>
              {" · "}
              <span className="font-semibold text-mint-dark">
                {coupon.code} −{formatMoney(line.discountDisplayMinor, quote.currency)}
              </span>
            </>
          )}
          {skipped && ` · coupon is for ${coupon.category} only`}
        </div>
      </div>
      <b>{formatMoney(line.lineTotalMinor, quote.currency)}</b>
    </li>
  );
}

function CouponCard({
  quote,
  input,
  setInput,
  apply,
  remove,
}: {
  quote: Quote | undefined;
  input: string;
  setInput: (value: string) => void;
  apply: () => void;
  remove: () => void;
}) {
  const coupon = quote?.coupon ?? null;
  const state = coupon === null ? "normal" : coupon.applied ? "ok" : "error";
  return (
    <Card>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <label htmlFor="coupon" className="block text-[13px] font-semibold">
          Coupon code
        </label>
        <div className="flex gap-3">
          <input
            id="coupon"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-invalid={state === "error"}
            className={inputClass(state)}
          />
          {coupon?.applied ? (
            <button type="button" onClick={remove} className={buttonClass("ghost") + " flex-none"}>
              Remove
            </button>
          ) : (
            <button type="submit" className={buttonClass("ghost") + " flex-none"}>
              Apply
            </button>
          )}
        </div>
        {coupon && (
          <p
            role="status"
            className={`m-0 flex items-center gap-2 text-sm font-semibold ${coupon.applied ? "text-mint-dark" : "text-red-fg"}`}
          >
            {coupon.applied && <CheckIcon />}
            {coupon.message}
          </p>
        )}
      </form>
    </Card>
  );
}

function Summary({
  quote,
  itemCount,
  createButton,
}: {
  quote: Quote;
  itemCount: number;
  createButton: ReactNode;
}) {
  const coupon = quote.coupon?.applied ? quote.coupon : null;
  return (
    <aside className="flex flex-col gap-3.5 rounded-card border border-line bg-white p-6 md:mt-10 md:p-7">
      <h2 className="m-0 text-xl font-bold">Order summary</h2>
      <div className="flex justify-between text-[15px]">
        <span className="text-slate">Items ({itemCount})</span>
        <span>{formatMoney(quote.itemsDisplayMinor, quote.currency)}</span>
      </div>
      {coupon && quote.discountDisplayMinor > 0 && (
        <div className="flex justify-between text-[15px] font-semibold text-mint-dark">
          <span>Discount ({coupon.code})</span>
          <span>−{formatMoney(quote.discountDisplayMinor, quote.currency)}</span>
        </div>
      )}
      <div className="flex items-baseline justify-between border-t border-line pt-3.5">
        <b className="text-[17px]">Total to pay</b>
        <b className="text-[30px]">{formatMoney(quote.totalMinor, quote.currency)}</b>
      </div>
      <div className="flex justify-between text-sm text-slate">
        <span>
          Includes VAT {quote.vatRateBp / 100}% ({quote.deliveryCountry})
        </span>
        <span>{formatMoney(quote.vatMinor, quote.currency)}</span>
      </div>
      <p className="m-0 text-[13.5px] leading-normal text-slate">
        Delivery to {COUNTRY_NAMES[quote.deliveryCountry] ?? quote.deliveryCountry}. The price is
        fixed once you create the order.
      </p>
      <div className="mt-1.5 hidden md:block">{createButton}</div>
      <InfoBox tone="grey">
        <span className="flex items-start gap-2.5">
          <ClockIcon />
          <span>
            Then you have <b>10 minutes</b> to pay. We hold your items and coupon until then.
          </span>
        </span>
      </InfoBox>
    </aside>
  );
}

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
      <div className="flex w-full flex-col items-start gap-4">
        <p className="m-0">Your basket is empty. Add an item to continue.</p>
        <Link to="/shop" className={buttonClass("primary")}>
          Back to products
        </Link>
      </div>
    );
  }

  const quote = quoteQuery.data;
  const coupon = quote?.coupon ?? null;
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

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

  // No disabled button (rule 11): while busy it shows a spinner and a short text.
  const busyText = creating ? "Creating your order…" : !quote ? "Checking prices…" : null;
  const createButton = (
    <button type="button" onClick={onCreate} className={buttonClass("primary") + " w-full"}>
      {busyText ? (
        <>
          <Spinner />
          {busyText}
        </>
      ) : (
        "Create order"
      )}
    </button>
  );

  return (
    <div className="grid w-full grid-cols-1 items-start gap-6 pb-28 md:grid-cols-[1.45fr_1fr] md:pb-0">
      <section className="flex flex-col gap-4.5">
        <Link
          to="/shop"
          className="hidden min-h-11 w-fit items-center text-sm font-semibold text-slate no-underline md:flex"
        >
          ← Back to products
        </Link>
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-2">
            <Eyebrow>Step 1 of 3 · Review</Eyebrow>
            <div className="max-md:sr-only">
              <PageTitle>Review your order</PageTitle>
            </div>
          </div>
          <Link to="/shop" className={buttonClass("ghost", "small") + " max-md:hidden"}>
            Edit basket
          </Link>
        </div>

        {quoteQuery.isError && (
          <InfoBox tone="red" role="alert">
            {quoteQuery.error.message}
          </InfoBox>
        )}

        <ul className="m-0 list-none rounded-card border border-line bg-white px-6 py-2">
          {quote?.lines.map((line) => (
            <LineRow
              key={line.productId}
              line={line}
              quote={quote}
              product={productsQuery.data?.find((p) => p.id === line.productId)}
            />
          ))}
          {!quote && <li className="py-4 text-sm text-slate">Checking prices…</li>}
        </ul>

        <CouponCard
          quote={quote}
          input={couponInput}
          setInput={setCouponInput}
          apply={() => setAppliedCode(couponInput.trim())}
          remove={() => {
            setCouponInput("");
            setAppliedCode("");
          }}
        />

        {createError && (
          // Design 08 "Something changed": the order was not made; the basket is already updated.
          <Card className="flex flex-col items-start gap-2.5 p-5">
            <LabelBadge label={{ text: "Error", colour: "red" }} />
            <h2 className="m-0 text-[17px] font-bold">{CREATE_FAILED_TITLE}</h2>
            <p role="alert" className="m-0 text-sm leading-normal text-slate">
              {createError}
            </p>
            <button
              type="button"
              onClick={() => {
                setCreateError("");
                void quoteQuery.refetch();
              }}
              className={buttonClass("dark", "small")}
            >
              Review again
            </button>
          </Card>
        )}
      </section>

      {/* Mobile (M3): total + Create order stick to the bottom of the screen. */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-col gap-2 border-t border-line bg-white px-4 py-3 md:hidden">
        {quote && (
          <div className="flex items-baseline justify-between">
            <b>Total</b>
            <b className="text-2xl">{formatMoney(quote.totalMinor, quote.currency)}</b>
          </div>
        )}
        {createButton}
      </div>

      {quote && <Summary quote={quote} itemCount={itemCount} createButton={createButton} />}
    </div>
  );
}
