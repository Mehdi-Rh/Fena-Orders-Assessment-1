import type { RequestHandler } from "express";
import type { Clock } from "../clock.js";
import { HttpError } from "./errors.js";

// N18: simple fixed window counter per IP, kept in memory.
// Good enough for one API process; several API copies would need a shared store (e.g. Redis).
export function rateLimit(clock: Clock, maxPerMinute: number): RequestHandler {
  const windowMs = 60_000;
  const counts = new Map<string, { windowStart: number; count: number }>();

  return (req, _res, next) => {
    const now = clock.now().getTime();
    const ip = req.ip ?? "unknown";
    let entry = counts.get(ip);
    if (!entry || now - entry.windowStart >= windowMs) {
      // Drop old entries so the map cannot grow forever.
      for (const [key, value] of counts) {
        if (now - value.windowStart >= windowMs) counts.delete(key);
      }
      entry = { windowStart: now, count: 0 };
      counts.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > maxPerMinute) {
      throw new HttpError(
        429,
        "too_many_requests",
        "Too many attempts. Please wait a minute and try again.",
      );
    }
    next();
  };
}
