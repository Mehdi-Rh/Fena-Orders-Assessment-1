import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import {
  CANCEL_WHILE_PROCESSING_NOTE,
  EMAIL_NOT_SENT_TITLE,
  historyLine,
  outcomeTitle,
  type HistoryDot,
} from "@orders/shared/src/labels.ts";
import { cancelOrder, tryAgain, type OrderDetail as Order } from "../api.ts";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { RefundProgress, RefundRequest } from "../components/RefundSection.tsx";
import { buttonClass, Card, InfoBox, Spinner, type InfoTone } from "../components/ui.tsx";
import { createdText } from "../dates.ts";

// T39i: design 07 (Desktop-07-Detail.png, M9) for every order that can no longer be paid.
// Outcome cards and the refund confirm come from design 08.

const DOT_COLOURS: Record<HistoryDot, string> = {
  blue: "bg-blue-fg",
  mint: "bg-mint",
  red: "bg-red-fg",
  grey: "bg-line-strong",
};

const MESSAGE_TONES: Record<string, InfoTone> = {
  green: "green",
  blue: "blue",
  amber: "amber",
  red: "red",
  grey: "grey",
};

// "Today, 09:30" -> "today, 09:30" when it follows a word ("Requested today, 09:30").
const inSentence = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

// The time of the newest event of one of these types, or null.
function eventTime(order: Order, ...types: string[]): string | null {
  const found = order.events.filter((e) => types.includes(e.type)).at(-1);
  return found ? found.createdAt : null;
}

