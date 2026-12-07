import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import { fetchProducts, type Product } from "../api.ts";
import { useBasket } from "../basket.tsx";
import { getSavedCustomer, getSavedEmail } from "../session.ts";
import { Eyebrow, PageTitle } from "../components/ui.tsx";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { ProductIcon } from "../components/ProductIcon.tsx";

// T39c: design 02 (Desktop-02-Products.png, M2).
const NOT_IN_CURRENCY = "Not available in your currency";

// Only GBP and EUR exist in this demo, so "the other currency" is the one the customer does not use.
const otherCurrency = (currency: string) => (currency === "GBP" ? "EUR" : "GBP");

const stepButton =
  "flex size-11 cursor-pointer items-center justify-center border-0 bg-transparent text-xl font-bold text-navy";

// The small coloured line under the price: stock, basket count, or why it cannot be ordered.
function StockLine({ product, quantity }: { product: Product; quantity: number }) {
  const { availability } = product;
  if (availability === NOT_IN_CURRENCY) {
    return (
      <span className="text-[13px] text-slate">Sold in {otherCurrency(product.currency)} only</span>
    );
  }
  if (availability === "Sold out") {
    return <span className="text-[13px] text-slate">Can't be ordered right now</span>;
  }
  if (availability === "Ships later") {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <LabelBadge label={{ text: "Ships later", colour: "amber" }} />
        <span className="text-[13px] text-slate">Out of stock, you can still order</span>
      </span>
    );
  }
  if (availability?.startsWith("Only")) {
    return (
      <span className="text-[13px] font-semibold text-amber-fg">
        {availability} · max {product.maxQuantity} per order
      </span>
    );
  }
  return (
    <span className="text-[13px] font-semibold text-mint-dark">
      {quantity > 0 ? `In stock · ${quantity} in your basket` : "In stock"}
    </span>
  );
}

function ProductCard({
  product,
  quantity,
  onChange,
}: {
  product: Product;
  quantity: number;
  onChange: (quantity: number) => void;
}) {
  const price =
    product.priceMinor === null ? null : formatMoney(product.priceMinor, product.currency);
  const muted = !product.canAdd;

  return (
    <li
      aria-label={product.name}
      className={`flex items-center gap-4 rounded-card bg-white p-4 md:p-5 ${
        quantity > 0 ? "border-2 border-mint" : "border border-line"
      }`}
    >
      <ProductIcon productId={product.id} category={product.category} buyable={product.canAdd} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h2 className={`m-0 text-base font-bold ${muted ? "text-slate" : ""}`}>{product.name}</h2>
        <p className="m-0 hidden text-sm text-slate md:block">{product.shortDescription}</p>
        <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-2">
          {product.availability === NOT_IN_CURRENCY ? (
            <span className="text-sm font-semibold text-grey-fg">{NOT_IN_CURRENCY}</span>
          ) : (
            price && <b className={`text-lg ${muted ? "text-slate" : ""}`}>{price}</b>
          )}
          {product.canAdd && quantity === 0 && (
            <button
              type="button"
              onClick={() => onChange(1)}
              className="min-h-11 cursor-pointer rounded-full border-0 bg-navy px-5 text-sm font-semibold text-white"
            >
              Add
            </button>
          )}
          {product.canAdd && quantity > 0 && (
            <div className="inline-flex h-11 items-center rounded-full border-[1.5px] border-navy">
              <button
                type="button"
                aria-label={`Remove one ${product.name}`}
                onClick={() => onChange(quantity - 1)}
                className={stepButton}
              >
                −
              </button>
              <span
                aria-label={`Quantity of ${product.name}`}
                className="min-w-5 text-center font-bold"
              >
                {quantity}
              </span>
              {quantity < product.maxQuantity ? (
                <button
                  type="button"
                  aria-label={`Add one ${product.name}`}
                  onClick={() => onChange(quantity + 1)}
                  className={stepButton}
                >
                  +
                </button>
              ) : (
                // No disabled button (rule 11): at the limit the + becomes a short text.
                <span className="px-3 text-xs font-semibold text-slate">
                  Max {product.maxQuantity}
                </span>
              )}
            </div>
          )}
          {product.availability === "Sold out" && (
            <LabelBadge label={{ text: "Sold out", colour: "grey" }} />
          )}
        </div>
        <StockLine product={product} quantity={quantity} />
      </div>
    </li>
  );
}

export function ProductsPage() {
  const email = getSavedEmail();
  const customer = getSavedCustomer();
  const { basket, setQuantity } = useBasket();
  const query = useQuery({
    queryKey: ["products", email],
    queryFn: () => fetchProducts(email),
    enabled: email !== "",
  });

  if (email === "") return <Navigate to="/" replace />;
  if (query.isPending) return <p className="text-slate">Loading products…</p>;
  if (query.isError) {
    return (
      <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
        {query.error.message}
      </p>
    );
  }

  const products = query.data;
  // The basket may hold old data (stock changed, product gone): show only what can still be bought, capped.
  const lines = products
    .filter((p) => p.canAdd && p.priceMinor !== null && (basket[p.id] ?? 0) > 0)
    .map((p) => ({ product: p, quantity: Math.min(basket[p.id] ?? 0, p.maxQuantity) }));
  const itemCount = lines.reduce((sum, l) => sum + l.quantity, 0);
  const totalMinor = lines.reduce((sum, l) => sum + (l.product.priceMinor ?? 0) * l.quantity, 0);
  const currency = products[0]?.currency ?? "GBP";
  const vatText =
    customer?.vatRateBp !== undefined
      ? `All prices include ${customer.vatRateBp / 100}% VAT (${customer.deliveryCountry})`
      : "All prices include VAT";

  return (
    <div className="flex w-full flex-col gap-4 pb-24 md:gap-6 md:pb-0">
      <div className="flex flex-wrap items-end justify-between gap-2">
        {/* On mobile the header already says "Products" (M2): the title stays for screen readers only. */}
        <div className="flex flex-col gap-2 max-md:sr-only">
          <Eyebrow>Shop</Eyebrow>
          <PageTitle>Products</PageTitle>
        </div>
        <span className="text-[13px] text-slate md:text-sm">{vatText}</span>
      </div>
      <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2 md:gap-5 lg:grid-cols-3">
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            quantity={lines.find((l) => l.product.id === product.id)?.quantity ?? 0}
            onChange={(q) => setQuantity(product.id, q)}
          />
        ))}
      </ul>
      {/* Mobile: the bar sticks to the bottom of the screen (M2). */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex items-center justify-between gap-4 bg-navy px-4 py-3 text-white md:static md:rounded-card md:px-6 md:py-4">
        {itemCount === 0 ? (
          <p className="m-0 min-h-12 content-center text-sm">
            Your basket is empty. Add an item to continue.
          </p>
        ) : (
          <>
            <p className="m-0 flex flex-col md:flex-row md:items-baseline md:gap-5">
              <b className="text-sm font-medium md:text-base md:font-bold">
                {itemCount === 1 ? "1 item" : `${itemCount} items`}
              </b>
              <span>
                <span className="text-xl font-bold md:text-[28px]">
                  {formatMoney(totalMinor, currency)}
                </span>{" "}
                <span className="text-xs text-white/75 md:text-[15px]">
                  incl. VAT<span className="hidden md:inline"> · add your coupon at review</span>
                </span>
              </span>
            </p>
            <Link
              to="/review"
              className="flex min-h-12 flex-none items-center rounded-full bg-mint px-6 font-semibold text-navy no-underline"
            >
              Review order
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
