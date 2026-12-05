import type { ErrorRequestHandler, RequestHandler } from "express";

// Errors we expect and show to the customer: friendly text, no internals (CLAUDE.md rule 6).
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "We couldn't find that page." } });
};

// Last handler: anything unexpected becomes a generic 500. The real error is only logged.
// Express only treats a function with 4 arguments as an error handler, so _next must stay.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  // Malformed JSON body from express.json()
  if (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    error.type === "entity.parse.failed"
  ) {
    res.status(400).json({
      error: { code: "bad_request", message: "The request could not be read. Please try again." },
    });
    return;
  }
  console.error("Unexpected error", error instanceof Error ? error.name : "unknown");
  res.status(500).json({
    error: { code: "server_error", message: "Something went wrong on our side. Please try again." },
  });
};
