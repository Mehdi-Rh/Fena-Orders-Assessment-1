import { formatMoney } from "@orders/shared";

// Plain data the email needs. Loaded from the DB by the handler, so render stays a pure function.
export interface EmailOrder {
  reference: string;
  customerName: string;
  currency: string;
  vatRateBp: number;
  subtotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
  lines: Array<{ name: string; quantity: number; lineTotalMinor: number }>;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// VAT rate shown as a percentage, e.g. 2000 -> "20". Integer maths only (rates are whole or .5).
function vatPercent(bp: number): string {
  return bp % 100 === 0 ? String(bp / 100) : (bp / 100).toFixed(2);
}

export function renderConfirmationEmail(order: EmailOrder): RenderedEmail {
  const money = (minor: number) => formatMoney(minor, order.currency);
  const lineTexts = order.lines.map(
    (line) => `${line.quantity} x ${line.name}: ${money(line.lineTotalMinor)}`,
  );
  const vatText = `Includes VAT ${vatPercent(order.vatRateBp)}%: ${money(order.vatMinor)}`;
  const discountText = order.discountMinor > 0 ? `Discount: -${money(order.discountMinor)}` : "";
  const totalText = `Total: ${money(order.totalMinor)}`;

  const text = [
    `Hi ${order.customerName},`,
    "",
    `Thank you! Your payment is confirmed. Your order reference is ${order.reference}.`,
    "",
    ...lineTexts,
    ...(discountText ? [discountText] : []),
    vatText,
    totalText,
  ].join("\n");

  const htmlItems = lineTexts.map((line) => `<li>${escapeHtml(line)}</li>`).join("");
  const html = [
    `<p>Hi ${escapeHtml(order.customerName)},</p>`,
    `<p>Thank you! Your payment is confirmed. Your order reference is <strong>${escapeHtml(order.reference)}</strong>.</p>`,
    `<ul>${htmlItems}</ul>`,
    discountText ? `<p>${escapeHtml(discountText)}</p>` : "",
    `<p>${escapeHtml(vatText)}</p>`,
    `<p><strong>${escapeHtml(totalText)}</strong></p>`,
  ].join("");

  return { subject: `Your order ${order.reference} is confirmed`, text, html };
}
