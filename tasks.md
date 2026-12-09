# tasks.md

Status: [ ] to do · [x] done · [!] blocked.
Priority (MoSCoW): **M** = Must (the brief fails without it) · **S** = Should (clear value, cheap) · **C** = Could (bonus, only if time).
Order = Musts first, then Shoulds, then Coulds, and each task only needs earlier tasks. If the loop stops early, what is missing is the least important part.
IDs in brackets link to spec.md / docs/for-ai/strategy (F*, N*, D-*, U-*, I-*, E-*).
Every "Done when" also means: `npm run test:ci` is green (from T02 on).

## Phase 1: Foundation (M)

- [x] T01: Monorepo setup with test runner
  - Priority: M
  - What: npm workspaces (apps/server, apps/fake-bank, apps/web placeholder, packages/shared), TypeScript strict base config, ESLint + Prettier, Vitest. Root scripts: lint, typecheck, test:unit, test:ci (= lint + typecheck + test:unit for now). .gitignore (node_modules, dist, .env, logs/, test-results/, playwright-report/), .env.example from spec section 4. One sample unit test in packages/shared.
  - Files: package.json, tsconfig.base.json, eslint.config.js, .prettierrc, vitest config, packages/shared/*, .env.example
  - Depends on: none
  - Done when: `npm install && npm run test:ci` passes

- [x] T02: Config, clock, DB, migrations, integration test harness
  - Priority: M
  - What: apps/server/src/config.ts (Zod env), clock.ts (real + fake clock), db pool + `withTransaction()` helper, migration runner + 001_init.sql with ALL tables of spec section 5 (constraints: unique order_id on payment_attempts and refunds, unique reference, unique (customer_id, code)). Scripts db:migrate, db:reset (drops + migrates DATABASE_URL_TEST). Vitest integration config (test:int) that resets the test DB once per run. Add test:int to test:ci.
  - Files: apps/server/src/{config,clock}.ts, src/db/*, src/db/migrations/001_init.sql, apps/server/test/setup.ts, test/db.test.ts
  - Depends on: T01
  - Done when: `npm run db:migrate && npm run test:int` passes (test checks every table exists)

- [x] T03: Seed data
  - Priority: M
  - What: if seed/customers.json or seed/products.json is missing, create sample data per spec section 13 (brief structure, camelCase). seed.ts upserts customers, coupons, products (idempotent). Script db:seed.
  - Files: seed/*.json, apps/server/src/db/seed.ts, test/seed.test.ts
  - Depends on: T02
  - Done when: `npm run db:seed && npm run db:seed && npm run test:int` passes (test: seeding twice gives the same row counts) [D1]

## Phase 2: Pure business rules (M)

- [x] T04: Money and pricing
  - Priority: M
  - What: money.ts (roundHalfUp with integers, format helper), pricing.ts (lines, discount by category, VAT per line, totals) exactly as spec section 7.
  - Files: packages/shared/src/{money,pricing}.ts + tests
  - Depends on: T01
  - Done when: `npm run test:unit` passes with U-01, U-02, U-03, U-04

- [x] T05: Coupon and input rules
  - Priority: M
  - What: coupon eligibility function returning ok or a reason code + customer message (spec 7). Quantity / items Zod schemas (1..99, at least 1 line, no duplicate productId).
  - Files: packages/shared/src/{coupons,schemas}.ts + tests
  - Depends on: T04
  - Done when: `npm run test:unit` passes with U-05, U-08

- [x] T06: State table, labels and actions
  - Priority: M
  - What: states.ts with assertMove for order payment_status, attempt, refund (spec 6). labels.ts: from (payment_status, attempt, refund, email) -> {text, colour, message, actions}, texts word for word from docs/for-ai/design/status-labels.md.
  - Files: packages/shared/src/{states,labels}.ts + tests
  - Depends on: T01
  - Done when: `npm run test:unit` passes with U-06, U-07

## Phase 3: Orders API (M)

- [x] T07: API skeleton, session and products
  - Priority: M
  - What: Express app factory (createApp(deps) for tests), JSON error handler (no internals), Zod validate middleware, GET /health, POST /api/session, GET /api/products?email= (price incl. VAT for display, availability label, maxQuantity).
  - Files: apps/server/src/{api,app}.ts, src/http/*, src/modules/catalogue/*, test/catalogue.test.ts
  - Depends on: T03, T04
  - Done when: `npm run test:int` passes (unknown email message, product without EUR price, Ships later / Sold out / Only N left) [F1, F2]

- [x] T08: Quote endpoint
  - Priority: M
  - What: POST /api/quote returns full breakdown + coupon message, uses DB prices only, changes nothing.
  - Files: src/modules/orders/{routes,service,repo}.ts, test/quote.test.ts
  - Depends on: T05, T07
  - Done when: `npm run test:int` passes (totals equal pricing.ts, client price ignored)

- [x] T09: Create order
  - Priority: M
  - What: POST /api/orders in one transaction: hold coupon atomically, decrease stock atomically (backorder rule), reference generator, order + lines snapshot, event `created`, payment_deadline_at = now + Timer 1.
  - Files: src/modules/orders/*, test/orders-create.test.ts
  - Depends on: T06, T08
  - Done when: `npm run test:int` passes with I-01, I-02, I-14 [N3, N10, F6, F8]

- [x] T10: List and detail
  - Priority: M
  - What: GET /api/orders?email= and GET /api/orders/:id (lines, totals, statuses, label, actions, deadlines, serverNow, events, email status). Unknown id -> 404.
  - Files: src/modules/orders/*, test/orders-read.test.ts
  - Depends on: T09
  - Done when: `npm run test:int` passes (list shows only this email's orders, detail label = "Awaiting payment") [F20, F21, D-07 #13]

- [x] T11: Cancel order and shared release code
  - Priority: M
  - What: one `closeOrder(tx, order, to, reason)` function (stock back, coupon freed, abandoned +1, event), used by cancel now and by expiry/failed later. POST /api/orders/:id/cancel.
  - Files: src/modules/orders/*, test/orders-cancel.test.ts
  - Depends on: T10
  - Done when: `npm run test:int` passes with I-11 [F9b, D-09]

## Phase 4: Background work and payments (M)

- [x] T12: Outbox jobs and worker skeleton
  - Priority: M
  - What: jobs module: enqueue(tx,...), claimNext() with FOR UPDATE SKIP LOCKED, markDone, markRetry (backoff RETRY_BASE_MS * 2^attempts), markFailed. worker.ts: loop that polls jobs + runs sweeps, graceful stop on SIGTERM. Handlers registry.
  - Files: src/modules/jobs/*, src/worker.ts, test/jobs.test.ts
  - Depends on: T02
  - Done when: `npm run test:int` passes (2 workers in parallel never claim the same job; failed job retried later) [N1, N2]

- [x] T13: Expiry sweep (Timer 1)
  - Priority: M
  - What: sweep expires pending orders after payment_deadline_at with SKIP LOCKED + closeOrder (to expired). Uses clock.now().
  - Files: src/modules/payments/sweep.ts, test/expiry.test.ts
  - Depends on: T11, T12
  - Done when: `npm run test:int` passes with I-06, I-13 [F13, N1, N4]

- [x] T14: Fake bank (Demo Bank)
  - Priority: M
  - What: apps/fake-bank per spec section 9: POST/GET payments, authorise page (Approve / Decline / Leave pending), signed webhooks with retry, POST /refunds with "refunds fail" mode, control panel (resend webhook, send late completed). Signing helpers sign/verify in packages/shared/src/webhook-signature.ts.
  - Files: apps/fake-bank/src/*, packages/shared/src/webhook-signature.ts + tests
  - Depends on: T01
  - Done when: `npm run test:unit -- webhook-signature && npm -w apps/fake-bank test` pass (U-09 signature part)

- [x] T15: Pay
  - Priority: M
  - What: POST /api/orders/:id/pay per spec 7 (lock, idempotent, one attempt per order, call bank through a BankClient interface, Timer 2 deadline). Tests run the fake bank app in-process.
  - Files: src/modules/payments/*, test/pay.test.ts
  - Depends on: T13, T14
  - Done when: `npm run test:int` passes with I-12 [N9, D-01, D-02]

- [x] T16: Bank webhook
  - Priority: M
  - What: POST /webhooks/bank: raw body signature check, dedupe by eventId in the same transaction, order/amount/currency check, forward-only moves. paid side effects: coupon used, completed +1, email job + emails row, event. failed: closeOrder(failed).
  - Files: src/modules/payments/webhook.ts, test/webhook.test.ts
  - Depends on: T15
  - Done when: `npm run test:int` passes with U-09 (rest), I-04, I-05, I-09 [F14, N14, D-06]

- [x] T17: Late payment, Timer 2 and the expiry race
  - Priority: M
  - What: completed on an expired order -> attempt completed + refund (late_payment) + process_refund job, same transaction. Sweep for processing orders past bank_deadline_at: ask bank status, then paid or expired.
  - Files: src/modules/payments/*, test/late-payment.test.ts
  - Depends on: T16
  - Done when: `npm run test:int` passes with I-07, I-08 [F15, D-01]

- [x] T18: Confirmation email
  - Priority: M
  - What: send_confirmation_email handler: render text + HTML email (reference, lines, discount, VAT, total), Nodemailer to SMTP. Retries up to EMAIL_MAX_ATTEMPTS, then emails.status failed + event. Honour simulator setting email_fails. Tests use a fake mail transport.
  - Files: src/modules/email/*, test/email.test.ts
  - Depends on: T16
  - Done when: `npm run test:int` passes with I-10 [F16, N5]

- [x] T19: Refunds
  - Priority: M
  - What: POST /api/orders/:id/refund (paid only, unique per order, idempotent) + process_refund handler (requested -> processing -> refunded | failed, retries, bank POST /refunds). Stock and coupon unchanged.
  - Files: src/modules/refunds/*, test/refunds.test.ts
  - Depends on: T17
  - Done when: `npm run test:int` passes with I-03 + "refund fails after retries never shows refunded" [F17-F19, D-05]

- [x] T20: Try again
  - Priority: M
  - What: POST /api/orders/:id/try-again for failed/expired/cancelled orders: new order with same items + coupon (normal create rules), retry_of_order_id set, response lists price/stock changes.
  - Files: src/modules/orders/*, test/try-again.test.ts
  - Depends on: T19
  - Done when: `npm run test:int` passes (changed price is reported) [D-02]

- [x] T21: Dev endpoints for the simulator
  - Priority: M
  - What: GET /api/dev/jobs, GET /api/dev/emails, GET/PUT /api/dev/settings, only when ENABLE_DEV_ENDPOINTS=true (404 otherwise).
  - Files: src/modules/sim/*, test/dev.test.ts
  - Depends on: T18
  - Done when: `npm run test:int` passes (endpoints 404 when disabled) [D4]

## Phase 5: Web app (M)

- [x] T22: Web setup, layout and Email screen
  - Priority: M
  - What: Vite + React + Router + TanStack Query + Tailwind v4 with tokens from docs/for-ai/design/tokens.css, Montserrat. Header with docs/for-ai/design/logo.svg, "Orders demo", the "not an official Fena product" line, nav. API client. Screen 01 Email. Playwright config: Chromium desktop + phone (375px), webServer starts api, worker, fake-bank, web with short-timer env (PAYMENT_WINDOW_SECONDS=20, BANK_WINDOW_SECONDS=15, BANK_SLOW_NOTICE_SECONDS=3, SWEEP_INTERVAL_MS=1000, RETRY_BASE_MS=200), global setup resets + seeds the test DB. Run `npx playwright install chromium` if browsers are missing.
  - Files: apps/web/*, playwright.config.ts, e2e/global-setup.ts, e2e/email.spec.ts
  - Depends on: T10
  - Done when: `npx playwright test e2e/email.spec.ts` passes with E-02

- [x] T23: Products and basket
  - Priority: M
  - What: Screen 02 per design: product cards, price incl. VAT in customer currency, labels, quantity, basket (kept in state + localStorage).
  - Files: apps/web/src/pages/Products*, components/*, e2e/products.spec.ts
  - Depends on: T22
  - Done when: `npx playwright test e2e/products.spec.ts` passes with E-03, E-04

- [x] T24: Review, coupon and create order
  - Priority: M
  - What: Screen 03: lines, coupon field with all messages (via /api/quote), discount, "Includes VAT", total, Create order (loading state, one click = one order), stock-changed error updates basket.
  - Files: apps/web/src/pages/Review*, e2e/review.spec.ts
  - Depends on: T23
  - Done when: `npx playwright test e2e/review.spec.ts` passes with E-05, E-06, E-07

- [x] T25: Awaiting payment and cancel
  - Priority: M
  - What: Screen 04: "mm:ss left, pay before HH:MM" from server deadline (uses serverNow offset), Pay with bank, Cancel order, polling every 2 s.
  - Files: apps/web/src/pages/OrderPay*, e2e/awaiting.spec.ts
  - Depends on: T24, T15
  - Done when: `npx playwright test e2e/awaiting.spec.ts` passes with E-08, E-09

- [x] T26: Choose bank, Demo Bank, back from bank
  - Priority: M
  - What: Screen 05 choose bank (Demo Bank + others note, QR on desktop) -> redirect to fake bank -> screen 05b "Payment processing" + "taking longer" text. Failed -> "Payment failed" + Try again.
  - Files: apps/web/src/pages/{ChooseBank,PaymentReturn}*, e2e/bank.spec.ts
  - Depends on: T25, T20
  - Done when: `npx playwright test e2e/bank.spec.ts` passes with E-10, E-11

- [x] T27: My orders and order detail
  - Priority: M
  - What: Screen 06 list (table desktop, cards mobile, empty state) and 07 detail (label, message, actions, lines, totals, event history, email note).
  - Files: apps/web/src/pages/{Orders,OrderDetail}*, e2e/orders.spec.ts
  - Depends on: T26
  - Done when: `npx playwright test e2e/orders.spec.ts` passes with E-18

- [x] T28: Refund UI and happy-path smoke test
  - Priority: M
  - What: refund confirm text, refund timeline (requested, processing, refunded / failed + support text). E-01 full happy path incl. email in Mailpit (Mailpit API :8025). Add `test:e2e:smoke` (E-01 only) to test:ci; add `test:full` (= test:ci + all e2e).
  - Files: apps/web/src/components/Refund*, e2e/smoke.spec.ts, e2e/refund.spec.ts, package.json
  - Depends on: T27, T21
  - Done when: `npm run test:ci && npx playwright test e2e/refund.spec.ts` passes with E-01, E-15, E-16

- [x] T29: Time and failure states in the UI
  - Priority: M
  - What: show Expired without refresh, bank silent -> status check result, "Paid late, refunding", "Email not sent" note. Use fake bank control panel endpoints and dev settings in tests.
  - Files: apps/web/src/*, e2e/states.spec.ts
  - Depends on: T28
  - Done when: `npx playwright test e2e/states.spec.ts` passes with E-12, E-13, E-14, E-17

- [x] T30: Simulator page
  - Priority: M
  - What: /simulator ("demo tools"): outbox jobs table, emails table, toggles email_fails / refunds_fail, links to Mailpit and Demo Bank control panel.
  - Files: apps/web/src/pages/Simulator*, e2e/simulator.spec.ts
  - Depends on: T28
  - Done when: `npx playwright test e2e/simulator.spec.ts` passes (toggle changes setting) [D4]

- [x] T31: Mobile and error safety pass
  - Priority: M
  - What: check all screens at 375px vs docs/for-ai/design/png/Mobile.png; touch targets 44px; errors never show internals.
  - Files: apps/web/src/*, e2e/mobile.spec.ts, e2e/errors.spec.ts
  - Depends on: T29
  - Done when: `npx playwright test e2e/mobile.spec.ts e2e/errors.spec.ts` passes with E-19, E-20 [N22, N15]

- [x] T32: Restart safety
  - Priority: M
  - What: E2E that stops the worker mid-flow and restarts it: pending order still expires, queued email still sent.
  - Files: e2e/restart.spec.ts (+ small helpers)
  - Depends on: T29
  - Done when: `npx playwright test e2e/restart.spec.ts` passes with E-21 [N4]

- [x] T33: Docker compose and README setup
  - Priority: M
  - What: Dockerfile per app (server used by api + worker), docker-compose.yml (postgres, mailpit, api, worker, fake-bank, web) with healthchecks; api runs migrate + seed on start. README: requirements, `docker compose up --build`, URLs, `npm run dev`, tests, seed. Script scripts/check-compose.mjs checks services, ports and env names (Docker is not available inside the loop: write "human must run docker compose up" in progress.md).
  - Files: docker-compose.yml, apps/*/Dockerfile, .dockerignore, README.md, scripts/check-compose.mjs
  - Depends on: T31
  - Done when: `node scripts/check-compose.mjs && npm run test:full` passes [D2, N21, E-22 partly]

