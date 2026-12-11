# spec.md: Orders module (Fena take-home)

One file with everything that was decided. If this file and the code disagree, this file wins.
Source docs (more detail, same decisions): docs/for-ai/strategy/requirements.md (F*, N*, D* IDs), docs/for-ai/strategy/decisions.md (D-01..D-10), docs/for-ai/strategy/test-plan.md (U-*, I-*, E-* IDs), docs/for-ai/strategy/architecture.md, docs/for-ai/design/ (screens, tokens, labels).

## 1. Goal
An e-commerce **Orders module**. Customers and products already exist (seed data). A customer:
enters email -> sees products in their currency -> builds a basket -> applies a coupon -> reviews -> creates an order -> has 10 minutes to pay by bank (simulated Open Banking) -> gets a confirmation email -> can request a full refund. Orders list + detail show statuses and the actions allowed now.
Runs locally. Built as if it will run on many servers in production.

Out of scope: login/sign-up/roles, customer and product management, partial refunds, order editing, real banks/payments/emails, chargebacks, fraud, reconciliation reports.

## 2. Stack (fixed, do not change)
- Node.js 24, TypeScript (strict), npm workspaces monorepo.
- API: Express 5 + Zod (input validation). DB access: `pg` with parameterised SQL only (no ORM). Reason: row locks, `FOR UPDATE SKIP LOCKED` and transactions must be visible and explainable.
- Migrations: plain numbered `.sql` files + a tiny runner script (`npm run db:migrate`).
- DB: PostgreSQL 16. It is the source of truth AND the job queue (outbox table).
- Worker: separate Node program (same codebase as API) for timers, emails, refunds.
- Fake bank: separate small Express app (own port), with simple server-rendered HTML pages.
- Email: Nodemailer (SMTP) -> Mailpit (local fake inbox, UI on :8025).
- Web: React 19 + Vite + TypeScript + React Router + TanStack Query + Tailwind CSS v4 (theme from docs/for-ai/design/tokens.css).
- Tests: Vitest (unit + integration with Supertest on a REAL Postgres test DB), Playwright (E2E, Chromium, desktop + one phone size).
- Lint/format: ESLint + Prettier. Typecheck: `tsc --noEmit`.

## 3. Folder structure
```
apps/server/      API + worker (one codebase, two entry points)
  src/api.ts            starts the HTTP API
  src/worker.ts         starts the worker loops
  src/config.ts         all env/config (Zod-validated)
  src/clock.ts          injected clock (now()) used everywhere
  src/db/               pool, transaction helper, migrations/*.sql, migrate.ts, seed.ts
  src/modules/catalogue/  customers + products read side
  src/modules/orders/     create, cancel, list, detail, pricing
  src/modules/payments/   pay, attempts, webhook, reconciliation
  src/modules/refunds/    request + process refunds
  src/modules/email/      confirmation email (outbox job handler)
  src/modules/jobs/       outbox: enqueue, claim (SKIP LOCKED), retry/backoff
  src/modules/sim/        simulator settings + dev endpoints
  test/                 integration tests (I-*)
apps/fake-bank/   simulated bank (Demo Bank)
apps/web/         React app
packages/shared/  pure code shared by server + web: money, pricing, state table, labels, types
e2e/              Playwright tests (E-*)
seed/             customers.json, products.json
docs/             design/, strategy/, ai-log.md
```
Each module has: `routes.ts` (HTTP), `service.ts` (business rules, transactions), `repo.ts` (SQL). Pure rules live in packages/shared and are unit tested.

## 4. Ports and env (.env.example, never commit .env)
web 5173 · api 3000 · fake-bank 4000 · Mailpit SMTP 1025 / UI 8025 · Postgres 5432.
`DATABASE_URL`, `DATABASE_URL_TEST`, `API_URL`, `WEB_URL`, `BANK_URL`, `WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`,
`PAYMENT_WINDOW_SECONDS=600` (Timer 1), `BANK_WINDOW_SECONDS=900` (Timer 2), `BANK_SLOW_NOTICE_SECONDS=120`,
`SWEEP_INTERVAL_MS=30000`, `JOB_POLL_INTERVAL_MS=1000`, `EMAIL_MAX_ATTEMPTS=5`, `REFUND_MAX_ATTEMPTS=3`, `RETRY_BASE_MS=2000`, `JOB_LOCK_TIMEOUT_SECONDS=300`,
`VAT_RATES={"GB":2000,"IE":2300}` (basis points), `ENABLE_DEV_ENDPOINTS=true` (false in production).
Tests and E2E use short timers through env (e.g. PAYMENT_WINDOW_SECONDS=8). No test waits real minutes.

