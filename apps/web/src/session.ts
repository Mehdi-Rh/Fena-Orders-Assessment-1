// No login in this demo: the email lives in localStorage (spec 10).
// Country, currency and VAT rate are kept next to it only for display ("email · GB · GBP", "20% VAT").
// The server never reads them from the browser: it looks the customer up by email each time.
const KEY = "orders-demo-email";
const CUSTOMER_KEY = "orders-demo-customer";

export type SavedCustomer = { name?: string; deliveryCountry: string; currency: string; vatRateBp?: number };

export const getSavedEmail = (): string => localStorage.getItem(KEY) ?? "";
export const saveEmail = (email: string) => localStorage.setItem(KEY, email);

export function saveCustomer(customer: SavedCustomer) {
  const { name, deliveryCountry, currency, vatRateBp } = customer;
  localStorage.setItem(CUSTOMER_KEY, JSON.stringify({ name, deliveryCountry, currency, vatRateBp }));
}

export function getSavedCustomer(): SavedCustomer | null {
  try {
    const saved = JSON.parse(localStorage.getItem(CUSTOMER_KEY) ?? "null") as SavedCustomer | null;
    return saved?.deliveryCountry && saved.currency ? saved : null;
  } catch {
    return null;
  }
}

export const clearEmail = () => {
  localStorage.removeItem(KEY);
  localStorage.removeItem(CUSTOMER_KEY);
};

// First name for greetings, e.g. "Alice Carter" -> "Alice". Falls back to the email if we have no name.
export function getFirstName(): string {
  const name = getSavedCustomer()?.name?.trim();
  return name ? (name.split(/\s+/)[0] ?? name) : getSavedEmail();
}

// Letters for the avatar: first letter of the first and last name ("Alice Carter" -> "AC").
export function getInitials(): string {
  const name = getSavedCustomer()?.name?.trim();
  if (!name) return getSavedEmail().charAt(0).toUpperCase();
  const words = name.split(/\s+/);
  const first = words[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1] ?? "") : "";
  return (first.charAt(0) + last.charAt(0)).toUpperCase();
}
