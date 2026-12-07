// @vitest-environment jsdom
import { CANCEL_WHILE_PROCESSING_NOTE, type LabelInput } from "@orders/shared/src/labels.ts";
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LabelBadge } from "./components/LabelBadge.tsx";
import { AwaitingPayment } from "./pages/AwaitingPayment.tsx";
import { OrderDetail } from "./pages/OrderDetail.tsx";
import { OrdersPage } from "./pages/OrdersPage.tsx";
import { saveEmail } from "./session.ts";
import { jsonResponse, orderFixture, renderPage, SERVER_NOW } from "./test-utils.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

type State = Partial<LabelInput> & { paymentStatus: string };

// Every order state on the design (status-labels.md), with the badge and the buttons it must show.
const STATES: Array<{ state: State; badge: string; colour: string; buttons: string[] }> = [
  {
    state: { paymentStatus: "processing" },
    badge: "Payment processing",
    colour: "blue",
    buttons: [],
  },
  {
    state: { paymentStatus: "processing", bankSlow: true },
    badge: "Payment processing",
    colour: "blue",
    buttons: ["Cancel order"],
  },
  { state: { paymentStatus: "paid" }, badge: "Paid", colour: "green", buttons: ["Request refund"] },
  {
    state: { paymentStatus: "failed" },
    badge: "Payment failed",
    colour: "red",
    buttons: ["Try again"],
  },
  {
    state: { paymentStatus: "expired" },
    badge: "Expired",
    colour: "grey",
    buttons: ["Start a new order"],
  },
  {
    state: { paymentStatus: "cancelled" },
    badge: "Cancelled",
    colour: "grey",
    buttons: ["Start a new order"],
  },
  {
    state: { paymentStatus: "paid", refundStatus: "processing" },
    badge: "Refund being processed",
    colour: "blue",
    buttons: [],
  },
  {
    state: { paymentStatus: "paid", refundStatus: "refunded" },
    badge: "Refunded",
    colour: "green",
    buttons: [],
  },
  {
    state: { paymentStatus: "paid", refundStatus: "failed" },
    badge: "Refund failed",
    colour: "red",
    buttons: [],
  },
  {
    state: { paymentStatus: "expired", refundStatus: "requested", refundReason: "late_payment" },
    badge: "Paid late, refunding",
    colour: "blue",
    buttons: ["Start a new order"],
  },
];

const ALL_BUTTONS = ["Try again", "Start a new order", "Cancel order", "Request refund"];

describe("status badges", () => {
  it.each(STATES)(
    "C-01 badge shows the words and the colour: $badge [F21, D-10]",
    ({ state, badge, colour }) => {
      const order = orderFixture(state);
      renderPage(<LabelBadge label={order.label} />);
      const pill = screen.getByText(badge);
      expect(pill.className).toContain(`bg-${colour}-bg`);
    },
  );

  it("C-01 an unknown colour falls back to grey, the text is still shown", () => {
    renderPage(<LabelBadge label={{ text: "Something new", colour: "purple" }} />);
    expect(screen.getByText("Something new").className).toContain("bg-grey-bg");
  });
});

describe("actions per status", () => {
  it.each(STATES)(
    "C-02 order page for '$badge' shows exactly these buttons: $buttons [F21, F23, A08]",
    ({ state, badge, buttons }) => {
      const order = orderFixture(state);
      renderPage(<OrderDetail order={order} />);
      expect(screen.getAllByText(badge).length).toBeGreaterThan(0);
      for (const name of ALL_BUTTONS) {
        const found = screen.queryAllByRole(name === "Start a new order" ? "link" : "button", {
          name,
        });
        expect(found.length > 0, `${name} on ${badge}`).toBe(buttons.includes(name));
      }
    },
  );

  it("C-02 order history is newest first and starts with Order created [F22, D-07 #13]", () => {
    const order = orderFixture(
      { paymentStatus: "cancelled" },
      {
        events: [
          { type: "created", createdAt: "2026-03-02T14:30:00.000Z" },
          { type: "cancelled", createdAt: "2026-03-02T14:35:00.000Z" },
        ],
      },
    );
    renderPage(<OrderDetail order={order} />);
    const lines = screen.getAllByTestId("order-event").map((li) => li.textContent ?? "");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Order cancelled");
    expect(lines[1]).toContain("Order created");
  });

  it("C-02 refund failed: support text, and the word Refunded never appears [F19, D-05, N6]", () => {
    const order = orderFixture({ paymentStatus: "paid", refundStatus: "failed" });
    renderPage(<OrderDetail order={order} />);
    expect(
      screen.getAllByText(/Our support team will email you within 1 working day/).length,
    ).toBeGreaterThan(0);
    expect(screen.queryAllByText("Refunded", { exact: true })).toHaveLength(0);
  });

  it("C-02 a slow bank shows Cancel order with the automatic refund note [A08]", () => {
    renderPage(
      <OrderDetail order={orderFixture({ paymentStatus: "processing", bankSlow: true })} />,
    );
    expect(screen.getByText(CANCEL_WHILE_PROCESSING_NOTE)).toBeTruthy();
  });

  it("C-02 awaiting payment shows Pay with the total and Cancel order [F23, D-10 #7]", () => {
    renderPage(<AwaitingPayment order={orderFixture({ paymentStatus: "pending" })} changes={[]} />);
    expect(screen.getByRole("link", { name: /Pay £12.00 with your bank/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeTruthy();
  });

  it("C-02 My orders: each row shows the action the server allows [F20, F22]", async () => {
    saveEmail("alice.gb@example.com");
    const row = (id: string, state: State) => {
      const { label, actions, paymentStatus } = orderFixture(state);
      return {
        id,
        reference: `REF-${id}`,
        currency: "GBP",
        totalMinor: 1200,
        paymentStatus,
        createdAt: SERVER_NOW,
        itemCount: 1,
        itemsSummary: "Desk lamp ×1",
        label,
        actions,
      };
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(200, {
          serverNow: SERVER_NOW,
          orders: [
            row("pending", { paymentStatus: "pending" }),
            row("processing", { paymentStatus: "processing" }),
            row("failed", { paymentStatus: "failed" }),
            row("expired", { paymentStatus: "expired" }),
            row("paid", { paymentStatus: "paid" }),
          ],
        }),
      ),
    );
    renderPage(<OrdersPage />);

    const item = async (id: string) =>
      within((await screen.findByText(`REF-${id}`)).closest("li") as HTMLElement);
    expect((await item("pending")).getByRole("link", { name: "Pay" })).toBeTruthy();
    expect((await item("processing")).getByText("Waiting for bank")).toBeTruthy();
    expect((await item("failed")).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect((await item("expired")).getByRole("link", { name: "Start a new order" })).toBeTruthy();
    expect((await item("paid")).getByRole("link", { name: "View" })).toBeTruthy();
  });

  it("C-02 My orders: empty state offers Browse products [F20, design 08]", async () => {
    saveEmail("alice.gb@example.com");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(200, { serverNow: SERVER_NOW, orders: [] })),
    );
    renderPage(<OrdersPage />);
    expect(await screen.findByText("No orders yet")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse products" })).toBeTruthy();
  });
});
