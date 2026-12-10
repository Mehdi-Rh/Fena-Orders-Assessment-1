import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  BANK_TAB_NOTE,
  BANK_TAB_REOPEN,
  BANK_TAB_TITLE,
  CANCEL_WHILE_PROCESSING_NOTE,
} from "@orders/shared/src/labels.ts";
import { formatMoney } from "@orders/shared/src/money.ts";
import { cancelOrder, fetchOrder, tryAgain } from "../api.ts";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { buttonClass, InfoBox, Spinner, type InfoTone } from "../components/ui.tsx";
import type { BankTabState } from "./ChooseBankPage.tsx";

// T39g: design 05b (Desktop-05b-Processing.png, M7). The right column of the PNG is a design note:
// its two states (slow bank, bank answered) are built here, the note box is not.
const OUTCOME_TONES: Record<string, InfoTone> = {
  green: "green",
  red: "red",
  blue: "blue",
  amber: "amber",
  grey: "grey",
};

// How long we wait before showing the "taking longer" text (status-labels.md, "Bank slow").
// Vite env so the E2E run can use a few seconds instead of 2 minutes.
const SLOW_AFTER_SECONDS = Number(import.meta.env.VITE_BANK_SLOW_NOTICE_SECONDS ?? 120);
// status-labels.md "Bank slow": the first sentence is the title, the rest the text (design 05b).
const SLOW_TITLE = "Your bank is taking longer than usual";
const SLOW_TEXT =
  "You don't need to do anything. If your bank has not answered within 15 minutes, we ask it for the result and update your order. You will never be charged twice.";

export function PaymentReturnPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // A21: set when the bank opened in a new tab and this tab stayed in the shop.
  const bankTabUrl = (useLocation().state as Partial<BankTabState> | null)?.bankTabUrl;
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

  // A08: the server offers "cancel" once the bank is slow; a late payment is refunded automatically.
  const cancel = useMutation({
    mutationFn: () => cancelOrder(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["order", id] }),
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
  if (!order) {
    return (
      <p className="flex items-center gap-2 text-slate">
        <Spinner />
        Checking your payment…
      </p>
    );
  }

  const isProcessing = order.paymentStatus === "processing";
  const canCancel = order.actions.includes("cancel");
  // The server's slow rule counts from Pay; the page counts from when it opened. Either one shows it.
  const showSlow = isProcessing && (secondsWaiting >= SLOW_AFTER_SECONDS || canCancel);
  const total = formatMoney(order.totalMinor, order.currency);
  const bankInOtherTab = isProcessing && bankTabUrl !== undefined;

  return (
    <div className="flex w-full max-w-125 flex-col items-center gap-4.5 rounded-card border border-line bg-white p-5 text-center md:my-auto md:p-10">
      {isProcessing && (
        <div
          aria-hidden="true"
          className="size-16 animate-spin rounded-full border-6 border-blue-bg border-t-blue-fg"
        />
      )}
      <LabelBadge label={order.label} />

      {isProcessing && !showSlow && (
        <>
          <h1 className="m-0 text-[26px] leading-tight font-bold">
            {bankInOtherTab ? BANK_TAB_TITLE : "Welcome back. Waiting for your bank"}
          </h1>
          <p className="m-0 text-[15px] leading-relaxed text-slate">
            Your bank is confirming <b className="text-navy">{total}</b> for order{" "}
            <b className="text-navy">{order.reference}</b>. This usually takes a few seconds.
          </p>
        </>
      )}
      {showSlow && (
        <>
          <h1 className="m-0 text-[26px] leading-tight font-bold">{SLOW_TITLE}</h1>
          <p role="status" className="m-0 text-[15px] leading-relaxed text-slate">
            {SLOW_TEXT}
          </p>
        </>
      )}
      {bankInOtherTab && (
        <div className="flex w-full flex-col gap-2 text-left">
          <InfoBox tone="blue" role="status">
            {BANK_TAB_NOTE}
          </InfoBox>
          {/* For a customer who closed the bank tab by mistake. */}
          <a
            href={bankTabUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass("ghost") + " w-full"}
          >
            {BANK_TAB_REOPEN}
          </a>
        </div>
      )}
      {isProcessing && !bankInOtherTab && (
        <div className="w-full text-left">
          <InfoBox tone="grey">
            You can close this page. We will update your order and email you when the bank answers.
            Please don't pay again.
          </InfoBox>
        </div>
      )}
      {canCancel && (
        <div className="flex w-full flex-col gap-2">
          <button
            type="button"
            onClick={() => cancel.mutate()}
            className={buttonClass("ghost") + " w-full"}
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
          <p className="m-0 text-sm text-slate">{CANCEL_WHILE_PROCESSING_NOTE}</p>
        </div>
      )}

      {/* The bank answered (or the order closed): the status word is the heading. */}
      {!isProcessing && (
        <>
          <h1 className="m-0 text-[26px] leading-tight font-bold">{order.label.text}</h1>
          <div className="w-full text-left">
            <InfoBox tone={OUTCOME_TONES[order.label.colour] ?? "grey"} role="status">
              <b>{order.label.text}.</b> {order.label.message}
            </InfoBox>
          </div>
        </>
      )}

      {cancel.isError && (
        <InfoBox tone="red" role="alert">
          {cancel.error.message}
        </InfoBox>
      )}
      {retry.isError && (
        <InfoBox tone="red" role="alert">
          {retry.error.message}
        </InfoBox>
      )}
      {order.actions.includes("try_again") && (
        <button
          type="button"
          onClick={() => retry.mutate()}
          className={buttonClass("primary") + " w-full"}
        >
          {retry.isPending ? (
            <>
              <Spinner />
              Creating a new order…
            </>
          ) : (
            "Try again"
          )}
        </button>
      )}
      {order.actions.includes("new_order") && (
        <Link to="/shop" className={buttonClass("primary") + " w-full"}>
          Start a new order
        </Link>
      )}
      <Link to={`/orders/${order.id}`} className={buttonClass("ghost") + " w-full"}>
        View order
      </Link>
    </div>
  );
}
