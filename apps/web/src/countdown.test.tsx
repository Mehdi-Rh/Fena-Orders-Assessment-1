// @vitest-environment jsdom
import { act, cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AwaitingPayment } from "./pages/AwaitingPayment.tsx";
import { orderFixture, renderPage, SERVER_NOW } from "./test-utils.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const serverNowMs = new Date(SERVER_NOW).getTime();
const timerText = () => screen.getByRole("timer").textContent ?? "";

describe("countdown", () => {
  it("C-04 counts down from the SERVER deadline each second, even when the browser clock is wrong [F23, D-10 #7]", () => {
    // The customer's computer is 1 hour ahead. Only "Date" is faked, so React still works normally.
    vi.useFakeTimers({
      now: serverNowMs + 3_600_000,
      toFake: ["Date", "setInterval", "clearInterval"],
    });
    const order = orderFixture(
      { paymentStatus: "pending", timeLeftText: "10:00", payBeforeText: "14:52" },
      { paymentDeadlineAt: new Date(serverNowMs + 600_000).toISOString(), serverNow: SERVER_NOW },
    );
    renderPage(<AwaitingPayment order={order} changes={[]} />);

    expect(timerText()).toContain("10:00 left");
    expect(timerText()).toContain("Pay before 14:52");

    act(() => vi.advanceTimersByTime(1000));
    expect(timerText()).toContain("09:59 left");

    act(() => vi.advanceTimersByTime(9 * 60 * 1000));
    expect(timerText()).toContain("00:59 left");

    // Never below zero: at the deadline it stops at 00:00 (the server then expires the order).
    act(() => vi.advanceTimersByTime(5 * 60 * 1000));
    expect(timerText()).toContain("00:00 left");
  });

  it("C-04 a price change after Try again is shown above the timer [A09]", () => {
    const message =
      "The Desk lamp is now £12.00 (was £10.00). Please check the new total before you pay.";
    renderPage(
      <AwaitingPayment order={orderFixture({ paymentStatus: "pending" })} changes={[message]} />,
    );
    expect(screen.getByRole("status").textContent).toBe(message);
  });
});
