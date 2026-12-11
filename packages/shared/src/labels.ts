// F21, D-10: customer texts. Word for word from docs/for-ai/design/status-labels.md.
// One place, used by the server (API returns the label) and the web.

export type LabelColour = "amber" | "blue" | "green" | "red" | "grey";
export type Action = "pay" | "cancel" | "refund" | "try_again" | "new_order";

export interface LabelInput {
  paymentStatus: string; // order payment_status
  attemptStatus: string | null;
  refundStatus: string | null;
  refundReason: string | null; // customer_request | late_payment
  // Already formatted by the caller (formatMoney / clock), so labels stay pure.
  refundAmountText: string;
  timeLeftText: string; // "09:42"
  payBeforeText: string; // "14:52"
  // A08: processing and the bank is slower than BANK_SLOW_NOTICE_SECONDS: customer may cancel.
  bankSlow: boolean;
}

export interface OrderLabel {
  text: string;
  colour: LabelColour;
  message: string;
  actions: Action[];
}

// The demo payer's bank account. Shown by the fake bank (design 05/M6) and in refund texts.
// A real integration would get it from the bank; here it is one fixed demo value.
export const DEMO_PAYER_ACCOUNT = "Current ····4821";

function refundLabel(input: LabelInput): OrderLabel | null {
  const amount = input.refundAmountText;
  switch (input.refundStatus) {
    case "requested":
      return {
        text: "Refund requested",
        colour: "blue",
        message: `We have your refund request for ${amount}. It goes to ${DEMO_PAYER_ACCOUNT}.`,
        actions: [],
      };
    case "processing":
      return {
        text: "Refund being processed",
        colour: "blue",
        message: "Your refund is on its way. Usually within 2 working days.",
        actions: [],
      };
    case "refunded":
      return {
        text: "Refunded",
        colour: "green",
        message: `${amount} was sent back to your bank account.`,
        actions: [],
      };
    case "failed":
      return {
        text: "Refund failed",
        colour: "red",
        message:
          "We could not send your refund. Your money is safe. Our support team will email you within 1 working day.",
        actions: [],
      };
    default:
      return null;
  }
}

// The automatic refund of a late payment shows its own label while it is in progress.
function lateRefundLabel(input: LabelInput): OrderLabel | null {
  const inProgress = input.refundStatus === "requested" || input.refundStatus === "processing";
  if (input.refundReason !== "late_payment" || !inProgress) return null;
  const closedBy =
    input.paymentStatus === "cancelled"
      ? "you cancelled the order"
      : input.paymentStatus === "failed"
        ? "we marked it as failed"
        : "the order expired";
  return {
    text: "Paid late, refunding",
    colour: "blue",
    message: `Your payment arrived after ${closedBy}. We are sending the money back automatically.`,
    actions: ["new_order"],
  };
}

export function buildLabel(input: LabelInput): OrderLabel {
  const late = lateRefundLabel(input);
  if (late) return late;
  const refund = refundLabel(input);
  if (refund) return refund;

  switch (input.paymentStatus) {
    case "pending":
      return {
        text: "Awaiting payment",
        colour: "amber",
        message: `${input.timeLeftText} left. Pay before ${input.payBeforeText} to keep your items and coupon.`,
        actions: ["pay", "cancel"],
      };
    case "processing":
      return {
        text: "Payment processing",
        colour: "blue",
        message:
          "We are waiting for your bank. This can take a few minutes. You can close this page.",
        actions: input.bankSlow ? ["cancel"] : [],
      };
    case "paid":
      return {
        text: "Paid",
        colour: "green",
        message: "Thank you! Your payment is confirmed. A confirmation email is on its way.",
        actions: ["refund"],
      };
    case "cancelled":
      return {
        text: "Cancelled",
        colour: "grey",
        message: "No money was taken. Your items and coupon are free to use again.",
        actions: ["new_order"],
      };
    case "failed":
      return {
        text: "Payment failed",
        colour: "red",
        message:
          "Your bank did not approve the payment. No money was taken. Your items are released.",
        actions: ["try_again"],
      };
    case "expired":
      return {
        text: "Expired",
        colour: "grey",
        message: "The 10 minutes to pay ran out. No money was taken.",
        actions: ["new_order"],
      };
    default:
      throw new Error(`Unknown payment status: ${input.paymentStatus}`);
  }
}

// Small grey note shown next to the label when the confirmation email gave up.
export function emailNote(emailStatus: string | null): string | null {
  if (emailStatus !== "failed") return null;
  return "Your order is paid. We could not send the confirmation email; your order details are here.";
}

// A08: shown under the Cancel button while the bank is slow (status-labels.md, "Bank slow").
export const CANCEL_WHILE_PROCESSING_NOTE =
  "If your bank takes the money after you cancel, we send it back automatically.";

// A21: the bank opened in a new tab; the shop tab waits and updates by itself
// (status-labels.md, "Bank in a new tab").
export const BANK_TAB_TITLE = "Waiting for your bank";
export const BANK_TAB_NOTE =
  "The bank page opened in a new tab. Approve or decline the payment there, then come back here. This page updates by itself.";
export const BANK_TAB_REOPEN = "Open the bank page again";

// T39i, design 07 "Order history": one line per order event, newest first.
// Unknown event types are not shown. Dot colour: blue = refund, mint = money/email OK,
// red = something failed, grey = a plain step.
export type HistoryDot = "blue" | "mint" | "red" | "grey";

const HISTORY: Record<string, { text: string; dot: HistoryDot }> = {
  created: { text: "Order created", dot: "grey" },
  payment_started: { text: "Payment started", dot: "grey" },
  paid: { text: "Payment confirmed by bank", dot: "mint" },
  paid_late: { text: "Payment arrived after the order closed", dot: "blue" },
  failed: { text: "Payment failed", dot: "red" },
  cancelled: { text: "Order cancelled", dot: "grey" },
  expired: { text: "Time to pay ran out", dot: "grey" },
  email_sent: { text: "Confirmation email sent", dot: "mint" },
  email_failed: { text: "Confirmation email not sent", dot: "red" },
  refund_requested: { text: "Refund requested", dot: "blue" },
  refunded: { text: "Refunded", dot: "blue" },
  refund_failed: { text: "Refund failed", dot: "red" },
};

export function historyLine(eventType: string): { text: string; dot: HistoryDot } | null {
  return HISTORY[eventType] ?? null;
}

// T39i, design 08 (decision 3): a short title above the message of a closed or special order.
// Keyed by the label text from buildLabel. null = no title card (e.g. Awaiting payment, Paid).
const OUTCOME_TITLES: Record<string, string> = {
  Expired: "Time to pay ran out",
  "Payment failed": "Your bank didn't approve it",
  Cancelled: "Order cancelled",
  "Paid late, refunding": "Your payment came too late",
  Refunded: "Refund complete",
  "Refund failed": "We couldn't send your refund",
};

export function outcomeTitle(labelText: string): string | null {
  return OUTCOME_TITLES[labelText] ?? null;
}

// Design 08 "Paid, but no email": title above emailNote().
export const EMAIL_NOT_SENT_TITLE = "Paid, but no email";

// Design 08 "Something changed": title above the create-order error (stock or coupon changed).
export const CREATE_FAILED_TITLE = "Something changed";
