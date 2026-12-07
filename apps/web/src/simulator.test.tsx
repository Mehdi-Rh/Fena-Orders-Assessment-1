// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SimulatorPage } from "./pages/SimulatorPage.tsx";
import { fakeApi, jsonResponse, renderPage } from "./test-utils.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("demo tools page", () => {
  it("C-06 lists the demo tools and a toggle changes the setting on the server [D4]", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "GET /api/dev/settings": () => jsonResponse(200, { emailFails: false, refundsFail: false }),
        "GET /api/dev/jobs": () => jsonResponse(200, { jobs: [] }),
        "GET /api/dev/emails": () => jsonResponse(200, { emails: [] }),
        "PUT /api/dev/settings": (body) => {
          sent.push(body);
          return jsonResponse(200, { emailFails: false, refundsFail: true });
        },
      }),
    );
    renderPage(<SimulatorPage />);
    expect(screen.getByRole("heading", { name: "Demo tools" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Mailpit/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Demo Bank control panel/ })).toBeTruthy();

    const toggle = await screen.findByRole("button", { name: /Refunds fail: OFF/ });
    fireEvent.click(toggle);
    expect(await screen.findByRole("button", { name: /Refunds fail: ON/ })).toBeTruthy();
    expect(sent).toEqual([{ refundsFail: true }]);
  });
});
