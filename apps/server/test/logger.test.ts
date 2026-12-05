import { describe, expect, it } from "vitest";
import { Writable } from "node:stream";
import { createLogger } from "../src/logger.js";

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { lines, logger: createLogger(stream) };
}

describe("logger", () => {
  it("N15 email and secret are redacted", () => {
    const { lines, logger } = capture();
    logger.level = "info";
    logger.info(
      { email: "alice.gb@example.com", secret: "s3cr3t", orderId: "o1" },
      "hello alice.gb@example.com",
    );
    const out = lines.join("");
    expect(out).not.toContain("alice.gb@example.com");
    expect(out).not.toContain("s3cr3t");
    expect(out).toContain("o1");
  });

  it("N24 status change keeps the order id", () => {
    const { lines, logger } = capture();
    logger.level = "info";
    logger.info({ entity: "order", orderId: "o2", from: "pending", to: "paid" }, "status change");
    expect(lines.join("")).toContain('"orderId":"o2"');
  });
});
