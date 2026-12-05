import { createHmac, timingSafeEqual } from "node:crypto";

// N14, D-06: header format `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + rawBody)>`.
// Used by the fake bank (sign) and the API (verify). The caller passes the time in, so no clock here.

export const MAX_WEBHOOK_AGE_SECONDS = 5 * 60;

function computeHex(secret: string, t: number, rawBody: string): string {
  return createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
}

export function signWebhook(secret: string, rawBody: string, nowUnix: number): string {
  return `t=${nowUnix},v1=${computeHex(secret, nowUnix, rawBody)}`;
}

export type VerifyResult =
  { ok: true } | { ok: false; reason: "malformed" | "bad_signature" | "too_old" };

export function verifyWebhook(
  secret: string,
  rawBody: string,
  header: string | undefined,
  nowUnix: number,
): VerifyResult {
  const parts = Object.fromEntries((header ?? "").split(",").map((p) => p.trim().split("=")));
  const t = Number(parts["t"]);
  const given = parts["v1"];
  if (!Number.isInteger(t) || typeof given !== "string") return { ok: false, reason: "malformed" };

  const expected = Buffer.from(computeHex(secret, t, rawBody));
  const actual = Buffer.from(given);
  // timingSafeEqual throws on different lengths, so compare lengths first
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: "bad_signature" };
  }
  if (Math.abs(nowUnix - t) > MAX_WEBHOOK_AGE_SECONDS) return { ok: false, reason: "too_old" };
  return { ok: true };
}
