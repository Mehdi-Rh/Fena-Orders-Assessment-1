import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { fetchOrder, tryAgain } from "../api.ts";

// How long we wait before showing the "taking longer" text (status-labels.md, "Bank slow").
// Vite env so the E2E run can use a few seconds instead of 2 minutes.
const SLOW_AFTER_SECONDS = Number(import.meta.env.VITE_BANK_SLOW_NOTICE_SECONDS ?? 120);
const SLOW_TEXT =
  "Your bank is taking longer than usual. You don't need to do anything. If your bank has not answered within 15 minutes, we ask it for the result and update your order. You will never be charged twice.";

export function PaymentReturnPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [secondsWaiting, setSecondsWaiting] = useState(0);
  const orderQuery = useQuery({
    queryKey: ["order", id],
    queryFn: () => fetchOrder(id),
    refetchInterval: 2000, // the webhook may arrive after the customer is back
  });
  const retry = useMutation({
    mutationFn: () => tryAgain(id),
    onSuccess: (created) =>
      navigate(`/orders/${created.id}`, {
        state: { changes: created.changes.map((c) => c.message) },
      }),
  });

  useEffect(() => {
    const timer = setInterval(() => setSecondsWaiting((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  if (orderQuery.isError) {
    return (
      <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
        {orderQuery.error.message}
      </p>
    );
  }
  const order = orderQuery.data;
  if (!order) return <p className="text-slate">Checking your payment…</p>;

  const isProcessing = order.label.text === "Payment processing";
  const showSlow = isProcessing && secondsWaiting >= SLOW_AFTER_SECONDS;

  return (
    <div className="flex w-full max-w-xl flex-col gap-5">
      <h1 className="m-0 text-3xl font-bold">{order.label.text}</h1>
      <p className="m-0">{order.label.message}</p>
      {showSlow && (
        <p role="status" className="rounded-card bg-amber-bg px-5 py-4 text-amber-fg">
          {SLOW_TEXT}
        </p>
      )}
      {retry.isError && (
        <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
          {retry.error.message}
        </p>
      )}
      {order.actions.includes("try_again") && (
        <button
          type="button"
          onClick={() => retry.mutate()}
          className="min-h-14 cursor-pointer self-start rounded-full bg-mint px-6 text-base font-semibold text-navy"
        >
          {retry.isPending ? "Creating a new order…" : "Try again"}
        </button>
      )}
      {order.actions.includes("new_order") && (
        <Link to="/shop" className="font-semibold text-navy">
          Start a new order
        </Link>
      )}
      <Link to={`/orders/${order.id}`} className="flex min-h-11 items-center font-semibold text-navy">
        View order {order.reference}
      </Link>
    </div>
  );
}