## Phase 6: Should

- [x] T34: Structured logs with privacy
  - Priority: S
  - What: pino logger with request id, redact emails/secrets (N15), log every status change with order id (N24).
  - Files: apps/server/src/logger.ts, test/logger.test.ts
  - Depends on: T33
  - Done when: `npm run test:ci` passes (test: email and secret are redacted)

- [x] T35: Idempotency-Key on create order
  - Priority: S
  - What: optional Idempotency-Key header on POST /api/orders: same key + same customer = same order returned (double click, network retry).
  - Files: migration 002, src/modules/orders/*, test/idempotency.test.ts
  - Depends on: T33
  - Done when: `npm run test:int` passes [N9]

## Phase 7: Could (DevOps bonus)

- [x] T36: Rate limit on Pay
  - Priority: C
  - What: 10 requests/min per IP on POST /pay, friendly 429 message.
  - Files: src/http/rate-limit.ts, test/rate-limit.test.ts
  - Depends on: T33
  - Done when: `npm run test:int` passes [N18]

- [x] T37: GitHub Actions CI
  - Priority: C
  - What: .github/workflows/ci.yml: on push, Postgres + Mailpit services, `npm ci`, migrate, `npm run test:ci`, cache npm. Second workflow full.yml: manual button (workflow_dispatch) runs `npm run test:full`, uploads Playwright report.
  - Files: .github/workflows/{ci,full}.yml
  - Depends on: T33
  - Done when: `node -e "for (const f of ['ci','full']) require('yaml').parse(require('fs').readFileSync('.github/workflows/'+f+'.yml','utf8'))"` passes (install `yaml` as dev dependency)

- [x] T38: Production-style images
  - Priority: C
  - What: multi-stage Dockerfiles (build then slim runtime, non-root user, `npm ci --omit=dev`), HEALTHCHECK, graceful shutdown on SIGTERM for api and worker.
  - Files: apps/*/Dockerfile, src/{api,worker}.ts
  - Depends on: T33
  - Done when: `node scripts/check-compose.mjs && npm run test:ci` passes (human checks `docker compose build` in the morning)

