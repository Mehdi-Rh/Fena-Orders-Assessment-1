# Technical Decisions and Assumptions

The brief does not define every rule. Below are my choices, most important first. Each row has a "details" link to the full reason in the annex.

**Terms:** *webhook* = the bank calls our API with a result. *Outbox* = a "job to do later" saved in the same database transaction as the change. *Idempotent* = safe to run twice. *Minor units* = money as whole pence or cents (£12.50 = `1250`).

## Where I differ from the brief (short)

| Brief | What I built | Why |
|---|---|---|
| Unpaid orders expire after 10 min | 10 min to start paying, then 15 more min for the bank after Pay (max 25 min) | Open Banking approval in the banking app can be slow. Expiring at 10 min could cancel an order while the money is on its way. Late money is refunded automatically. |
| Payment can succeed or fail | One payment try per order; Try again makes a new order | One order = one clear story. Stricter than Stripe, which allows several tries on one payment; simpler and easier to audit. |
| Payment status values | Added "cancelled" (customer cancels before paying, or while the bank is slow) | A customer must be able to stop an order and free the stock and coupon at once. |

## 1. Gaps in the brief, and how I filled them

📖 **Read more:** [All rules with details](../annex/decisions-details.md#1-gaps-in-the-brief-and-how-i-filled-them)

| Topic | My rule | Details |
|---|---|---|
| **Payment tries** | One try per order. If it fails, the order closes and **Try again** makes a new order with the same items. **Why:** one order = one clear story, and the new order checks stock, prices and the coupon again. "Unknown" is not "failed": while the bank is silent the payment stays pending. | [details](../annex/decisions-details.md#payment) |
| **Timers** | **Differs from the brief.** Brief: 10 min unpaid. I keep 10 min to *start* paying. Once the customer clicks Pay, the bank gets 15 more minutes, because Open Banking can be slow (the customer approves in their banking app). If the bank is still silent, we ask it once; no answer, the order expires. Longest wait: 10 + 15 = 25 min. Money that arrives later is refunded automatically. | [details](../annex/decisions-details.md#payment) |
| **Late payment** | Money arriving after expiry, cancel or a failed payment (for example our bank call timed out) is refunded automatically. **Why:** we never keep money for an order we closed (usual practice for unmatched payments). | [details](../annex/decisions-details.md#payment) |
| **Cancel** | Allowed before paying, or after Pay if the bank is slow (over 2 minutes). | [details](../annex/decisions-details.md#cancel) |
| **Stock** | Taken when the order is created. Returned if it expires, fails or is cancelled. A refund does not return stock. Products that allow it can go below 0 ("Ships later"). | [details](../annex/decisions-details.md#stock) |
| **Coupons** | An open order holds the coupon. It is used up when paid and freed if the order closes unpaid. | [details](../annex/decisions-details.md#coupons) |
| **Tax and money** | Price × quantity, minus discount, then VAT (GB 20%, IE 23%). Each line is rounded to the nearest penny (half a penny goes up). Stored in minor units (whole pence), never floats: the payments industry standard, so no rounding errors. | [details](../annex/decisions-details.md#money-and-tax) |
| **Refunds** | Full only, once per order, paid orders only. A refund is a **new outgoing payment**, not a reversal, because Open Banking payments cannot be pulled back like card payments. It has its own status and id. 3 tries, then "failed" and support helps. | [details](../annex/decisions-details.md#refunds-and-emails) |
| **Emails** | 5 tries with growing pauses. A failed email never changes the order. | [details](../annex/decisions-details.md#refunds-and-emails) |
| **Customers** | Found by email only (no login). A paid order adds 1 to `completedOrdersCount`. An expired, failed or cancelled order adds 1 to `abandonedOrdersCount`. | [details](../annex/decisions-details.md#customers) |
| **Data** | No real data files were given, so I wrote sample data (3 customers, 9 products). It uses the same field names as the brief (`discountCoupons`, `priceList`), so real data files can replace it. | [details](../annex/decisions-details.md#customers) |

**One status field.** The order has one field, `payment_status` (it also holds "cancelled"). Payment tries and refunds are separate tables. There is no shipping status: payment is the only lifecycle in this brief, shipping is out of scope.

**Extras (not asked by the brief, kept because they are small):** Try again, Cancel, the bank simulator page, and a rate limit on Pay.

## 2. Key technical decisions

📖 **Read more:** [All 9 decisions with examples](../annex/decisions-details.md#2-key-technical-decisions)

1. **PostgreSQL holds everything, with transactions and row locks.** Example: two people buy the last chair at the same moment, and only one gets it. [more details](../annex/decisions-details.md#1-postgresql-as-the-single-source-of-truth-with-transactions-and-row-locks)
2. **Outbox for emails and refunds.** A crash cannot lose a job, and payment never waits for email. [more details](../annex/decisions-details.md#2-outbox-pattern-for-emails-and-refunds)
3. **Expiry runs in the worker** every 30 seconds, not in the browser. It survives restarts. [more details](../annex/decisions-details.md#3-expiry-runs-in-the-worker-a-sweep-every-30-seconds-not-in-the-browser)
4. **Webhooks are signed (HMAC, a code made with a shared secret), and each event id is saved once.** A fake or repeated message changes nothing. [more details](../annex/decisions-details.md#4-webhooks-are-signed-and-deduplicated)
5. **Jobs run at least once, so every job is idempotent.** A repeated refund uses the same refund id, so the bank pays once. [more details](../annex/decisions-details.md#6-jobs-are-at-least-once-so-every-job-handler-is-idempotent)
6. **Two programs:** the API and the worker. We can add more copies of each one separately. [more details](../annex/decisions-details.md#7-modular-monolith-one-codebase-two-processes-api-and-worker)
7. **A fake bank as a separate app**, so the real HTTP and webhook code is tested. [more details](../annex/decisions-details.md#9-a-fake-bank-as-a-separate-small-app)

## 3. Known limits

📖 **Read more:** [All limits with "now" and "production"](../annex/decisions-details.md#3-known-limitations)

| Limit | Production fix | Details |
|---|---|---|
| No login. The email in a header is a demo identity: every order route checks the order is yours, but anyone who knows an email can use it. | Add real login, check the user id from the token. | [details](../annex/decisions-details.md#no-login) |
| The rate limit (max 10 Pay clicks per minute) is kept in memory, so it only works with one API copy. | Keep the count in a shared store, such as Redis. | [details](../annex/decisions-details.md#the-rate-limit-lives-in-the-servers-memory) |
| Fake bank and email are simple. | Real providers. | [details](../annex/decisions-details.md#the-fake-bank-is-simple) |
| A crash right after sending can send one email twice. | Use an email provider that ignores duplicates. | [details](../annex/decisions-details.md#one-email-could-be-sent-twice) |
| Jobs are a database table, not a queue. | A real queue if traffic grows. | [details](../annex/decisions-details.md#the-outbox-is-a-database-table-polled-every-second) |
| Logs only, no alerts. | Alerts on failed jobs and refunds. | [details](../annex/decisions-details.md#logs-only-no-alerts) |

## 4. Not built

On purpose, to keep the scope of the brief:

- **Login.** Customers are found by email only. ([how I would add it](../annex/decisions-details.md#no-login))
- **A real queue** (like SQS). A Postgres job table gives the same safety at this size.
- **Several webhook endpoints** (one per bank or per event type). One endpoint is enough for one bank.
- **Multi-currency per customer.** Each customer pays in one currency (GBP or EUR), set by their country.
- **Shipping and delivery status.**

## 5. Technology

📖 **Read more:** [Why each tool, and what I did not choose](../annex/decisions-details.md#4-technology-choices)

Node + TypeScript, Express, plain SQL (no ORM, so I control locking), PostgreSQL, React + Vite, Vitest + Playwright, Docker Compose. I chose them because the brief asks for Node and React, and because they are fast and easy to read.
