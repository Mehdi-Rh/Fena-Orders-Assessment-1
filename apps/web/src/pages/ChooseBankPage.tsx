import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { payOrder } from "../api.ts";
import { goToBankInThisTab, openEmptyTab } from "../bankTab.ts";
import { Eyebrow, InfoBox, Spinner } from "../components/ui.tsx";

// T39f: design 05 left half (Desktop-05-Bank.png, M5).

// What the payment return page gets when the bank opened in a new tab (A21).
export type BankTabState = { bankTabUrl: string };

export function ChooseBankPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  // The empty tab opened during the click (null if the browser blocked it). See bankTab.ts.
  const bankTab = useRef<Window | null>(null);
  const pay = useMutation({
    mutationFn: () => payOrder(id),
    onSuccess: (result) => {
      const tab = bankTab.current;
      bankTab.current = null;
      // No bank link (payment already in progress): close the empty tab, show the message here.
      if (!result.authoriseUrl) {
        tab?.close();
        return;
      }
      // Tab blocked, or closed by the customer before the server answered: use this tab.
      if (!tab || tab.closed) {
        goToBankInThisTab(result.authoriseUrl);
        return;
      }
      tab.location.href = result.authoriseUrl;
      const state: BankTabState = { bankTabUrl: result.authoriseUrl };
      navigate(`/orders/${id}/return`, { state });
    },
    onError: () => {
      // The error is shown on this page; the empty tab is not needed.
      bankTab.current?.close();
      bankTab.current = null;
    },
  });

  function startPayment() {
    // A second click while waiting would open a second empty tab.
    if (pay.isPending) return;
    bankTab.current = openEmptyTab();
    pay.mutate();
  }
  const inProgressMessage =
    pay.data && !pay.data.authoriseUrl
      ? (pay.data.message ?? "Your payment is already in progress.")
      : null;

  return (
    <div className="flex w-full max-w-140 flex-col gap-4.5 self-start">
      <Eyebrow>Step 3 of 3 · Approve in your bank</Eyebrow>
      <h1 className="m-0 text-[28px] font-bold max-md:sr-only">Choose your bank</h1>
      <p className="m-0 text-[15px] leading-[1.55] text-slate">
        You will go to your bank to approve the payment. Your 10-minute timer stops while your bank
        works on it.
      </p>

      <button
        type="button"
        onClick={startPayment}
        className="flex min-h-14 cursor-pointer items-center gap-3.5 rounded-2xl border-2 border-mint bg-white px-4.5 py-4 text-left text-base font-semibold text-navy"
      >
        <span className="size-10 flex-none rounded-full bg-[#2B2F36]" />
        <span className="flex-1">
          {pay.isPending ? "Opening Demo Bank…" : "Demo Bank"}
          <br />
          <span className="text-[13px] font-medium text-slate">Simulated bank for this demo</span>
        </span>
        {pay.isPending ? (
          <Spinner />
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="size-5"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        )}
      </button>

      <div className="flex items-center gap-3.5 rounded-2xl border border-line bg-white px-4.5 py-4 text-sm text-slate">
        <span className="size-10 flex-none rounded-full bg-grey-bg" />
        Other banks appear here in a real integration.
      </div>

      {/* Desktop only: a real integration would show a scannable code here. */}
      <div className="hidden items-center gap-4 rounded-2xl border border-line bg-white px-4.5 py-4 md:flex">
        <div
          role="img"
          aria-label="QR code placeholder"
          className="h-[76px] w-[76px] flex-none rounded-md border-4 border-white outline outline-1 outline-line"
          style={{
            background: "repeating-conic-gradient(#13273F 0 25%, #fff 0 50%) 0 0 / 12px 12px",
          }}
        />
        <span className="text-sm leading-normal">
          <b>On a computer?</b>
          <br />
          <span className="text-slate">Scan with your phone to approve in your bank app.</span>
        </span>
      </div>

      {(pay.isError || inProgressMessage) && (
        <InfoBox tone={pay.isError ? "red" : "blue"} role="alert">
          {pay.isError ? pay.error.message : inProgressMessage}
        </InfoBox>
      )}
    </div>
  );
}
