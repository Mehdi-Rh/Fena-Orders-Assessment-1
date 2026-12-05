import type { z } from "zod";
import { HttpError } from "./errors.js";

// Validates input with Zod at the route (CLAUDE.md rule 6). Bad input -> 400 with a friendly text.
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(
      400,
      "invalid_input",
      "Some details are missing or not valid. Please check and try again.",
    );
  }
  return result.data;
}
