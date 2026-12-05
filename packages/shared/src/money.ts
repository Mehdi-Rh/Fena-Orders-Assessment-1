// All money is an integer in minor units (pence / cents). Never floats.

// D-07 #4: round half-up. floor((2*a*b + c) / (2*c)) for non-negative integers.
// Result is a "a * b / c" rounded to the nearest integer, halves go up.
export function roundHalfUp(a: number, b: number, c: number): number {
  return Math.floor((2 * a * b + c) / (2 * c));
}

const SYMBOLS: Record<string, string> = { GBP: "£", EUR: "€" };

// Display only, e.g. 1999 GBP -> "£19.99". Uses integer division, no floats.
export function formatMoney(minor: number, currency: string): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const major = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  const symbol = SYMBOLS[currency] ?? `${currency} `;
  return `${sign}${symbol}${major}.${cents}`;
}
