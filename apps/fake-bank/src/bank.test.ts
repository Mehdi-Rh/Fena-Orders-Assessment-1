import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { verifyWebhook } from "@orders/shared";
import { createBank } from "./bank.js";

const payload = {
  amount: 12000,
  currency: "GBP",
  reference: "ORD-1",
  orderId: "order-1",
  callbackUrl: "http://api.test/webhooks/bank",
  returnUrl: "http://web.test/return",
};

function setup(fetchFn: typeof fetch) {
  return createBank({ webhookSecret: "s", nowUnix: () => 1000, webhookRetryDelayMs: 1, fetchFn });
}

describe("fake bank", () => {
  it("creates a payment and approve sends a signed completed webhook", async () => {
    const calls: { body: string; sig: string }[] = [];
    const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
      calls.push({
        body: String(init?.body),
        sig: (init?.headers as Record<string, string>)["x-bank-signature"]!,
      });
      return new Response("ok");
    }) as unknown as typeof fetch;
    const bank = setup(fetchFn);

    const created = await request(bank.app).post("/payments").send(payload).expect(201);
    const id = created.body.bankPaymentId as string;
    expect(created.body.authoriseUrl).toContain(`/authorise/${id}`);
    await request(bank.app)
      .get(`/payments/${id}`)
      .expect(200, { status: "pending", amountMinor: 12000, currency: "GBP" });

    const page = await request(bank.app).get(`/authorise/${id}`).expect(200);
    expect(page.text).toContain("Approve");
    expect(page.text).toContain("£120.00");

    const res = await request(bank.app).post(`/authorise/${id}/approve`).expect(303);
    expect(res.headers["location"]).toBe(payload.returnUrl);
    await bank.waitForWebhooks();

    expect(calls).toHaveLength(1);
    expect(verifyWebhook("s", calls[0]!.body, calls[0]!.sig, 1000).ok).toBe(true);
    expect(JSON.parse(calls[0]!.body)).toMatchObject({
      type: "payment.completed",
      orderId: "order-1",
      amountMinor: 12000,
    });
    await request(bank.app)
      .get(`/payments/${id}`)
      .expect(200, { status: "completed", amountMinor: 12000, currency: "GBP" });
  });

  it("I-43 same Idempotency-Key twice -> the same payment, not a second one (review item 3)", async () => {
    const bank = setup((async () => new Response("ok")) as unknown as typeof fetch);
    const first = await request(bank.app)
      .post("/payments")
      .set("Idempotency-Key", "attempt-1")
      .send(payload)
      .expect(201);
    const again = await request(bank.app)
      .post("/payments")
      .set("Idempotency-Key", "attempt-1")
      .send(payload)
      .expect(200);
    expect(again.body.bankPaymentId).toBe(first.body.bankPaymentId);
    expect(bank.payments.size).toBe(1);
    const other = await request(bank.app)
      .post("/payments")
      .set("Idempotency-Key", "attempt-2")
      .send(payload);
    expect(other.body.bankPaymentId).not.toBe(first.body.bankPaymentId);
  });

  it("decline marks failed; leave pending keeps pending", async () => {
    const bank = setup((async () => new Response("ok")) as unknown as typeof fetch);
    const a = (await request(bank.app).post("/payments").send(payload)).body.bankPaymentId;
    const b = (await request(bank.app).post("/payments").send(payload)).body.bankPaymentId;
    await request(bank.app).post(`/authorise/${a}/decline`).expect(303);
    await request(bank.app).post(`/authorise/${b}/pending`).expect(303);
    await bank.waitForWebhooks();
    await request(bank.app)
      .get(`/payments/${a}`)
      .expect(200, { status: "failed", amountMinor: 12000, currency: "GBP" });
    await request(bank.app)
      .get(`/payments/${b}`)
      .expect(200, { status: "pending", amountMinor: 12000, currency: "GBP" });
  });

  it("retries a webhook 3 times when the API is down", async () => {
    const fetchFn = vi.fn(
      async () => new Response("down", { status: 500 }),
    ) as unknown as typeof fetch;
    const bank = setup(fetchFn);
    const id = (await request(bank.app).post("/payments").send(payload)).body.bankPaymentId;
    await request(bank.app).post(`/authorise/${id}/approve`);
    await bank.waitForWebhooks();
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("resend uses the same eventId; late completed sends a new one", async () => {
    const bodies: { eventId: string }[] = [];
    const fetchFn = (async (_u: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response("ok");
    }) as unknown as typeof fetch;
    const bank = setup(fetchFn);
    const id = (await request(bank.app).post("/payments").send(payload)).body.bankPaymentId;
    await request(bank.app).post(`/authorise/${id}/pending`);
    await request(bank.app).post(`/control/payments/${id}/resend`).expect(303);
    await request(bank.app).post(`/control/payments/${id}/complete`).expect(303);
    await bank.waitForWebhooks();
    expect(bodies).toHaveLength(3);
    expect(bodies[1]!.eventId).toBe(bodies[0]!.eventId);
    expect(bodies[2]!.eventId).not.toBe(bodies[0]!.eventId);
    await request(bank.app)
      .get(`/payments/${id}`)
      .expect(200, { status: "completed", amountMinor: 12000, currency: "GBP" });
  });

  it("refunds work once per refundId, and fail with 500 when the mode is on", async () => {
    const bank = setup((async () => new Response("ok")) as unknown as typeof fetch);
    const refund = { bankPaymentId: "p", amountMinor: 100, currency: "GBP", refundId: "r1" };
    await request(bank.app).post("/refunds").send(refund).expect(200);
    // Same refundId again (the shop retried): answered OK, paid only once.
    await request(bank.app).post("/refunds").send(refund).expect(200);
    expect(bank.state.refundsReceived).toHaveLength(1);
    await request(bank.app)
      .post("/control/refunds-fail")
      .send({ refundsFail: true })
      .expect(200, { refundsFail: true });
    await request(bank.app).post("/refunds").send(refund).expect(500);
    await request(bank.app).get("/").expect(200);
  });
});
