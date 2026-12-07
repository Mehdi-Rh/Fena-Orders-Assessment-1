import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import { cancelOrder, fetchProducts, type OrderDetail } from "../api.ts";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { buttonClass, Card, ClockIcon, Eyebrow, InfoBox, Spinner } from "../components/ui.tsx";
import { getSavedEmail } from "../session.ts";

// T39e: design 04 (Desktop-04-Countdown.png, M4). Shown on /orders/:id while the order can be paid.

// Seconds left from the SERVER deadline. The offset (server time - browser time) is measured
// when the order is fetched, so a wrong browser clock does not change the countdown.
function useSecondsLeft(deadlineIso: string, serverNowIso: string) {
  const [offsetMs, setOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    setOffsetMs(new Date(serverNowIso).getTime() - Date.now());
  }, [serverNowIso]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return Math.max(0, Math.ceil((new Date(deadlineIso).getTime() - (nowMs + offsetMs)) / 1000));
}

function clockText(seconds: number) {
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function BankIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="size-5"
    >
      <path d="M3 10h18L12 4z" />
      <path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />
    </svg>
  );
}

// "Ships later" comes from the product list (the order itself does not store it).
function useShipsLater(): Set<string> {
  const email = getSavedEmail();
  const products = useQuery({
    queryKey: ["products", email],
    queryFn: () => fetchProducts(email),
    enabled: email !== "",
  });
  return new Set(
    (products.data ?? []).filter((p) => p.availability === "Ships later").map((p) => p.id),
  );
}

function OrderSummary({ order }: { order: OrderDetail }) {
  const shipsLater = useShipsLater();
  return (
    <aside className="flex flex-col gap-3.5 rounded-card border border-line bg-white p-6 md:p-7">
      <h2 className="m-0 text-xl font-bold">Order summary</h2>
      {order.lines.map((line) => (
        <div key={line.productId} className="flex items-center justify-between gap-3 text-[15px]">
          <span className="flex flex-wrap items-center gap-2">
            {line.quantity} × {line.productName}
            {shipsLater.has(line.productId) && (
              <LabelBadge label={{ text: "Ships later", colour: "amber" }} />
            )}
          </span>
          <span>{formatMoney(line.lineTotalMinor, order.currency)}</span>
        </div>
      ))}
      <div className="border-t border-line" />
      {order.couponCode && order.discountDisplayMinor > 0 && (
        <div className="flex justify-between text-sm font-semibold text-mint-dark">
          <span>{order.couponCode} saved you</span>
          <span>{formatMoney(order.discountDisplayMinor, order.currency)}</span>
        </div>
      )}
      <div className="flex items-baseline justify-between">
        <b>Total</b>
        <b className="text-[26px]">{formatMoney(order.totalMinor, order.currency)}</b>
      </div>
      <div className="flex justify-between text-sm text-slate">
        <span>
          Includes VAT {order.vatRateBp / 100}% ({order.deliveryCountry})
        </span>
        <span>{formatMoney(order.vatMinor, order.currency)}</span>
      </div>
      <div className="rounded-input bg-surface px-3.5 py-3 text-sm leading-normal text-slate">
        Want to change something? Cancel this order. Your items and coupon are freed at once, and
        you can start a new order.
      </div>
    </aside>
  );
}

export function AwaitingPayment({ order, changes }: { order: OrderDetail; changes: string[] }) {
  const queryClient = useQueryClient();
  const secondsLeft = useSecondsLeft(order.paymentDeadlineAt, order.serverNow);
  const payBefore = order.label.message.match(/[Pp]ay before (\d\d:\d\d)/)?.[1];
  const total = formatMoney(order.totalMinor, order.currency);
  const cancel = useMutation({
    mutationFn: () => cancelOrder(order.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["order", order.id] }),
  });

  return (
    <div className="grid w-full grid-cols-1 items-start gap-6 md:grid-cols-[1.1fr_1fr] md:gap-7">
      <Card className="flex flex-col items-start gap-5.5 max-md:border-0 max-md:bg-transparent max-md:p-0 md:p-10">
        <div className="flex flex-wrap items-center gap-3">
          <Eyebrow>Step 2 of 3 · Pay</Eyebrow>
          <LabelBadge label={order.label} />
        </div>
        <div className="flex flex-col gap-2.5">
          <h1 className="m-0 text-[26px] leading-tight font-bold md:text-[34px]">
            Your order is created
          </h1>
          <p className="m-0 text-[15px] leading-relaxed text-slate md:text-base">
            Order <b className="text-navy">{order.reference}</b>. Pay now to confirm it. We hold
            your items and your coupon until the time runs out.
          </p>
        </div>

        {changes.map((message) => (
          <InfoBox key={message} tone="amber" role="status">
            {message}
          </InfoBox>
        ))}

        {/* Main.png note: role="timer"; screen readers are not told every second. */}
        <div
          role="timer"
          aria-live="off"
          className="flex w-full flex-wrap items-baseline gap-x-3.5 gap-y-1 rounded-2xl bg-amber-bg px-5.5 py-4.5 text-amber-fg"
        >
          <span className="self-center">
            <ClockIcon />
          </span>
          <b className="text-[28px]">{clockText(secondsLeft)} left</b>
          {payBefore && <span className="text-[15px] font-semibold">Pay before {payBefore}</span>}
        </div>
        <span className="sr-only" aria-live="polite">
          {Math.ceil(secondsLeft / 60)} minutes left to pay
        </span>
        <p className="m-0 text-sm leading-normal text-slate">
          If time runs out, the order expires and no money is taken.
        </p>

        {cancel.isError && (
          <InfoBox tone="red" role="alert">
            {cancel.error.message}
          </InfoBox>
        )}

        <Link
          to={`/orders/${order.id}/bank`}
          className={buttonClass("primary") + " min-h-14 w-full text-base"}
        >
          <BankIcon />
          Pay {total} with your bank
        </Link>
        <div className="flex w-full flex-col items-stretch gap-3 md:flex-row md:items-center md:justify-between">
          <span className="text-sm text-slate">
            You approve it in your bank. We never see your bank login.
          </span>
          <button
            type="button"
            onClick={() => cancel.mutate()}
            className={buttonClass("ghost", "small") + " flex-none"}
          >
            {cancel.isPending ? (
              <>
                <Spinner />
                Cancelling…
              </>
            ) : (
              "Cancel order"
            )}
          </button>
        </div>
      </Card>
      <OrderSummary order={order} />
    </div>
  );
}