function History({ order }: { order: Order }) {
  const lines = [...order.events]
    .reverse() // newest first
    .map((event) => ({ event, line: historyLine(event.type) }))
    .filter((item) => item.line !== null);
  return (
    <section aria-label="Order history" className="flex flex-col gap-3.5">
      <h2 className="m-0 text-[17px] font-bold">Order history</h2>
      <ol className="m-0 flex list-none flex-col p-0">
        {lines.map(({ event, line }, index) => (
          <li key={index} data-testid="order-event" className="flex gap-3 text-[13.5px]">
            <span className="flex flex-col items-center">
              <span
                aria-hidden="true"
                className={`mt-1 size-2.5 flex-none rounded-full ${DOT_COLOURS[line!.dot]}`}
              />
              {index < lines.length - 1 && <span className="w-0.5 flex-1 bg-line" />}
            </span>
            <span className="pb-3">
              <b>{line!.text}</b>
              <br />
              <span className="text-slate">
                {createdText(event.createdAt, order.serverNow, true)}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PaymentFacts({ order }: { order: Order }) {
  const paidAt = eventTime(order, "paid", "paid_late");
  if (!paidAt) return null;
  const emailSentAt = eventTime(order, "email_sent");
  const when = (iso: string) => createdText(iso, order.serverNow, true);
  return (
    <Card className="flex flex-col gap-2.5 p-5 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <span className="text-slate">Original payment</span>
        <span>
          <b>{formatMoney(order.totalMinor, order.currency)}</b> paid {inSentence(when(paidAt))}
        </span>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <span className="text-slate">Confirmation email</span>
        {emailSentAt ? (
          <span className="font-semibold text-mint-dark">Sent {inSentence(when(emailSentAt))}</span>
        ) : (
          <span className="font-semibold text-grey-fg">
            {order.emailNote ? "Not sent" : "Sending…"}
          </span>
        )}
      </div>
    </Card>
  );
}

function Lines({ order }: { order: Order }) {
  const paid = eventTime(order, "paid", "paid_late") !== null;
  return (
    <div className="rounded-card border border-line bg-white px-6 py-2 text-sm">
      {order.lines.map((line) => (
        <div
          key={line.productId}
          className="flex justify-between gap-4 border-b border-line py-3.5"
        >
          <span>
            {line.quantity} × {line.productName}
          </span>
          <span>{formatMoney(line.lineTotalMinor, order.currency)}</span>
        </div>
      ))}
      {order.couponCode && order.discountDisplayMinor > 0 && (
        <div className="flex justify-between gap-4 border-b border-line py-3.5 font-semibold text-mint-dark">
          <span>{order.couponCode} saved you</span>
          <span>{formatMoney(order.discountDisplayMinor, order.currency)}</span>
        </div>
      )}
      <div className="flex justify-between gap-4 border-b border-line py-3.5 text-slate">
        {/* Design rule 2c: prices include VAT, so VAT is shown as "includes", never added on top. */}
        <span>
          Includes VAT {order.vatRateBp / 100}% ({order.deliveryCountry})
        </span>
        <span>{formatMoney(order.vatMinor, order.currency)}</span>
      </div>
      <div className="flex items-baseline justify-between gap-4 py-3.5">
        <b className="text-base">{paid ? "Total paid" : "Total"}</b>
        <b className="text-lg">{formatMoney(order.totalMinor, order.currency)}</b>
      </div>
    </div>
  );
}

// The status message, with a design 08 title for closed orders, and the next step.
function StatusCard({ order }: { order: Order }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const title = outcomeTitle(order.label.text);
  const retry = useMutation({
    mutationFn: () => tryAgain(order.id),
    onSuccess: (created) =>
      navigate(`/orders/${created.id}`, {
        state: { changes: created.changes.map((c) => c.message) },
      }),
  });
  const cancel = useMutation({
    mutationFn: () => cancelOrder(order.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["order", order.id] }),
  });
  const lateRefund = order.label.text === "Paid late, refunding";

  const actions = (
    <>
      {order.actions.includes("try_again") && (
        <button
          type="button"
          onClick={() => retry.mutate()}
          className={buttonClass("primary", "small") + " self-start"}
        >
          {retry.isPending && <Spinner />}
          Try again
        </button>
      )}
      {order.actions.includes("new_order") && (
        <Link
          to="/shop"
          className={buttonClass(lateRefund ? "ghost" : "primary", "small") + " self-start"}
        >
          Start a new order
        </Link>
      )}
      {order.actions.includes("cancel") && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => cancel.mutate()}
            className={buttonClass("ghost", "small") + " self-start"}
          >
            {cancel.isPending && <Spinner />}
            Cancel order
          </button>
          <span className="text-sm text-slate">{CANCEL_WHILE_PROCESSING_NOTE}</span>
        </div>
      )}
      {retry.isError && (
        <InfoBox tone="red" role="alert">
          {retry.error.message}
        </InfoBox>
      )}
      {cancel.isError && (
        <InfoBox tone="red" role="alert">
          {cancel.error.message}
        </InfoBox>
      )}
    </>
  );

  if (title) {
    return (
      <Card className="flex flex-col gap-2.5 p-5">
        <h2 className="m-0 text-[17px] font-bold">{title}</h2>
        <p className="m-0 text-sm leading-normal text-slate">{order.label.message}</p>
        {actions}
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {/* "Paid, but no email" (08) replaces the paid message, which says an email is on its way. */}
      {!order.emailNote && (
        <InfoBox tone={MESSAGE_TONES[order.label.colour] ?? "grey"} role="status">
          {order.label.message}
        </InfoBox>
      )}
      {order.emailNote && (
        <Card className="flex flex-col gap-2 p-5">
          <h2 className="m-0 text-[17px] font-bold">{EMAIL_NOT_SENT_TITLE}</h2>
          <p role="status" className="m-0 text-sm leading-normal text-slate">
            {order.emailNote}
          </p>
        </Card>
      )}
      {actions}
    </div>
  );
}

export function OrderDetail({ order }: { order: Order }) {
  const requestedAt = eventTime(order, "refund_requested");
  return (
    <div className="grid w-full grid-cols-1 items-start gap-6 md:grid-cols-[1.35fr_1fr]">
      <section className="flex flex-col gap-5">
        <Link
          to="/orders"
          className="flex min-h-11 w-fit items-center text-sm font-semibold text-slate no-underline max-md:hidden"
        >
          ← My orders
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-[26px] font-bold md:text-[30px]">Order {order.reference}</h1>
            <span className="text-sm text-slate">
              Created {inSentence(createdText(order.createdAt, order.serverNow, true))} · Delivery
              to {order.deliveryCountry}
            </span>
          </div>
          <LabelBadge label={order.label} />
        </div>

        {order.refundStatus && (
          <RefundProgress
            status={order.refundStatus}
            amountMinor={order.totalMinor}
            currency={order.currency}
            requestedText={
              requestedAt ? inSentence(createdText(requestedAt, order.serverNow, true)) : null
            }
          />
        )}
        <StatusCard order={order} />
        <Lines order={order} />
        {order.actions.includes("refund") && (
          <RefundRequest
            orderId={order.id}
            totalMinor={order.totalMinor}
            currency={order.currency}
          />
        )}
      </section>

      <aside className="flex flex-col gap-4 md:mt-[94px]">
        <PaymentFacts order={order} />
        <Card className="p-5.5">
          <History order={order} />
        </Card>
      </aside>
    </div>
  );
}
