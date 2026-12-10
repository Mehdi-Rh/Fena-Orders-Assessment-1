// Page frame: header, page, footer (docs/for-ai/ui-spec.md section 2, design: header of every Desktop PNG,
// Mobile.png M1-M9). Desktop and mobile headers are two blocks; CSS shows one of them.
import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useLocation } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import { fetchOrder } from "../api.ts";
import { useBasket } from "../basket.tsx";
import { basketCount, headerFor } from "../header.ts";
import { getFirstName, getInitials, getSavedCustomer, getSavedEmail } from "../session.ts";

// Plain navy square with a mint dot, as drawn in the PNGs. Not the Fena logo, so the app does not
// look like an official Fena product (decision 1, docs/for-ai/ui-spec.md section 5).
function LogoMark() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-[30px] flex-none items-center justify-center rounded-[9px] bg-navy"
    >
      <span className="size-2.5 rounded-full bg-mint" />
    </span>
  );
}

// Round avatar with the customer's initials (no photo in this demo).
function Avatar() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-7 flex-none items-center justify-center rounded-full bg-navy text-xs font-bold text-white"
    >
      {getInitials()}
    </span>
  );
}

function BagIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M5 7h14l-1.5 11h-11z" />
      <path d="M9 7a3 3 0 0 1 6 0" />
    </svg>
  );
}

function ReceiptIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6" />
    </svg>
  );
}

// Navy round button with a mint count bubble. The bubble is hidden when the basket is empty.
function BasketButton({ count }: { count: number }) {
  const label = count === 1 ? "Basket, 1 item" : `Basket, ${count} items`;
  return (
    <Link
      to={count > 0 ? "/review" : "/shop"}
      aria-label={label}
      className="relative inline-flex size-11 flex-none items-center justify-center rounded-full bg-navy text-white"
    >
      <BagIcon />
      {count > 0 && (
        <span className="absolute -top-1 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-mint px-1 text-[11px] font-bold text-navy">
          {count}
        </span>
      )}
    </Link>
  );
}

// Design 05: on the bank page the header shows only "Order K7Q2-9XFD · £402.36" on the right.
function BankOrderTag({ pathname }: { pathname: string }) {
  const id = pathname.match(/^\/orders\/([^/]+)\/bank$/)?.[1] ?? "";
  const order = useQuery({
    queryKey: ["order", id],
    queryFn: () => fetchOrder(id),
    enabled: id !== "",
  }).data;
  if (!order) return null;
  return (
    <span className="text-sm font-semibold text-slate">
      Order {order.reference} · {formatMoney(order.totalMinor, order.currency)}
    </span>
  );
}

const navLinkClass = "flex min-h-11 items-center text-navy no-underline";

export function Layout() {
  const { pathname } = useLocation(); // re-renders the header on every page change
  const { basket } = useBasket();
  const setup = headerFor(pathname);
  const count = basketCount(basket);
  const email = getSavedEmail();
  const customer = getSavedCustomer();
  const showNav = setup.showNav && email !== "";

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-white">
        {/* Desktop (Desktop-02 header): logo left; links, email chip and basket right. */}
        <div className="mx-auto hidden h-[72px] max-w-[1280px] items-center justify-between px-12 md:flex">
          <Link
            to={email ? "/shop" : "/"}
            className="flex items-center gap-2.5 text-lg font-bold text-navy no-underline"
          >
            <LogoMark />
            Orders demo
          </Link>
          {showNav && (
            <nav aria-label="Main" className="flex items-center gap-7 text-sm font-semibold">
              <Link to="/shop" className={navLinkClass}>
                Products
              </Link>
              <Link to="/orders" className={navLinkClass}>
                My orders
              </Link>
              <span
                title={email}
                className="hidden items-center gap-2 rounded-full bg-surface py-1.5 pr-3.5 pl-1.5 font-medium lg:inline-flex"
              >
                <Avatar />
                {customer
                  ? `${getFirstName()} · ${customer.deliveryCountry} · ${customer.currency}`
                  : getFirstName()}
              </span>
              <BasketButton count={count} />
            </nav>
          )}
          <BankOrderTag pathname={pathname} />
        </div>

        {/* Mobile (Mobile.png): logo or back arrow, page name, My orders + basket buttons. */}
        <div className="flex h-[68px] items-center justify-between gap-2 px-4 md:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            {setup.backTo ? (
              <Link
                to={setup.backTo}
                aria-label="Back"
                className="-ml-2 inline-flex size-11 flex-none items-center justify-center text-xl text-navy no-underline"
              >
                ←
              </Link>
            ) : (
              <LogoMark />
            )}
            <span className="truncate text-base font-bold">{setup.title}</span>
          </div>
          {showNav && (
            <nav aria-label="Main" className="flex flex-none gap-2">
              <Link
                to="/orders"
                aria-label="My orders"
                className="inline-flex size-11 items-center justify-center rounded-full bg-surface text-navy"
              >
                <ReceiptIcon />
              </Link>
              <BasketButton count={count} />
            </nav>
          )}
        </div>
      </header>

      {/* Content starts at the top (no vertical centring): 1280px frame, 48px side padding. */}
      <main className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col items-center px-4 py-6 md:px-12 md:py-8">
        <Outlet />
      </main>

      {/* Not in the design; kept on purpose (T22): who made it, and the Demo tools link. */}
      <footer className="mx-auto w-full max-w-[1280px] px-4 py-6 text-[13px] text-slate md:px-12">
        Take-home demo for Fena by Mehdi · not an official Fena product ·{" "}
        <Link to="/simulator" className="text-slate">
          Demo tools
        </Link>
      </footer>
    </div>
  );
}
