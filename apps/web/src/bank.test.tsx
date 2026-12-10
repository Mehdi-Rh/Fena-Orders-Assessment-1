// @vitest-environment jsdom
import { BANK_TAB_NOTE, BANK_TAB_REOPEN, BANK_TAB_TITLE } from "@orders/shared/src/labels.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { goToBankInThisTab, openEmptyTab } from "./bankTab.ts";
import { ChooseBankPage } from "./pages/ChooseBankPage.tsx";
import { PaymentReturnPage } from "./pages/PaymentReturnPage.tsx";
import { fakeApi, jsonResponse, orderFixture } from "./test-utils.tsx";

// The two browser actions are faked: jsdom cannot open tabs or leave the page.
vi.mock("./bankTab.ts", () => ({ openEmptyTab: vi.fn(), goToBankInThisTab: vi.fn() }));

const ORDER = orderFixture({ paymentStatus: "processing" });
const BANK_URL = "http://localhost:4000/authorise/bank-123";

// A fake browser tab: we only need where it was sent, and whether it was closed.
function fakeTab() {
  return { closed: false, close: vi.fn(), location: { href: "" } };
}

// Choose bank page and payment return page, with real routes, starting on the choose bank page.
function renderBankFlow() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/orders/${ORDER.id}/bank`]}>
        <Routes>
          <Route path="/orders/:id/bank" element={<ChooseBankPage />} />
          <Route path="/orders/:id/return" element={<PaymentReturnPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function stubApi(pay: () => Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      fakeApi({
        [`POST /api/orders/${ORDER.id}/pay`]: pay,
        [`GET /api/orders/${ORDER.id}`]: () => jsonResponse(200, ORDER),
      }),
    ),
  );
}

const clickDemoBank = () => fireEvent.click(screen.getByRole("button", { name: /Demo Bank/ }));

beforeEach(() => {
  vi.mocked(openEmptyTab).mockReset();
  vi.mocked(goToBankInThisTab).mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("bank in a new tab (A21)", () => {
  it("C-07 the bank opens in a new tab; this tab waits with the new-tab note and a reopen link [A21]", async () => {
    const tab = fakeTab();
    vi.mocked(openEmptyTab).mockReturnValue(tab as unknown as Window);
    stubApi(() =>
      jsonResponse(200, { alreadyInProgress: false, message: null, authoriseUrl: BANK_URL }),
    );
    renderBankFlow();

    clickDemoBank();

    expect(await screen.findByRole("heading", { name: BANK_TAB_TITLE })).toBeTruthy();
    expect(openEmptyTab).toHaveBeenCalledTimes(1);
    expect(tab.location.href).toBe(BANK_URL);
    expect(tab.close).not.toHaveBeenCalled();
    expect(goToBankInThisTab).not.toHaveBeenCalled();
    expect(screen.getByText(BANK_TAB_NOTE)).toBeTruthy();
    const reopen = screen.getByRole("link", { name: BANK_TAB_REOPEN });
    expect(reopen.getAttribute("href")).toBe(BANK_URL);
    expect(reopen.getAttribute("target")).toBe("_blank");
  });

  it("C-07 the browser blocks the new tab: go to the bank in this tab, like before [A21]", async () => {
    vi.mocked(openEmptyTab).mockReturnValue(null);
    stubApi(() =>
      jsonResponse(200, { alreadyInProgress: false, message: null, authoriseUrl: BANK_URL }),
    );
    renderBankFlow();

    clickDemoBank();

    await vi.waitFor(() => expect(goToBankInThisTab).toHaveBeenCalledWith(BANK_URL));
    expect(screen.queryByRole("heading", { name: BANK_TAB_TITLE })).toBeNull();
  });

  it("C-07 the customer closed the empty tab before the server answered: use this tab [A21]", async () => {
    const tab = { ...fakeTab(), closed: true };
    vi.mocked(openEmptyTab).mockReturnValue(tab as unknown as Window);
    stubApi(() =>
      jsonResponse(200, { alreadyInProgress: false, message: null, authoriseUrl: BANK_URL }),
    );
    renderBankFlow();

    clickDemoBank();

    await vi.waitFor(() => expect(goToBankInThisTab).toHaveBeenCalledWith(BANK_URL));
  });

  it("C-07 the server refuses Pay: the empty tab is closed and the message is shown here [A21, N23]", async () => {
    const tab = fakeTab();
    vi.mocked(openEmptyTab).mockReturnValue(tab as unknown as Window);
    const message = "This order can no longer be paid.";
    stubApi(() => jsonResponse(409, { error: { code: "invalid_state", message } }));
    renderBankFlow();

    clickDemoBank();

    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(goToBankInThisTab).not.toHaveBeenCalled();
  });

  it("C-07 payment already in progress: the empty tab is closed and the message is shown [A21, F12]", async () => {
    const tab = fakeTab();
    vi.mocked(openEmptyTab).mockReturnValue(tab as unknown as Window);
    const message =
      "Your payment is already in progress. Please wait for your bank; don't pay twice.";
    stubApi(() => jsonResponse(200, { alreadyInProgress: true, message, authoriseUrl: null }));
    renderBankFlow();

    clickDemoBank();

    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it("C-07 back from the bank in the SAME tab (no new tab): the usual Welcome back text [A21]", async () => {
    stubApi(() => jsonResponse(500, {}));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/orders/${ORDER.id}/return`]}>
          <Routes>
            <Route path="/orders/:id/return" element={<PaymentReturnPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "Welcome back. Waiting for your bank" }),
    ).toBeTruthy();
    expect(screen.queryByText(BANK_TAB_NOTE)).toBeNull();
    expect(screen.queryByRole("link", { name: BANK_TAB_REOPEN })).toBeNull();
  });
});
