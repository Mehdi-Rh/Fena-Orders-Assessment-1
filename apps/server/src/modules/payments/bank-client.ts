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
}

export interface BankClient {
  createPayment(input: CreatePaymentInput): Promise<{ bankPaymentId: string }>;
}

const createPaymentResponse = z.object({ bankPaymentId: z.string().min(1) });

// Real client: plain HTTP to BANK_URL. A timeout stops a silent bank from hanging the request.
export function createHttpBankClient(config: Config): BankClient {
  return {
    async createPayment(input) {
      const res = await fetch(`${config.BANK_URL}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`bank answered ${res.status}`);
      return createPaymentResponse.parse(await res.json());
    },
  };
}
