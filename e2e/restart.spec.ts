import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { e2eEnv } from "./env.js";

const MAILPIT = "http://localhost:8025";
const BANK = "http://localhost:4000";
const EMAIL = "alice.gb@example.com";
// Review item 4: order routes need the customer email in this header (demo identity).
const AS_CUSTOMER = { "X-Customer-Email": EMAIL };

// Stops every running worker (the one Playwright started). Safe if none is running.
function stopWorkers(): void {
  try {
    execFileSync("pkill", ["-f", "apps/server/src/worker.ts"]);
  } catch {
    // pkill exits 1 when nothing matched
  }
}

function startWorker(): ChildProcess {
  return spawn("node", ["--import", "tsx", "apps/server/src/worker.ts"], {
    env: { ...process.env, ...e2eEnv },
    stdio: "ignore",
  });
}

async function makeOrder(request: APIRequestContext) {
  const res = await request.post("/api/orders", {
    data: { email: EMAIL, items: [{ productId: "chair-ergo", quantity: 1 }] },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

// Confirmation emails for ONE order (subject has its reference). Other specs' emails can still
// arrive while this test runs, so the total in Mailpit is not a safe count.
async function emailsFor(request: APIRequestContext, orderId: string): Promise<number> {
  const order = await request.get(`/api/orders/${orderId}`, { headers: AS_CUSTOMER });
  const { reference } = (await order.json()) as { reference: string };
  const res = await request.get(`${MAILPIT}/api/v1/messages`);
  const { messages } = (await res.json()) as { messages: { Subject: string }[] };
  return messages.filter((m) => m.Subject === `Your order ${reference} is confirmed`).length;
}

async function orderStatus(request: APIRequestContext, id: string): Promise<string> {
  const res = await request.get(`/api/orders/${id}`, { headers: AS_CUSTOMER });
  return ((await res.json()) as { paymentStatus: string }).paymentStatus;
}

test("E-21 worker restarted mid-flow: order still expires, email still sent [N4]", async ({
  request,
}) => {
  test.setTimeout(90_000);
  await request.delete(`${MAILPIT}/api/v1/messages`);
  let worker: ChildProcess | undefined;
  try {
    stopWorkers();

    // Order 1 is paid while the worker is down: the email job waits in the outbox.
    const paidId = await makeOrder(request);
    const pay = await request.post(`/api/orders/${paidId}/pay`, { headers: AS_CUSTOMER });
    expect(pay.ok()).toBe(true);
    const { authoriseUrl } = (await pay.json()) as { authoriseUrl: string };
    const bankPaymentId = authoriseUrl.split("/").pop();
    await request.post(`${BANK}/control/payments/${bankPaymentId}/complete`, {
      maxRedirects: 0,
      failOnStatusCode: false,
    });
    await expect.poll(() => orderStatus(request, paidId)).toBe("paid");

    // Order 2 is never paid: its deadline passes while the worker is down.
    const pendingId = await makeOrder(request);
    await new Promise((resolve) => setTimeout(resolve, 22_000)); // PAYMENT_WINDOW_SECONDS is 20
    expect(await orderStatus(request, pendingId)).toBe("pending");
    expect(await emailsFor(request, paidId)).toBe(0);

    // Restart: the new worker finds both pieces of work in the database.
    worker = startWorker();
    await expect.poll(() => orderStatus(request, pendingId), { timeout: 30_000 }).toBe("expired");
    await expect.poll(() => emailsFor(request, paidId), { timeout: 30_000 }).toBe(1);
    // Still one a few seconds later: the restarted worker did not send it twice.
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(await emailsFor(request, paidId)).toBe(1);
  } finally {
    // Leave a worker running for the other specs; ours is stopped first.
    stopWorkers();
    worker = startWorker();
    worker.unref();
  }
});
