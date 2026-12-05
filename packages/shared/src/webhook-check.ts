// N14, D-06: does the bank message match the payment we made? Pure, so it is easy to unit test.
export interface ExpectedPayment {
  orderId: string;
  amountMinor: number;
  currency: string;
  bankPaymentId: string | null;
}

export interface BankMessage {
  orderId: string;
  amountMinor: number;
  currency: string;
  bankPaymentId: string;
}

export type MatchResult =
  { ok: true } | { ok: false; reason: "order" | "amount" | "currency" | "payment" };

export function checkWebhookMatch(expected: ExpectedPayment, message: BankMessage): MatchResult {
  if (message.orderId !== expected.orderId) return { ok: false, reason: "order" };
  if (message.amountMinor !== expected.amountMinor) return { ok: false, reason: "amount" };
  if (message.currency !== expected.currency) return { ok: false, reason: "currency" };
  // The bank id is saved a moment after the bank call, so it can still be empty on a very fast webhook.
  if (expected.bankPaymentId && message.bankPaymentId !== expected.bankPaymentId) {
    return { ok: false, reason: "payment" };
  }
  return { ok: true };
}
