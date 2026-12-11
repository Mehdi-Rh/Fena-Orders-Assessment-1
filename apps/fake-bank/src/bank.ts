import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import { DEMO_PAYER_ACCOUNT, formatMoney, signWebhook } from "@orders/shared";

// Demo Bank: a simulator. State lives in memory and is lost on restart (spec section 9).

type PaymentStatus = "pending" | "completed" | "failed";
type WebhookType = "payment.pending" | "payment.completed" | "payment.failed";

interface Payment {
  id: string;
  amountMinor: number;
  currency: "GBP" | "EUR";
  reference: string;
  orderId: string;
  callbackUrl: string;
  returnUrl: string;
  status: PaymentStatus;
  lastEvent: WebhookEvent | null;
}

interface WebhookEvent {
  eventId: string;
  type: WebhookType;
  bankPaymentId: string;
  orderId: string;
  amountMinor: number;
  currency: string;
  failureReason?: string;
}

export interface BankOptions {
  webhookSecret: string;
  nowUnix: () => number;
  webhookRetryDelayMs: number;
  fetchFn?: typeof fetch;
}

const createPaymentSchema = z.object({
  amount: z.number().int().positive(),
  currency: z.enum(["GBP", "EUR"]),
  reference: z.string().min(1),
  orderId: z.string().min(1),
  callbackUrl: z.string().url(),
  returnUrl: z.string().url(),
});

const refundSchema = z.object({
  bankPaymentId: z.string().min(1),
  amountMinor: z.number().int().positive(),
  currency: z.enum(["GBP", "EUR"]),
  refundId: z.string().min(1),
});

