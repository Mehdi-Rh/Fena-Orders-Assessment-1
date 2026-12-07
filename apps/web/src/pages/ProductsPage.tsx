import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import { fetchProducts, type Product } from "../api.ts";
import { useBasket } from "../basket.tsx";
import { getSavedEmail } from "../session.ts";

const buttonClass =
  "flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-navy bg-white text-lg font-bold text-navy";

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
  const note = !product.canAdd
    ? product.availability === "Not available in your currency"
      ? "Not available in your currency"
      : "Can't be ordered right now"
    : null;

  return (
    <li
      aria-label={product.name}
      className={`flex flex-col gap-3 rounded-card border bg-white p-5 ${quantity > 0 ? "border-mint" : "border-line"}`}
    >
      <div>
        <h2 className="m-0 text-lg font-bold">{product.name}</h2>
        <p className="m-0 text-sm text-slate">{product.shortDescription}</p>
      </div>
      <div className="flex items-center justify-between gap-3">
        {price && <span className="text-xl font-bold">{price}</span>}
        {product.canAdd && quantity === 0 && (
          <button
            type="button"
            onClick={() => onChange(1)}
            className="min-h-11 cursor-pointer rounded-full border-0 bg-navy px-6 text-base font-semibold text-white"
          >
            Add
          </button>
        )}
        {product.canAdd && quantity > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`Remove one ${product.name}`}
              onClick={() => onChange(quantity - 1)}
              className={buttonClass}
            >
              −
            </button>
            <span
              aria-label={`Quantity of ${product.name}`}
              className="min-w-6 text-center font-bold"
            >
              {quantity}
            </span>
            {quantity < product.maxQuantity ? (
              <button
                type="button"
                aria-label={`Add one ${product.name}`}
                onClick={() => onChange(quantity + 1)}
                className={buttonClass}
              >
                +
              </button>
            ) : (
              <span className="text-sm text-slate">Max {product.maxQuantity}</span>
            )}
          </div>
        )}
      </div>
      {product.availability && (
        <p className="m-0 text-sm font-semibold text-amber-800">
          {product.availability}
          {product.availability.startsWith("Only") && ` · max ${product.maxQuantity} per order`}
        </p>
      )}
      {note && product.availability !== "Not available in your currency" && (
        <p className="m-0 text-sm text-slate">{note}</p>
      )}
      {product.availability === "Not available in your currency" && (
        <p className="m-0 text-sm text-slate">Sold in another currency only</p>
      )}
    </li>
  );
}

export function ProductsPage() {
  const email = getSavedEmail();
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

  return (
    <div className="flex w-full max-w-6xl flex-col gap-6">
      <h1 className="m-0 text-3xl font-bold">Products</h1>
      <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2 lg:grid-cols-3">
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            quantity={lines.find((l) => l.product.id === product.id)?.quantity ?? 0}
            onChange={(q) => setQuantity(product.id, q)}
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-navy px-6 py-4 text-white">
        {itemCount === 0 ? (
          <p className="m-0">Your basket is empty. Add an item to continue.</p>
        ) : (
          <>
            <p className="m-0">
              <b>{itemCount === 1 ? "1 item" : `${itemCount} items`}</b>{" "}
              <span className="text-xl font-bold">{formatMoney(totalMinor, currency)}</span>{" "}
              <span className="text-sm">incl. VAT · add your coupon at review</span>
            </p>
            <Link
              to="/review"
              className="flex min-h-12 items-center rounded-full bg-mint px-6 font-semibold text-navy no-underline"
            >
              Review order
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
