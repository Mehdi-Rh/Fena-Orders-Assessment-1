import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatMoney } from "@orders/shared/src/money.ts";
import { requestRefund } from "../api.ts";

type Props = {
  orderId: string;
  canRefund: boolean;
  refundStatus: string | null;
  totalMinor: number;
  currency: string;
};

// Steps shown in the timeline. A failed refund never shows "Refunded" (D-05).
const STEPS = [
  { key: "requested", text: "Refund requested" },
  { key: "processing", text: "Refund being processed" },
  { key: "refunded", text: "Refunded" },
];

function Timeline({ status }: { status: string }) {
  const reached = status === "failed" ? 1 : STEPS.findIndex((step) => step.key === status);
  return (
    <ol aria-label="Refund progress" className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
      {STEPS.map((step, index) => {
        const last = status === "failed" && index === 2;
        if (last) {
          return (
            <li key="failed" className="font-semibold text-red-fg">
              Refund failed
            </li>
          );
        }
        return (
          <li key={step.key} className={index <= reached ? "font-semibold" : "text-slate"}>
            {index <= reached ? "✓ " : "○ "}
            {step.text}
          </li>
        );
      })}
    </ol>
  );
}

export function RefundSection({ orderId, canRefund, refundStatus, totalMinor, currency }: Props) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const refund = useMutation({
    mutationFn: () => requestRefund(orderId),
    onSuccess: () => {
      setConfirming(false);
      return queryClient.invalidateQueries({ queryKey: ["order", orderId] });
    },
  });

  if (refundStatus) {
    return (
      <section aria-label="Refund" className="flex flex-col gap-2">
        <h2 className="m-0 text-xl font-bold">Refund</h2>
        <Timeline status={refundStatus} />
        {refundStatus === "failed" && (
          <p className="m-0 text-sm">
            Your money is safe. Our support team will email you within 1 working day.
          </p>
        )}
      </section>
    );
  }
  if (!canRefund) return null;

  return (
    <section aria-label="Refund" className="flex flex-col gap-3">
      {confirming ? (
        <>
          <p className="m-0">
            We will send {formatMoney(totalMinor, currency)} back to the account you paid from. You
            can only refund an order once.
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => refund.mutate()}
              className="min-h-11 cursor-pointer rounded-full bg-navy px-5 font-semibold text-white"
            >
              {refund.isPending ? "Requesting…" : "Confirm refund"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="min-h-11 cursor-pointer rounded-full border-[1.5px] border-navy bg-white px-5 font-semibold text-navy"
            >
              Keep my order
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="min-h-11 cursor-pointer self-start rounded-full border-[1.5px] border-navy bg-white px-5 font-semibold text-navy"
        >
          Request refund
        </button>
      )}
      {refund.isError && (
        <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
          {refund.error.message}
        </p>
      )}
    </section>
  );
}
