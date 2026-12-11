import express, { type Express } from "express";

// Review item 4: every /orders/:id route needs the X-Customer-Email header (demo identity).
// Most test files act as ONE customer, so this wraps the app and adds that customer's email to
// each request that does not set its own. Tests about other customers set the header themselves.
export function asCustomer(app: Express, email: string): Express {
  const wrapped = express();
  wrapped.use((req, _res, next) => {
    req.headers["x-customer-email"] ??= email;
    next();
  });
  wrapped.use(app);
  return wrapped;
}
