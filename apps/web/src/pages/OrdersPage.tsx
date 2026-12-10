import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import { fetchOrders, tryAgain, type OrderSummary } from "../api.ts";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { buttonClass, Eyebrow, InfoBox, PageTitle, Spinner } from "../components/ui.tsx";
import { createdText } from "../dates.ts";
import { getFirstName, getSavedEmail } from "../session.ts";

// T39h: design 06 (Desktop-06-Orders.png, M8). One list: a table on desktop, cards on mobile.

// Phone and tablet: cards (ref + total / date + items / badge + action).
// From 1024px: 6 columns like the PNG table. Every row is its own grid, so the columns must not
// grow with their content, or rows stop lining up: minmax(0, ...) lets text wrap instead.
// Fixed minimums keep these on one line: the order reference, a total like "£12,345.67", the
// longest badge ("Refund being processed", it never wraps) and "Start a new order" (handoff 6b
// fix 1). The header row uses the same grid.
const ROW_GRID =
  "grid items-start gap-x-4 gap-y-2 [grid-template-areas:'ref_total'_'created_created'_'status_action'] grid-cols-[1fr_auto] lg:grid-cols-[minmax(7rem,1.1fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(7rem,0.8fr)_minmax(13rem,1.5fr)_minmax(11rem,1.4fr)] lg:[grid-template-areas:'ref_created_items_total_status_action']";

const itemsText = (count: number) => (count === 1 ? "1 item" : `${count} items`);

function TryAgainButton({ orderId }: { orderId: string }) {
  const navigate = useNavigate();
  const retry = useMutation({
    mutationFn: () => tryAgain(orderId),
    onSuccess: (created) =>
      navigate(`/orders/${created.id}`, {
        state: { changes: created.changes.map((c) => c.message) },
      }),
  });
  return (
    <div className="flex flex-col items-end gap-1 lg:items-center">
      <button type="button" onClick={() => retry.mutate()} className={buttonClass("dark", "small")}>
        {retry.isPending && <Spinner />}
        Try again
      </button>
      {retry.isError && (
        <span role="alert" className="max-w-56 text-right text-xs lg:text-center text-red-fg">
          {retry.error.message}
        </span>
      )}
    </div>
  );
}

// The action at the end of each row. The server decides what is allowed (actions list).
function RowAction({ order }: { order: OrderSummary }) {
  const link = `/orders/${order.id}`;
  if (order.actions.includes("pay")) {
    return (
      <Link to={link} className={buttonClass("primary", "small")}>
        Pay
      </Link>
    );
  }
  if (order.paymentStatus === "processing") {
    return <span className="min-h-11 content-center text-sm text-slate">Waiting for bank</span>;
  }
  if (order.actions.includes("try_again")) return <TryAgainButton orderId={order.id} />;
  // Design 06 + status-labels.md: Expired and Cancelled offer a new order (PNG says "Start again").
  // One line only: the Action column is at least 11rem wide, so it always fits (6b fix 1).
  if (order.label.text === "Expired" || order.label.text === "Cancelled") {
    return (
      <Link to="/shop" className={buttonClass("ghost", "small") + " whitespace-nowrap"}>
        Start a new order
      </Link>
    );
  }
  return (
    <Link to={link} className={buttonClass("ghost", "small")}>
      View
    </Link>
  );
}

function OrderRow({ order, serverNow }: { order: OrderSummary; serverNow: string }) {
  // "09:42 left" under the badge, from the server label message ("09:42 left. Pay before …").
  const timeLeft = order.actions.includes("pay")
    ? order.label.message.match(/^(\d\d:\d\d) left/)?.[1]
    : undefined;
  return (
    <li
      data-testid="order-row"
      className={`${ROW_GRID} rounded-card border border-line bg-white p-4 lg:rounded-none lg:border-0 lg:border-b lg:px-6 lg:py-4 lg:last:border-b-0`}
    >
      <Link
        to={`/orders/${order.id}`}
        className="flex min-h-11 items-start font-bold text-navy no-underline [grid-area:ref] lg:min-h-0"
      >
        {order.reference}
      </Link>
      <span className="text-sm text-slate [grid-area:created] lg:text-[15px]">
        {createdText(order.createdAt, serverNow)}
        <span className="lg:hidden"> · {itemsText(order.itemCount)}</span>
      </span>
      <span className="hidden text-[15px] [grid-area:items] lg:block">{order.itemsSummary}</span>
      <b className="text-right [grid-area:total]">
        {formatMoney(order.totalMinor, order.currency)}
      </b>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 self-center [grid-area:status] lg:flex-col lg:items-center lg:self-start">
        <LabelBadge label={order.label} />
        {timeLeft && (
          <span className="text-sm font-semibold text-amber-fg">
            <span className="lg:hidden">· </span>
            {timeLeft} left
          </span>
        )}
      </span>
      <span className="flex justify-end [grid-area:action] lg:justify-center">
        <RowAction order={order} />
      </span>
    </li>
  );
}

export function OrdersPage() {
  const email = getSavedEmail();
  const query = useQuery({
    queryKey: ["orders", email],
    queryFn: () => fetchOrders(email),
    enabled: email !== "",
    refetchInterval: 2000, // statuses change without the customer doing anything
  });

  if (email === "") return <Navigate to="/" replace />;

  const heading = (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="flex flex-col gap-2 max-md:sr-only">
        <Eyebrow>Account</Eyebrow>
        <PageTitle>My orders</PageTitle>
      </div>
      <span className="text-[13px] text-slate md:text-sm">Orders for {getFirstName()}</span>
    </div>
  );

  if (query.isError) {
    return (
      <div className="flex w-full flex-col gap-6">
        {heading}
        <InfoBox tone="red" role="alert">
          {query.error.message}
        </InfoBox>
      </div>
    );
  }
  if (!query.data) {
    return (
      <div className="flex w-full flex-col gap-6">
        {heading}
        <p className="flex items-center gap-2 text-slate">
          <Spinner />
          Loading your orders…
        </p>
      </div>
    );
  }

  const { orders, serverNow } = query.data;
  return (
    <div className="flex w-full flex-col gap-4 md:gap-6">
      {heading}
      {orders.length === 0 ? (
        // Design 08 "No orders yet".
        <div className="flex max-w-md flex-col items-start gap-2.5 rounded-card border border-line bg-white p-5">
          <h2 className="m-0 text-[17px] font-bold">No orders yet</h2>
          <p className="m-0 text-sm leading-normal text-slate">
            Orders you create with {email} will appear here.
          </p>
          <Link to="/shop" className={buttonClass("primary", "small")}>
            Browse products
          </Link>
        </div>
      ) : (
        <div className="lg:rounded-card lg:border lg:border-line lg:bg-white">
          <div
            aria-hidden="true"
            className={`${ROW_GRID} border-b border-line px-6 py-4 text-xs font-semibold tracking-[1px] text-slate uppercase max-lg:hidden`}
          >
            <span className="[grid-area:ref]">Order</span>
            <span className="[grid-area:created]">Created</span>
            <span className="[grid-area:items]">Items</span>
            <span className="text-right [grid-area:total]">Total</span>
            <span className="text-center [grid-area:status]">Status</span>
            <span className="text-center [grid-area:action]">Action</span>
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0 lg:gap-0">
            {orders.map((order) => (
              <OrderRow key={order.id} order={order} serverNow={serverNow} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