const WEBHOOK_ATTEMPTS = 3;

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function page(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head><body style="font-family: sans-serif; max-width: 480px; margin: 2rem auto; padding: 0 1rem">${body}</body></html>`;
}

// T39f: design 05 right half / M6. Dark page, yellow "test only" strip, three plain HTML forms
// (no JavaScript), each button at least 48px high.
function authorisePage(payment: Payment): string {
  const amount = escapeHtml(formatMoney(payment.amountMinor, payment.currency));
  const button = (action: string, label: string, style: string) =>
    `<form method="post" action="/authorise/${payment.id}/${action}"><button class="btn" style="${style}">${label}</button></form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Demo Bank</title>
<style>
body{margin:0;min-height:100vh;background:#2B2F36;color:#fff;font-family:Montserrat,system-ui,sans-serif}
.strip{background:#FFC94D;color:#2B2F36;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;text-align:center;padding:8px}
.top{display:flex;align-items:center;gap:12px;padding:24px;border-bottom:1px solid rgba(255,255,255,.1)}
.logo{width:36px;height:36px;border-radius:50%;border:2px solid #fff;display:inline-flex;align-items:center;justify-content:center}
h1{margin:0;font:700 18px Georgia,serif}
main{max-width:560px;margin:0 auto;padding:36px 24px;display:flex;flex-direction:column;gap:22px}
.from{display:flex;flex-direction:column;gap:8px}.soft{color:rgba(255,255,255,.75);font-size:14px}
.box{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:20px;display:flex;flex-direction:column;gap:12px;font-size:14px}
.row{display:flex;justify-content:space-between;gap:12px}
.actions{display:flex;flex-direction:column;gap:12px}form{margin:0}
.btn{width:100%;min-height:48px;border-radius:999px;font:600 15px Montserrat,system-ui,sans-serif;cursor:pointer}
p.note{margin:0;font-size:13px;line-height:1.5;color:rgba(255,255,255,.7)}
@media (max-width:480px){.strip{letter-spacing:1px;font-size:10.5px}}
@media (min-width:768px){.top{padding:24px 48px}}
</style></head><body>
<div class="strip">Simulated bank · test only · no real money</div>
<div class="top"><span class="logo" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M3 10h18L12 4z"/><path d="M6 10v8M12 10v8M18 10v8"/></svg></span><h1>Demo Bank</h1></div>
<main>
<div class="from"><span class="soft">Payment request from</span><b style="font-size:22px">Orders demo</b></div>
<div class="box">
<div class="row"><span class="soft">Amount</span><b style="font-size:20px">${amount}</b></div>
<div class="row"><span class="soft">Reference</span><span>${escapeHtml(payment.reference)}</span></div>
<div class="row"><span class="soft">From account</span><span>${escapeHtml(DEMO_PAYER_ACCOUNT)}</span></div>
</div>
<div class="actions">
${button("approve", "Approve payment", "background:#fff;color:#2B2F36;border:0")}
${button("decline", "Decline payment (fail)", "background:transparent;color:#fff;border:1.5px solid rgba(255,255,255,.4)")}
${button("pending", "Leave pending (no answer yet)", "background:transparent;color:rgba(255,255,255,.85);border:1.5px dashed rgba(255,255,255,.35)")}
</div>
<p class="note">This page stands in for the customer's real bank. It sends a signed notification back to the shop.</p>
</main></body></html>`;
}

export function createBank(options: BankOptions) {
  const doFetch = options.fetchFn ?? fetch;
  const payments = new Map<string, Payment>();
  // Idempotency-Key -> bank payment id. Same key again = same payment, like a real bank.
  const paymentKeys = new Map<string, string>();
  const state = {
    refundsFail: false,
    refundsReceived: [] as Array<z.infer<typeof refundSchema>>,
  };
  // Webhook sends run in the background (the customer must not wait for retries). Tests await these.
  const inflight = new Set<Promise<void>>();

  async function postWebhook(payment: Payment, event: WebhookEvent): Promise<void> {
    const rawBody = JSON.stringify(event);
    for (let attempt = 1; attempt <= WEBHOOK_ATTEMPTS; attempt++) {
      try {
        const res = await doFetch(payment.callbackUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-bank-signature": signWebhook(options.webhookSecret, rawBody, options.nowUnix()),
          },
          body: rawBody,
        });
        if (res.ok) return;
      } catch {
        // API not reachable: try again below
      }
      if (attempt < WEBHOOK_ATTEMPTS)
        await new Promise((r) => setTimeout(r, options.webhookRetryDelayMs));
    }
  }

  function sendWebhook(payment: Payment, event: WebhookEvent): void {
    payment.lastEvent = event;
    const job = postWebhook(payment, event).finally(() => inflight.delete(job));
    inflight.add(job);
  }

  function newEvent(payment: Payment, type: WebhookType): WebhookEvent {
    return {
      eventId: randomUUID(),
      type,
      bankPaymentId: payment.id,
      orderId: payment.orderId,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      ...(type === "payment.failed" ? { failureReason: "declined_by_customer" } : {}),
    };
  }

  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  app.post("/payments", (req, res) => {
    const parsed = createPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const origin = `${req.protocol}://${req.get("host")}`;
    const key = req.header("Idempotency-Key");
    const existingId = key ? paymentKeys.get(key) : undefined;
    if (existingId) {
      res.json({ bankPaymentId: existingId, authoriseUrl: `${origin}/authorise/${existingId}` });
      return;
    }
    const { amount, ...rest } = parsed.data;
    const payment: Payment = {
      id: randomUUID(),
      amountMinor: amount,
      ...rest,
      status: "pending",
      lastEvent: null,
    };
    payments.set(payment.id, payment);
    if (key) paymentKeys.set(key, payment.id);
    res
      .status(201)
      .json({ bankPaymentId: payment.id, authoriseUrl: `${origin}/authorise/${payment.id}` });
  });

  app.get("/payments/:id", (req, res) => {
    const payment = payments.get(req.params.id);
    if (!payment) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json({
      status: payment.status,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
    });
  });

  app.get("/authorise/:id", (req, res) => {
    const payment = payments.get(req.params.id);
    if (!payment) {
      res.status(404).send(page("Demo Bank", "<p>Payment not found.</p>"));
      return;
    }
    res.send(authorisePage(payment));
  });

  app.post("/authorise/:id/:action", (req, res) => {
    const payment = payments.get(req.params.id);
    const action = req.params.action;
    if (!payment || !["approve", "decline", "pending"].includes(action)) {
      res.status(404).send(page("Demo Bank", "<p>Payment not found.</p>"));
      return;
    }
    if (action === "approve") payment.status = "completed";
    if (action === "decline") payment.status = "failed";
    const type: WebhookType =
      action === "approve"
        ? "payment.completed"
        : action === "decline"
          ? "payment.failed"
          : "payment.pending";
    sendWebhook(payment, newEvent(payment, type));
    res.redirect(303, payment.returnUrl);
  });

  app.post("/refunds", (req, res) => {
    const parsed = refundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    if (state.refundsFail) {
      res.status(500).json({ error: "refund_failed" });
      return;
    }
    // Like a real bank, refundId is an idempotency key: the same refund sent again is not paid
    // twice. The shop may resend it after its worker stopped mid-refund (I-28).
    const seen = state.refundsReceived.some((r) => r.refundId === parsed.data.refundId);
    if (!seen) state.refundsReceived.push(parsed.data);
    res.json({ ok: true });
  });

  // Control panel (demo tools)
  app.get("/", (_req, res) => {
    const rows = [...payments.values()]
      .map(
        (
          p,
        ) => `<tr><td>${escapeHtml(p.reference)}</td><td>${escapeHtml(formatMoney(p.amountMinor, p.currency))}</td><td>${p.status}</td><td>
<form method="post" action="/control/payments/${p.id}/complete" style="display:inline"><button>Send completed webhook now</button></form>
<form method="post" action="/control/payments/${p.id}/resend" style="display:inline"><button>Send same webhook again</button></form></td></tr>`,
      )
      .join("");
    res.send(
      page(
        "Demo Bank control panel",
        `<h1>Demo Bank control panel</h1>
<form method="post" action="/control/refunds-fail"><button>Refunds fail: ${state.refundsFail ? "ON (click to turn off)" : "OFF (click to turn on)"}</button></form>
<table border="1" cellpadding="6"><tr><th>Reference</th><th>Amount</th><th>Status</th><th>Actions</th></tr>${rows}</table>`,
      ),
    );
  });

  // Late payment demo: the customer "paid" after the shop gave up waiting.
  app.post("/control/payments/:id/complete", (req, res) => {
    const payment = payments.get(req.params.id);
    if (!payment) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    payment.status = "completed";
    sendWebhook(payment, newEvent(payment, "payment.completed"));
    res.redirect(303, "/");
  });

  // Duplicate demo: same eventId again, so the API must dedupe it (N14).
  app.post("/control/payments/:id/resend", (req, res) => {
    const payment = payments.get(req.params.id);
    if (!payment?.lastEvent) {
      res.status(404).json({ error: "nothing_to_resend" });
      return;
    }
    sendWebhook(payment, payment.lastEvent);
    res.redirect(303, "/");
  });

  app.post("/control/refunds-fail", (req, res) => {
    // JSON clients can set the value; the form button toggles it
    state.refundsFail =
      typeof req.body?.refundsFail === "boolean" ? req.body.refundsFail : !state.refundsFail;
    if (req.is("json")) res.json({ refundsFail: state.refundsFail });
    else res.redirect(303, "/");
  });

  return {
    app,
    state,
    payments,
    waitForWebhooks: async () => {
      await Promise.all([...inflight]);
    },
  };
}
