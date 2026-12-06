import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { RefundSection } from "../components/RefundSection.tsx";
import { CANCEL_WHILE_PROCESSING_NOTE } from "@orders/shared/src/labels.ts";
import { cancelOrder, fetchOrder } from "../api.ts";

// Seconds left from the SERVER deadline. The offset (server time - browser time) is measured
// when the order is fetched, so a wrong browser clock does not change the countdown.
function useSecondsLeft(deadlineIso: string | undefined, serverNowIso: string | undefined) {
  const [offsetMs, setOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    if (serverNowIso) setOffsetMs(new Date(serverNowIso).getTime() - Date.now());
  }, [serverNowIso]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!deadlineIso) return 0;
  return Math.max(0, Math.ceil((new Date(deadlineIso).getTime() - (nowMs + offsetMs)) / 1000));
}

function clockText(seconds: number) {
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

// Plain words for the history list. Unknown types fall back to the raw name with spaces.
function eventText(type: string): string {
  const text = type.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function OrderPayPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  // Set by "Try again": price changes the customer must see before paying.
  const changes = (useLocation().state as { changes?: string[] } | null)?.changes ?? [];
  const orderQuery = useQuery({
    queryKey: ["order", id],
    queryFn: () => fetchOrder(id),
    refetchInterval: 2000, // the server decides when an order expires or is paid
  });
  const order = orderQuery.data;
  const secondsLeft = useSecondsLeft(order?.paymentDeadlineAt, order?.serverNow);

  const cancel = useMutation({
    mutationFn: () => cancelOrder(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["order", id] }),
  });

  if (orderQuery.isError) {
    return (
      <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
        {orderQuery.error.message}
      </p>
    );
  }
  if (!order) return <p className="text-slate">Loading your order…</p>;

  const canPay = order.actions.includes("pay");
  const canCancel = order.actions.includes("cancel");
  const payBefore = order.label.message.match(/[Pp]ay before (\d\d:\d\d)/)?.[1];

  return (
    <div className="flex w-full max-w-2xl flex-col gap-6">
      <div className="flex items-center gap-3">
        <h1 className="m-0 text-3xl font-bold">Order {order.reference}</h1>
        <LabelBadge label={order.label} />
      </div>

      {changes.map((message) => (
        <p
          key={message}
          role="status"
          className="m-0 rounded-card bg-amber-bg px-5 py-4 text-amber-fg"
        >
          {message}
        </p>
      ))}

      {canPay ? (
        <div
          role="timer"
          aria-live="polite"
          className="flex items-baseline gap-3 rounded-card bg-amber-bg px-5 py-4 text-amber-fg"
        >
          <b className="text-3xl tabular-nums">{clockText(secondsLeft)} left</b>
          {payBefore && <span className="font-semibold">Pay before {payBefore}</span>}
        </div>
      ) : (
        <p className="m-0">{order.label.message}</p>
      )}

      <ul className="m-0 flex list-none flex-col gap-3 rounded-card border border-line bg-white p-5">
        {order.lines.map((line) => (
          <li key={line.productId} className="flex justify-between gap-4">
            <span>
              {line.productName} × {line.quantity}
            </span>
            <span className="font-semibold">
              {formatMoney(line.lineTotalMinor, order.currency)}
            </span>
          </li>
        ))}
        {order.discountMinor > 0 && (
          <li className="flex justify-between text-slate">
            <span>Discount{order.couponCode ? ` (${order.couponCode})` : ""}</span>
            <span>−{formatMoney(order.discountMinor, order.currency)}</span>
          </li>
        )}
        <li className="flex justify-between text-sm text-slate">
          <span>
            Includes VAT {order.vatRateBp / 100}% ({order.deliveryCountry})
          </span>
          <span>{formatMoney(order.vatMinor, order.currency)}</span>
        </li>
        <li className="flex justify-between text-xl font-bold">
          <span>Total</span>
          <span>{formatMoney(order.totalMinor, order.currency)}</span>
        </li>
      </ul>

      {order.emailNote && (
        <p role="status" className="m-0 text-sm text-slate">
          {order.emailNote}
        </p>
      )}

      <RefundSection
        orderId={order.id}
        canRefund={order.actions.includes("refund")}
        refundStatus={order.refundStatus}
        totalMinor={order.totalMinor}
        currency={order.currency}
      />

      <section aria-label="Order history" className="flex flex-col gap-2">
        <h2 className="m-0 text-xl font-bold">History</h2>
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-slate">
          {order.events.map((event, index) => (
            <li key={index} data-testid="order-event">
              {eventText(event.type)} · {new Date(event.createdAt).toLocaleString("en-GB")}
            </li>
          ))}
        </ul>
      </section>

      {cancel.isError && (
        <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
          {cancel.error.message}
        </p>
      )}

      {canPay && (
        <Link
          to={`/orders/${order.id}/bank`}
          className="flex min-h-14 items-center justify-center rounded-full bg-mint px-6 text-base font-semibold text-navy no-underline"
        >
          Pay {formatMoney(order.totalMinor, order.currency)} with your bank
        </Link>
      )}
      {canCancel && (
        <button
          type="button"
          onClick={() => cancel.mutate()}
          className="min-h-11 cursor-pointer self-start rounded-full border-[1.5px] border-navy bg-white px-5 font-semibold text-navy"
        >
          {cancel.isPending ? "Cancelling…" : "Cancel order"}
        </button>
      )}
      {canCancel && order.paymentStatus === "processing" && (
        <p className="m-0 text-sm text-slate">{CANCEL_WHILE_PROCESSING_NOTE}</p>
      )}
      {order.actions.includes("new_order") && (
        <Link to="/shop" className="font-semibold text-navy">
          Start a new order
        </Link>
      )}
    </div>
  );
}
