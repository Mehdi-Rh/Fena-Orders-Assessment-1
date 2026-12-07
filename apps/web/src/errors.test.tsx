// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RefundRequest } from "./components/RefundSection.tsx";
import { EmailPage } from "./pages/EmailPage.tsx";
import { OrderDetail } from "./pages/OrderDetail.tsx";
import { jsonResponse, orderFixture, renderPage } from "./test-utils.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function stubFetch(answer: () => Promise<Response>) {
  const fetchMock = vi.fn(answer);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function submitEmail(email: string) {
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("error messages", () => {
  it("C-03 a wrong email format is shown under the input; the server is not asked [F2, D-07 #2]", () => {
    const fetchMock = stubFetch(async () => jsonResponse(200, {}));
    renderPage(<EmailPage />);
    submitEmail("alice-at-example");
    expect(screen.getByRole("alert").textContent).toBe(
      "Please enter a full email, like name@example.com.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("C-03 unknown email shows the server message and the demo tip [F2, D-07 #2]", async () => {
    const message =
      "We couldn't find a customer with this email. Check the spelling, or use the email from your account.";
    stubFetch(async () => jsonResponse(404, { error: { code: "customer_not_found", message } }));
    renderPage(<EmailPage />);
    submitEmail("nobody@example.com");
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(screen.getByText(/Demo tip/)).toBeTruthy();
  });

  it("C-03 no network: a friendly text, not a browser error [N23]", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    renderPage(<EmailPage />);
    submitEmail("alice.gb@example.com");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "We couldn't reach the server. Check your connection and try again.",
    );
  });

  it("C-03 a server crash page (not our JSON) is never shown; a friendly text is [N15, N23]", async () => {
    stubFetch(
      async () =>
        new Response("<pre>Error: at db.query (pool.js:12) SELECT *</pre>", { status: 500 }),
    );
    renderPage(<EmailPage />);
    submitEmail("alice.gb@example.com");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Something went wrong. Please try again.");
  });

  it("C-03 Try again refused (e.g. stock changed): the server message is shown [A09, N23]", async () => {
    const message =
      "Sorry, only 0 Desk lamp are left. We updated your basket. Please check the new total.";
    stubFetch(async () => jsonResponse(409, { error: { code: "not_enough_stock", message } }));
    renderPage(<OrderDetail order={orderFixture({ paymentStatus: "failed" })} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });

  it("C-03 refund refused: the server message is shown in the confirm card [F17, D-05]", async () => {
    const message = "Only a paid order can be refunded.";
    stubFetch(async () => jsonResponse(409, { error: { code: "cannot_refund", message } }));
    renderPage(<RefundRequest orderId="o-1" totalMinor={1200} currency="GBP" />);
    fireEvent.click(screen.getByRole("button", { name: "Request refund" }));
    expect(screen.getByText(/You can only refund an order once\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes, refund" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });
});