## Phase 8: After the loop (human review)

- [x] T39: Make the web UI match the design (parent; full spec: docs/for-ai/ui-spec.md)
  - Decisions (7 Dec, ui-spec.md section 5): plain logo mark, fake bank in scope, add outcome titles, no refund-processing history line.
  - Why: on 7 Dec the running app was compared with docs/for-ai/design/png. Colours, font, status words and colours match (tokens.css). The page layouts do not: the loop built screens from the task text, not from the pictures.
  - Rules: docs/for-ai/ui-spec.md section 0 (PNG wins, 1280px desktop / 375px mobile, texts from labels.ts, keep disclaimer + Demo tools, no logic changes).
  - Done when: T39a to T39j are done, `npm run test:local` and `npm run test:local:full` green.

- [x] T39a: Shared parts (header, eyebrow, card, buttons, badge with dot, info boxes)
  - Design: Main.png, header of every Desktop PNG, Mobile.png headers. Spec: ui-spec.md section 2
  - Files: apps/web/src/components/*, index.css
  - Includes: page frame (no vertical centring), footer with disclaimer + Demo tools, nav "Products" not "Shop", logo per decision 1
  - Done when: header shows email chip + basket count; LabelBadge has a dot; screenshots match on 02 header at 1280/375

- [x] T39k: Screenshot script
  - Spec: ui-spec.md section 4. Script makes one order per status through the API + Demo tools
  - Files: e2e/ui-check.spec.ts, package.json (ui:check)
  - Depends on: T39a
  - Done when: `npm run ui:check` saves every screen at 1280 and 375 to test-results/ui-check/ (not in test:ci/test:full, no seed change)

- [x] T39b: 01 Email. Design: Desktop-01-Email.png, M1. Spec: section 3/01. Depends on: T39a
- [x] T39c: 02 Products. Design: Desktop-02-Products.png, M2. Spec: section 3/02. Depends on: T39a
- [x] T39d: 03 Review. Design: Desktop-03-Review.png, M3. Spec: section 3/03. Data gap: add discountMinor per line to the quote. Depends on: T39a
- [x] T39e: 04 Countdown. Design: Desktop-04-Countdown.png, M4. Spec: section 3/04. Depends on: T39a
- [x] T39f: 05 Choose bank + fake bank page. Design: Desktop-05-Bank.png, M5, M6. Spec: section 3/05. Depends on: T39a
- [x] T39g: 05b Back from bank. Design: Desktop-05b-Processing.png, M7. Spec: section 3/05b. Depends on: T39a
- [x] T39h: 06 My orders table. Design: Desktop-06-Orders.png, M8. Spec: section 3/06. Data gap: itemCount + itemsSummary in GET /api/orders (pure function in shared). Depends on: T39a
- [x] T39i: 07 Order detail + refund. Design: Desktop-07-Detail.png, M9. Spec: section 3/07. Data: history texts in labels.ts; refund-processing event per decision 4. Depends on: T39a
- [x] T39j: 08 States check. Design: Desktop-08-Messages.png. Spec: section 3/08 (13 states). Depends on: T39b to T39i
  - Each screen task: "Done when" = screenshots side by side at 1280 and 375 checked by the human, 44px targets, E2E selectors updated (not weakened), `npm run test:local` green.
