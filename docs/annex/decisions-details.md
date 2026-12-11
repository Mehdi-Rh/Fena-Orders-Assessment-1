# Technical Decisions and Assumptions (details)

> Draft. This is the short version. The most important parts come first.
> The full list, with every reason, is in [docs/for-ai/strategy/decisions.md](../for-ai/strategy/decisions.md).

## Key terms

| Term | Short meaning |
|---|---|
| Webhook | The payment provider calls our API to send a result (paid, failed). |
| Outbox pattern | Save the business change and the "job to do" in the same DB transaction, so the job is never lost. |
| Idempotent | Safe to run twice: the second run changes nothing. |
| Row lock | Postgres blocks other requests from changing a row until our transaction ends. |
| Minor units | Money as an integer of pence or cents: £12.50 is `1250`. |

## 1. Gaps in the brief, and how I filled them

The brief leaves some rules open. These are my choices, most important first.

### Payment
- One payment try per order.
- If it fails, the order closes. "Try again" makes a new order with the same items.
  Why: each order has one clear story (one payment, one result). The new order checks stock, prices and the coupon again, so nothing old is reused by mistake.
- 10 minutes to start paying (the brief's rule). After Pay, the bank gets 15 more minutes.
  Why: with Open Banking the customer approves in their banking app, and that can take minutes. Expiring at exactly 10 minutes could cancel an order while the money is on its way.
- Bank silent for 15 minutes? We ask the bank once. Still no answer: the order expires. Longest wait: 25 minutes.
- Money arrives after the order expired, was cancelled, or was marked failed? We refund it automatically.

### Money and tax
- Line price = price × quantity, minus the discount, plus VAT.
- VAT is added after the discount (UK rule).
- VAT depends on the delivery country: GB 20%, IE 23%.
- Rounding: to the nearest penny. Half a penny goes up.
- The currency comes from the customer: GBP or EUR.
- No price in that currency? The product cannot be added.
- Screens show prices with VAT. The database stores them without VAT, like the brief.

### Stock
- Stock goes down when the order is created.
- It goes back up if the order expires, fails, or is cancelled.
- Some products can be sold when stock is 0. Then stock goes below 0 and the customer sees "Ships later".
- A refund does not change stock. Money back is not a product return.

### Coupons
- An open order holds the coupon. Another order cannot use it.
- The coupon is used up when the order is paid.
- It is free again if the order closes without payment.
- A coupon for "furniture" only discounts furniture items.

### Refunds and emails
- Full refund only. One per order. Only for paid orders.
- Refund: up to 3 tries. Then "failed", and support must help.
- Email: up to 5 tries, with a longer pause each time. Then "failed". The order stays paid.

### Cancel
- The customer can cancel before paying.
- After clicking Pay, they can cancel only if the bank is slow (more than 2 minutes).
- If the bank pays after that, we refund automatically.

### Customers
- We find the customer by email only. Login is out of scope in the brief.
- Paid order: `completedOrdersCount` + 1.
- Expired, failed or cancelled order: `abandonedOrdersCount` + 1.
- A refund changes neither count.
- No real data files were given. So I wrote **sample data**: 3 customers and 9 products in `seed/`.
- The sample files use the same shape and field names as the brief (`discountCoupons`, `priceList.gbpMinor`, `priceList.eurMinor`). So the real customer and product files can replace them with no code change.

## 2. Key technical decisions

Most important first.

### 1. PostgreSQL as the single source of truth, with transactions and row locks.
It stores orders, stock, coupons, payments, refunds, and the jobs.
Every status change locks the order row (`SELECT ... FOR UPDATE`).
Example: two customers buy the last chair at the same second. Only one gets it.

### 2. Outbox pattern for emails and refunds.
Example: the webhook marks an order "paid". In the same transaction, we insert a `send_confirmation_email` job.
If the server crashes right after, the job is still there. The email is not lost,
and the payment never waits for the email server.

### 3. Expiry runs in the worker (a sweep every 30 seconds), not in the browser.
It uses `FOR UPDATE SKIP LOCKED`, so two workers never expire the same order.
Expiry still works if the customer closes the page or the server restarts.

### 4. Webhooks are signed and deduplicated.
Each webhook has an HMAC signature (made with a shared secret). A fake message fails the check.
Each event id is saved once (unique constraint). A repeated event is ignored and answered 200.
Statuses only move forward, so a late "pending" after "paid" changes nothing.

### 5. Money in minor units (integers).
Why: JavaScript decimals are not exact. `0.1 + 0.2` gives `0.30000000000000004`.

### 6. Jobs are "at least once", so every job handler is idempotent.
Example: the worker sends a refund, then crashes before marking the job "done".
After a timeout, another worker runs the job again.
It sends the same refund id (the idempotency key), so the bank pays only once.
The email handler skips an email that is already marked sent.

### 7. Modular monolith: one codebase, two processes (API and worker).
The API is stateless, so it can run as many copies behind a load balancer.
The worker does slow work (emails, refunds, timers) and scales on its own.

### 8. Two timers.
- Timer 1: 10 minutes to start paying (from the brief).
- Timer 2: after the customer clicks Pay, 15 minutes for the bank to answer.

Why: a customer who is in their bank app at minute 9 should not lose the order at minute 10.

### 9. A fake bank, as a separate small app.
It acts like a real Open Banking provider: payment page, signed webhooks, refunds, slow answers.
So the real code path (HTTP client + webhook handler) is tested, not a mock.

## 3. Known limitations

Most important first.

### No login.
Anyone who knows an email can act as that customer. It is a demo identity, not real security.
- Now: login is out of scope. The web app sends the email in the `X-Customer-Email` header (never in the URL, so it is not in logs). Every order route checks that the order belongs to that email. If not, it answers 404, the same as an unknown order, so nobody can find out which order ids exist. Test I-44.
- Production: add login (JWT or session). Take the user id from the token, add `user_id` on orders, and check it on each route (the same check, with the user id instead of the email).

### Logs only, no alerts.
Logs already hide emails and secrets.
- Production: add alerts for failed jobs, failed refunds, and errors.

### The rate limit lives in the server's memory.
(Rate limit = max 10 payment tries per minute from one computer, to stop abuse.)
- Now: fine, because we run one API server.
- Production: with many API servers, keep the count in a shared place, like Redis.

### The fake bank is simple.
- Now: it shows success, failure, a slow bank, and repeated webhooks. Refunds answer at once.
- Production: use the real provider. Refund results also come by webhook.

### One email could be sent twice.
This happens only if the worker crashes in the exact second after sending.
- Now: OK. Two emails are better than zero.
- Production: use an email provider that supports an idempotency key.

### The outbox is a database table, polled every second.
- Now: simple and safe for this size.
- Production: if traffic grows a lot, move to a real queue service, like AWS SQS.

### The server runs TypeScript directly (with a tool called `tsx`).
- Now: simpler for a demo.
- Production: build to JavaScript first. It starts faster.

## 4. Technology choices

| Tool | What it does | Why I chose it |
|---|---|---|
| Node + TypeScript | Backend language | Asked by the brief. Types catch mistakes early. |
| Express 5 | Small web server library | Simple and very well known. |
| Zod | Checks the data we receive | One check, shared by frontend and backend. |
| `pg` + plain SQL | Talks to the database | I see every query. For money, I want full control. |
| PostgreSQL 16 | Database | Safe for money. Can also hold the jobs. |
| React 19 + Vite | Frontend and build tool | Asked by the brief. Vite starts fast. |
| TanStack Query | Loads data from the API | Refreshes the order status while we wait for the bank. |
| Tailwind CSS | Styling | Fast to build. Easy for mobile and desktop. |
| Vitest, Supertest, Playwright | Tests | Small tests, API tests, and real browser tests. |
| Mailpit | Fake email inbox | You can open it and read the emails. |
| Docker Compose | Starts all parts | One command starts the 6 parts of the app. |

**Options I did not choose:**
- An ORM like Prisma: faster to write, but it hides the exact SQL and row locking.
- MongoDB: less safe for this kind of money logic.
- Next.js: not needed. We don't render pages on the server.
