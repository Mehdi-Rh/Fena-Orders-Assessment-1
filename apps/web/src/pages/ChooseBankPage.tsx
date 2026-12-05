import { useMutation } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { payOrder } from "../api.ts";

export function ChooseBankPage() {
  const { id = "" } = useParams();
  const pay = useMutation({
    mutationFn: () => payOrder(id),
    onSuccess: (result) => {
      // The bank page is on another origin, so this is a full page redirect.
      if (result.authoriseUrl) window.location.assign(result.authoriseUrl);
    },
  });
  const inProgressMessage =
    pay.data && !pay.data.authoriseUrl
      ? (pay.data.message ?? "Your payment is already in progress.")
      : null;

  return (
    <div className="flex w-full max-w-xl flex-col gap-5">
      <p className="m-0 text-xs font-semibold uppercase tracking-widest">
        Step 3 of 3 · Approve in your bank
      </p>
      <h1 className="m-0 text-3xl font-bold">Choose your bank</h1>
      <p className="m-0 text-slate">
        You will go to your bank to approve the payment. Your 10-minute timer stops while your bank
        works on it.
      </p>

      <button
        type="button"
        onClick={() => pay.mutate()}
        className="flex min-h-14 cursor-pointer items-center gap-4 rounded-card border-2 border-mint bg-white px-5 py-4 text-left text-base font-semibold text-navy"
      >
        <span className="h-10 w-10 flex-none rounded-full bg-[#2B2F36]" />
        <span className="flex-1">
          {pay.isPending ? "Opening Demo Bank…" : "Demo Bank"}
          <br />
          <span className="text-sm font-medium text-slate">Simulated bank for this demo</span>
        </span>
      </button>

      <div className="rounded-card border border-line bg-white px-5 py-4 text-sm text-slate">
        Other banks appear here in a real integration.
      </div>

      {/* Desktop only: a real integration would show a scannable code here. */}
      <div className="hidden items-center gap-4 rounded-card border border-line bg-white px-5 py-4 md:flex">
        <div
          role="img"
          aria-label="QR code placeholder"
          className="h-[76px] w-[76px] flex-none rounded-md border-4 border-white outline outline-1 outline-line"
          style={{
            background: "repeating-conic-gradient(#13273F 0 25%, #fff 0 50%) 0 0 / 12px 12px",
          }}
        />
        <span className="text-sm">
          <b>On a computer?</b>
          <br />
          <span className="text-slate">Scan with your phone to approve in your bank app.</span>
        </span>
      </div>

      {(pay.isError || inProgressMessage) && (
        <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
          {pay.isError ? pay.error.message : inProgressMessage}
        </p>
      )}
    </div>
  );
}