## 5. Data model (PostgreSQL)
Money = integer minor units (`bigint`). Rates = basis points (2000 = 20%). Times = `timestamptz`.
- `customers`: id, name, email (unique, lower-case), delivery_country (GB|IE), order_currency (GBP|EUR), completed_orders_count, abandoned_orders_count.
- `coupons`: id, customer_id, code, expired, discount_percentage, category (furniture|electronics|null), held_by_order_id (null), used_by_order_id (null). Unique (customer_id, code).
- `products`: id, name, short_description, in_stock (can be negative = backorder), allow_selling_when_out_of_stock, category, gbp_minor (null), eur_minor (null).
- `orders`: id (UUID v4, unguessable), reference (unique, format `K7Q2-9XFD`: 8 chars from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, dash in the middle), customer_id, currency, delivery_country, vat_rate_bp, coupon_code (null), coupon_id (null), subtotal_minor, discount_minor, vat_minor, total_minor, payment_status, created_at, payment_deadline_at (created + Timer 1), bank_deadline_at (null), closed_at, retry_of_order_id (null), version.
- `order_lines` (snapshot, never changes): order_id, product_id, product_name, category, unit_price_minor, quantity, discount_minor, net_minor, vat_minor, line_total_minor.
- `payment_attempts`: id, order_id (UNIQUE: one attempt per order, D-02), bank_payment_id, status, amount_minor, currency, failure_reason, created_at, updated_at.
- `refunds`: id, order_id (UNIQUE: one refund per order, D-05), payment_attempt_id, amount_minor, currency, reason (customer_request|late_payment), status, attempts, last_error, created_at, updated_at.
- `webhook_events`: event_id (PK), type, received_at (dedupe, D-06).
- `jobs` (outbox): id, type (send_confirmation_email|process_refund), payload jsonb, status (pending|running|done|failed), attempts, max_attempts, run_after, last_error, locked_at, created_at.
- `emails`: id, order_id, to_email, subject, status (pending|sent|failed), attempts, last_error, sent_at.
- `order_events` (history, F22): id, order_id, type, data jsonb, created_at.
- `simulator_settings`: key, value (e.g. `email_fails`=false, `refunds_fail`=false). Read by worker. Changed from the Simulator page.

## 6. States (the state table, F25). Code: packages/shared/src/states.ts
Every status change goes through one function `assertMove(entity, from, to)`; anything else throws. Status only moves forward.

**Order `payment_status`**
| From | To | Trigger | Who |
|---|---|---|---|
| pending | processing | customer clicks Pay | API |
| pending | expired | Timer 1 ended (now >= payment_deadline_at) | worker sweep |
| pending | cancelled | customer cancels | API |
| processing | paid | bank says completed (webhook or status check) | API webhook / worker |
| processing | failed | bank says failed | API webhook |
| processing | expired | Timer 2 ended AND status check is not completed | worker sweep |
| processing | cancelled | customer cancels after BANK_SLOW_NOTICE_SECONDS since Pay (A08) | API |
Final: paid, failed, expired, cancelled. (Brief: "payment status must change to expired".)

**Payment attempt `status`**: initiated -> pending -> completed | failed; initiated -> completed | failed also allowed. Final: completed, failed.
**Refund `status`**: requested -> processing -> refunded | failed. Final: refunded, failed. (Retries happen inside processing.)

**Late payment (F15, D-01, A08):** bank says completed but order is already expired (or cancelled while the bank was slow) -> attempt = completed, order stays expired, create refund with reason `late_payment` in the same transaction. Label "Paid late, refunding".
**Race (I-07):** sweep and webhook both lock the order row (`SELECT ... FOR UPDATE`) first and re-read the status inside the transaction. Whoever is second sees the new status and follows the rules above. Never both paid and expired.

