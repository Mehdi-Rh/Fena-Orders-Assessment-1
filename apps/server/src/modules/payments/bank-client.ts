import { z } from "zod";
import type { Config } from "../../config.js";

// The API only talks to the bank through this small interface, so tests can plug in the
// fake bank app in-process and later tasks (status check, refunds) add methods here.
export interface CreatePaymentInput {
  amount: number;
  currency: string;
  reference: string;
  orderId: string;
  callbackUrl: string;
  returnUrl: string;
  // Review item 3: our attempt id. If our call times out and we never see the answer, a resend
  // with the same key gets the same bank payment, never a second one.
  idempotencyKey: string;
}

export interface BankClient {
  createPayment(input: CreatePaymentInput): Promise<{ bankPaymentId: string }>;
  // Timer 2 status check: the bank's own status (e.g. "completed") and the amount it holds,
  // so the sweep can check the amount like the webhook does.
  getPaymentStatus(bankPaymentId: string): Promise<BankPaymentStatus>;
  // F18: asks the bank to send the money back. Throws when the bank does not answer ok.
  refund(input: RefundInput): Promise<void>;
}

export interface BankPaymentStatus {
  status: string;
  amountMinor: number;
  currency: string;
}

export interface RefundInput {
  bankPaymentId: string;
  amountMinor: number;
  currency: string;
  refundId: string;
}

const createPaymentResponse = z.object({ bankPaymentId: z.string().min(1) });

const statusResponse = z.object({
  status: z.string(),
  amountMinor: z.number().int(),
  currency: z.string(),
});

// Real client: plain HTTP to BANK_URL. A timeout stops a silent bank from hanging the request.
export function createHttpBankClient(config: Config): BankClient {
  return {
    async createPayment({ idempotencyKey, ...body }) {
      const res = await fetch(`${config.BANK_URL}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`bank answered ${res.status}`);
      return createPaymentResponse.parse(await res.json());
    },
    async getPaymentStatus(bankPaymentId) {
      const res = await fetch(`${config.BANK_URL}/payments/${encodeURIComponent(bankPaymentId)}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`bank answered ${res.status}`);
      return statusResponse.parse(await res.json());
    },
    async refund(input) {
      const res = await fetch(`${config.BANK_URL}/refunds`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`bank answered ${res.status}`);
    },
  };
}
