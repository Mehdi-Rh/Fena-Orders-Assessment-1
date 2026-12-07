import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatMoney } from "@orders/shared/src/money.ts";
import { DEMO_PAYER_ACCOUNT } from "@orders/shared/src/labels.ts";
import { requestRefund } from "../api.ts";
import { buttonClass, Card, InfoBox, Spinner } from "./ui.tsx";

// T39i: design 07 (refund card with a 3-step bar) and design 08 ("Request a full refund?").

// How full each bar is (0, 50 or 100%) for each refund status. A failed refund never reaches
// "Refunded" (D-05): its last step turns red instead.
const FILL: Record<string, [number, number, number]> = {
  requested: [100, 0, 0],
  processing: [100, 50, 0],
  refunded: [100, 100, 100],
  failed: [100, 100, 0],
};

function Step({
  fill,
  title,
  text,
  failed,
}: {
  fill: number;
  title: string;
  text: string;
  failed?: boolean;
}) {
  return (
    <li className="flex flex-col gap-2">
      <div className="h-1.5 overflow-hidden rounded-full bg-line">
        <div
          className={`h-full rounded-full ${failed ? "bg-red-fg" : "bg-mint"}`}
          style={{ width: failed ? "100%" : `${fill}%` }}
        />
      </div>
      <b className={`text-[13px] ${failed ? "text-red-fg" : fill === 0 ? "text-slate" : ""}`}>
        {title}
      </b>
      <span className="text-xs text-slate">{text}</span>
    </li>
  );
}

export function RefundProgress({
  status,
  amountMinor,
  currency,
  requestedText,
}: {
  status: string;
  amountMinor: number;
  currency: string;
  requestedText: string | null; // "Today, 09:30"
}) {
  const [one, two, three] = FILL[status] ?? [0, 0, 0];
  const failed = status === "failed";
  return (
    <Card className="flex flex-col gap-4.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-lg font-bold">Refund of {formatMoney(amountMinor, currency)}</h2>
        {requestedText && <span className="text-sm text-slate">Requested {requestedText}</span>}
      </div>
      <ol aria-label="Refund progress" className="m-0 grid list-none grid-cols-3 gap-2 p-0">
        <Step
          fill={one}
          title="Requested"
          text={requestedText ? requestedText.charAt(0).toUpperCase() + requestedText.slice(1) : ""}
        />
        <Step fill={two} title="Processing" text="Sending to your bank" />
        {failed ? (
          <Step fill={0} title="Refund failed" text="Our support team will email you" failed />
        ) : (
          <Step fill={three} title="Refunded" text="Money back in your account" />
        )}
      </ol>
      <div className="flex flex-wrap justify-between gap-2 rounded-input bg-surface px-3.5 py-3 text-sm">
        <span>
          <span className="text-slate">To</span> <b>{DEMO_PAYER_ACCOUNT}</b> (the account you paid
          from)
        </span>
        <span className="text-slate">Usually within 2 working days</span>
      </div>
    </Card>
  );
}

// "Request refund" (red text button), then the confirm card from design 08.
export function RefundRequest({
  orderId,
  totalMinor,
  currency,
}: {
  orderId: string;
  totalMinor: number;
  currency: string;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const refund = useMutation({
    mutationFn: () => requestRefund(orderId),
    onSuccess: () => {
      setConfirming(false);
      return queryClient.invalidateQueries({ queryKey: ["order", orderId] });
    },
  });

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={buttonClass("danger", "small") + " self-start"}
      >
        Request refund
      </button>
    );
  }
  return (
    <section
      aria-label="Refund"
      className="flex flex-col gap-2.5 rounded-card border-2 border-navy bg-white p-5 shadow-[0_12px_32px_rgba(19,39,63,.12)]"
    >
      <h2 className="m-0 text-[17px] font-bold">Request a full refund?</h2>
      <p className="m-0 text-sm leading-normal text-slate">
        We will send <b className="text-navy">{formatMoney(totalMinor, currency)}</b> back to the
        account you paid from. You can only refund an order once.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => refund.mutate()}
          className={buttonClass("danger", "small")}
        >
          {refund.isPending && <Spinner />}
          Yes, refund
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className={buttonClass("ghost", "small")}
        >
          Keep order
        </button>
      </div>
      {refund.isError && (
        <InfoBox tone="red" role="alert">
          {refund.error.message}
        </InfoBox>
      )}
    </section>
  );
}
