// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { getFirstName, getInitials, saveCustomer, saveEmail } from "./session.ts";

afterEach(() => localStorage.clear());

const customer = { deliveryCountry: "GB", currency: "GBP" };

describe("session names", () => {
  it("U-15 first name and avatar initials come from the customer name", () => {
    saveEmail("alice.gb@example.com");
    saveCustomer({ ...customer, name: "Alice Carter" });
    expect(getFirstName()).toBe("Alice");
    expect(getInitials()).toBe("AC");
  });

  it("U-15 one-word name gives one letter; no name falls back to the email", () => {
    saveEmail("alice.gb@example.com");
    saveCustomer({ ...customer, name: "Cher" });
    expect(getInitials()).toBe("C");
    saveCustomer(customer);
    expect(getFirstName()).toBe("alice.gb@example.com");
    expect(getInitials()).toBe("A");
  });
});