Side effects (same DB transaction as the status change):
- -> paid: coupon `used_by_order_id` = order, `held_by_order_id` = null; completed_orders_count +1; insert job `send_confirmation_email` + `emails` row; event `paid`.
- -> expired / failed / cancelled: put stock back (+qty for each line), free coupon (held_by = null); abandoned_orders_count +1; event.
- refund: stock NOT restored, coupon stays used (D-03, D-05).

## 7. Business rules
**Customer by email (D-07 #1, #2):** email first. Unknown email -> 404 with "We couldn't find a customer with this email. Check the spelling, or use the email from your account." (Leaks that an email exists: documented limitation, production needs login.) Email is trimmed + lower-cased.
**Products (F1, D-10):** price shown in customer's currency, INCLUDING VAT of the delivery country (display only; backend stores ex-VAT). No price in that currency -> "Not available in your currency", cannot add. Labels: in_stock <= 0 and allow_selling -> "Ships later" (orderable); in_stock <= 0 and not allow -> "Sold out" (cannot add); 0 < in_stock <= 5 -> "Only N left" and quantity max = in_stock (unless allow_selling).
**Quantity:** integer 1..99 (D-07 #9).
**Pricing (D-07 #3, #4, #5; N8). Code: packages/shared/src/pricing.ts, pure function.** Per line:
`gross = unit_price * qty`; `discount = roundHalfUp(gross * pct / 100)` if coupon applies to the line's category (coupon category null = all lines); `net = gross - discount`; `vat = roundHalfUp(net * vat_rate_bp / 10000)`; `line_total = net + vat`. Order totals = sums of lines. Currency from customer.order_currency, VAT rate from customer.delivery_country (GB 20%, IE 23%; GB+EUR allowed). Use integer maths only (no floats for money): e.g. roundHalfUp(a*b/c) = floor((2*a*b + c) / (2*c)) for non-negative ints.
**Coupons (F3, D-04):** customer types a code. Rejection reasons + messages:
- unknown or not this customer's: "We don't recognise this coupon code."
- expired: "This coupon has expired."
- held by another open order or already used: "This coupon is already used in another open order. Cancel that order to use it here." (used = "This coupon has already been used.")
- no matching item: "This coupon doesn't apply to any item in your basket."
- success: "<CODE> applied: <pct>% off <category> items." (or "off your order" when category null)
One coupon per order. Held at order creation (atomic `UPDATE coupons SET held_by_order_id=$1 WHERE id=$2 AND held_by_order_id IS NULL AND used_by_order_id IS NULL`), consumed on paid, freed on expired/failed/cancelled.
**Create order (F2, F6, F8, N10):** client sends ONLY email, [{productId, quantity}], couponCode?. Server loads prices and computes everything; client prices/totals/statuses are ignored. One transaction: hold coupon, decrease stock with `UPDATE products SET in_stock = in_stock - $q WHERE id=$id AND (in_stock >= $q OR allow_selling_when_out_of_stock)` (0 rows = refuse with "Sorry, only N <name> are left. We updated your basket. Please check the new total."), insert order + lines snapshot + event `created`. Several open orders per customer allowed (D-07 #8). Orders are immutable (F7).
**Cancel (F9b, D-09):** only when payment_status = pending. Otherwise 409 with clear text.
**Pay (D-01, D-02, N9):** only when pending and before deadline. Lock order; if an attempt exists -> return it (idempotent, message "Your payment is already in progress. Please wait for your bank; don't pay twice."). Else create attempt (initiated) + call fake bank `POST /payments` {amount, currency, reference, orderId, callbackUrl, returnUrl} -> bank_payment_id + authoriseUrl; order -> processing; bank_deadline_at = now + Timer 2; event. Return authoriseUrl. Rate limit Pay (N18, Could): 10/min per IP.
**Webhook (F14, N14, D-06):** `POST /webhooks/bank`. Header `X-Bank-Signature: t=<unix>,v1=<hex HMAC-SHA256(WEBHOOK_SECRET, t + "." + rawBody)>`. Refuse (401) if bad signature or t older than 5 min. Body {eventId, type: payment.pending|payment.completed|payment.failed, bankPaymentId, orderId, amountMinor, currency, failureReason?}. In ONE transaction: insert event_id into webhook_events (conflict = already processed -> 200 OK, do nothing); find attempt; check orderId + amount + currency match (mismatch -> 200, not paid, event `payment_flagged`, log warning); apply state rules; older status never overwrites newer (pending after completed ignored).
**Timer 2 / status check (D-01):** sweep finds processing orders with now >= bank_deadline_at, calls fake bank `GET /payments/:id`. completed -> paid. Anything else -> expired (+ attempt stays as is). A later completed webhook -> late payment refund.
**Expiry sweep (F13, N1, N2, N4):** worker every SWEEP_INTERVAL_MS: `SELECT id FROM orders WHERE payment_status='pending' AND payment_deadline_at <= now ORDER BY ... FOR UPDATE SKIP LOCKED LIMIT 50`, then expire each with the rules. Safe with 2 workers. Runs without any browser.
**Emails (F16, N5, D-07 #11):** job handler renders a confirmation email (reference, lines, discount, VAT, total, currency) and sends via SMTP. Failure -> retry with backoff (RETRY_BASE_MS * 2^attempt), max 5, then emails.status = failed + event `email_failed`; order stays paid. When simulator `email_fails` = true, the handler throws a temporary error (to demo/test).
**Refund (F17-F19, D-05):** `POST /orders/:id/refund` only when payment_status = paid and attempt completed. Insert refund (UNIQUE order_id; conflict -> return existing refund, idempotent) + job `process_refund` + event. Worker: requested -> processing, call fake bank `POST /refunds` {bankPaymentId, amountMinor, currency, refundId}; ok -> refunded (+event); error -> retry with backoff up to REFUND_MAX_ATTEMPTS, then failed (+event, log "alert support"). amount = paid amount always. Original payment row is never changed.
**Counters (F24):** in the same transaction as the status change (completed +1 on paid; abandoned +1 on expired/failed/cancelled; refund: no change).

## 8. API (JSON, all input validated with Zod; errors = {error:{code, message}} with no stack/SQL, N15, N23)
- `POST /api/session` {email} -> customer {name, deliveryCountry, currency, vatRateBp} (no counters, no coupons list: data minimisation N16)
- `GET /api/products?email=` -> products with display price incl. VAT, availability label, maxQuantity
- `POST /api/quote` {email, items, couponCode?} -> full price breakdown + coupon message (no DB change)
- `POST /api/orders` {email, items, couponCode?} -> order (201). Header `Idempotency-Key` optional.
- `GET /api/orders` with header `X-Customer-Email` -> list (this email only, newest first)
- Every `/api/orders/:id...` route needs the header `X-Customer-Email` (demo identity, not real login). Someone else's order, or no header, gets 404 `order_not_found` (review item 4).
- `GET /api/orders/:id` -> order detail: lines, totals, payment_status, attempt, refund, email status, events, `label` {text, colour, message}, `actions` [pay|cancel|refund|try_again|new_order], deadlines, serverNow
- `POST /api/orders/:id/cancel`, `POST /api/orders/:id/pay`, `POST /api/orders/:id/refund`
- `POST /api/orders/:id/try-again` -> new order with same items + coupon (after failed/expired/cancelled); response includes `changes` (price/stock) for the message (D-02)
- `POST /webhooks/bank`
- `GET /health` (api: DB reachable)
- Dev only (ENABLE_DEV_ENDPOINTS): `GET /api/dev/jobs`, `GET /api/dev/emails`, `GET/PUT /api/dev/settings`.
Labels + actions are computed on the server from packages/shared/src/labels.ts (one place, matches docs/for-ai/design/status-labels.md exactly) and returned to the web.

## 9. Fake bank (apps/fake-bank, "Demo Bank")
- `POST /payments` -> {bankPaymentId, authoriseUrl}. `GET /payments/:id` -> {status}. `POST /refunds` -> 200 ok or 500 when refunds_fail mode is on.
- `GET /authorise/:id` HTML page "Demo Bank": shows merchant "Orders demo", amount, reference; buttons **Approve**, **Decline**, **Leave pending (no answer)**. Approve/Decline: set status, send signed webhook to API (with retry 3x), redirect customer to returnUrl (in the bank tab, A21). Leave pending: send `payment.pending` webhook, redirect back.
- `GET /` control panel: list payments, buttons "Send completed webhook now" (late payment demo), "Send same webhook again" (duplicate demo), toggle "Refunds fail".
- Stores state in memory (it is a simulator; documented).

## 10. Web app (apps/web). Follow docs/for-ai/design/png/*.png and docs/for-ai/design/mockups/*.html closely.
Header: docs/for-ai/design/logo.svg + "Orders demo" + small line "Take-home demo for Fena by Mehdi · not an official Fena product". Nav: Shop, My orders, basket count.
Screens: 01 Email · 02 Products (cards, currency, labels, qty, basket) · 03 Review (lines, coupon field + messages, discount, "Includes VAT 20% (GB) £x", total, Create order) · 04 Awaiting payment ("09:42 left, pay before 14:52" from server deadline, Pay with bank, Cancel order) · 05 Choose your bank (Demo Bank + "other banks in a real integration", QR on desktop) -> the fake bank opens in a NEW tab and this tab goes to 05b, which updates by itself (if the browser blocks the tab: same-tab redirect, A21) · 05b Back from bank / Payment processing ("taking longer" text after BANK_SLOW_NOTICE_SECONDS) · 06 My orders (table from 1024px wide, cards below, empty state) · 07 Order detail (label, message, actions, lines, totals, refund timeline, email note, event history) · 08 Messages/states · Simulator page `/simulator` (outbox jobs, emails, toggles; link to Mailpit + fake bank) marked "demo tools".
Rules: status texts from API `label`; amounts formatted from minor units with Intl.NumberFormat; order detail refetches every 2 s while not final (so "Expired" appears without refresh); no disabled buttons, show short text instead; loading state on submit (one click = one request); 44px+ touch targets, 14px+ text; works at 375px, 768px, 1280px. Email is kept in localStorage (no login). Accessible: labels on inputs, focus ring, role="status" for live messages.

## 11. Tests (from docs/for-ai/strategy/test-plan.md; test names start with the ID, e.g. `I-01 last item [N3]`)
- `npm run test:unit` (Vitest, packages/shared + server pure code): U-01..U-09.
- `npm run test:int` (Vitest + Supertest + real Postgres on DATABASE_URL_TEST, migrated fresh, injected clock): I-01..I-14. Races with `Promise.all`.
- `npm run test:e2e:smoke` (Playwright): E-01.
- `npm run test:ci` = lint + typecheck + unit + int + E-01. Target < 2 min.
- `npm run test:full` = test:ci + all E-02..E-22 (Playwright starts api, worker, fake-bank, web with short timers via its webServer config; Mailpit + Postgres must already run).
Never skip, delete or weaken a test to get green.

## 12. Local run (humans)
`docker compose up --build` starts postgres, mailpit, api, worker, fake-bank, web; api runs migrations + seed on start (seed is idempotent). Also `npm run dev` for local development.

## 13. Seed data (D1)
`seed/customers.json` and `seed/products.json` follow the brief's structures exactly (camelCase, prices in minor units ex-VAT). No real data was provided (Mehdi confirmed 5 Dec): T03 creates sample data that covers: GB+GBP, IE+EUR, IE+GBP customers; expired coupon; category and null-category coupons; a product without EUR price; stock 0 with and without allowSellingWhenOutOfStock; low stock (2-3); at least 8 products in furniture, electronics and null category. `npm run db:seed` upserts (safe to run twice).

## 14. Docs the loop must NOT write
Mehdi writes himself: Technical decisions & assumptions, Production readiness, AI-usage write-up (docs/for-ai/ai-log.md is his log), architecture diagram text. The loop only writes README setup/run section and code comments.
