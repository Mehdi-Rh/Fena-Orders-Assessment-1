import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { e2eEnv } from "./env.js";

const MAILPIT = "http://localhost:8025";
const BANK = "http://localhost:4000";
const EMAIL = "alice.gb@example.com";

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

async function orderStatus(request: APIRequestContext, id: string): Promise<string> {
  const res = await request.get(`/api/orders/${id}`);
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
    const pay = await request.post(`/api/orders/${paidId}/pay`);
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
    const before = await request.get(`${MAILPIT}/api/v1/messages`);
    expect(((await before.json()) as { total: number }).total).toBe(0);

    // Restart: the new worker finds both pieces of work in the database.
    worker = startWorker();
    await expect.poll(() => orderStatus(request, pendingId), { timeout: 30_000 }).toBe("expired");
    await expect
      .poll(
        async () => {
          const res = await request.get(`${MAILPIT}/api/v1/messages`);
          return ((await res.json()) as { total: number }).total;
        },
        { timeout: 30_000 },
      )
      .toBe(1);
  } finally {
    // Leave a worker running for the other specs; ours is stopped first.
    stopWorkers();
    worker = startWorker();
    worker.unref();
  }
});
