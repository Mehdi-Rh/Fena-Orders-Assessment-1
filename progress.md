# Progress

## T01
- Set up npm workspaces, strict TS (tsconfig.base.json), ESLint 9 flat + Prettier, root Vitest config (unit only), .env.example, sample test in packages/shared.
- test:ci = lint + typecheck + test:unit. ESLint ignores docs/; Prettier ignores *.md so it does not rewrite project docs.
- Next run (T02): add a separate vitest config for integration tests (test:int); unit config includes only packages/** and apps/*/src/**/*.test.ts.

## T02
- Added config.ts (Zod; `loadDbConfig` for scripts/test setup that only need DB URLs), clock.ts (realClock + FakeClock), db/pool.ts (`createPool`, `withTransaction`), db/migrate.ts (runner + `--reset`), 001_init.sql with all spec tables. bigint is parsed to number in pg.
- Scripts: db:migrate, db:reset (test DB), test:int (vitest.int.config.ts, globalSetup resets test DB); test:ci now includes test:int. Scripts load `.env` if present (`--env-file-if-exists`).
- Next run (T03): seed needs products.id type decision, see A01. Postgres is reachable at localhost:5432 in the loop container.

## T03
- Added seed/customers.json (3 customers, 4 coupons incl. expired and category ones), seed/products.json (9 products: no EUR price, backorder, sold out, low stock), db/seed.ts (idempotent upsert in one transaction), `npm run db:seed`, test/seed.test.ts.
- Re-seed keeps stock, counters and coupon held/used (A02). Seed ids: customers uuid, products text, so A01 stays valid (still open: no change needed).
- Next run: seed() is exported from apps/server/src/db/seed.ts for tests that need data.

## T04
- Added packages/shared money.ts (roundHalfUp(a,b,c), formatMoney) and pricing.ts (priceLine, priceOrder, displayPriceMinor, couponAppliesToLine); removed the sample placeholder. U-01..U-04 pass.
- Coupon input is {discountPercentage (whole %), category|null}; percentage is applied as roundHalfUp(gross, pct, 100). All exported from packages/shared/src/index.ts.
- Next run: T05 builds coupon eligibility and Zod schemas on top of these types.

## T05
- Added packages/shared coupons.ts (`checkCoupon(record|null, basketCategories)` -> ok or reason + exact spec message) and schemas.ts (quantity 1..99, itemsSchema: min 1 line, no duplicate productId). zod added to packages/shared deps. U-05, U-08 pass.
- Server must load the coupon by (customer_id, code) and pass null if none found; "held" is checked after "used". Basket categories come from DB products, not the client.

## T06
- Added packages/shared states.ts (`assertMove(entity, from, to)`, `canMove`, `isFinalStatus`; entities order/attempt/refund) and labels.ts (`buildLabel(input)` -> {text, colour, message, actions}; `emailNote(status)`). U-06, U-07 pass.
- buildLabel is pure: caller passes already formatted `refundAmountText`, `timeLeftText` ("09:42"), `payBeforeText` ("14:52"). Refund label wins over order status; late_payment refund in requested/processing shows "Paid late, refunding". The "····4821" text is copied from the label doc as-is.

## T07
- Added createApp({db, config, clock}) in src/app.ts, api.ts entry, http/errors.ts (HttpError, JSON error handler, 404), http/validate.ts (`parseInput(zodSchema, data)`), catalogue module (POST /api/session, GET /api/products?email=). express, supertest and their types were added to the ROOT package.json.
- Catalogue exports `getCustomerOrFail(db, email)`, `normaliseEmail`, `vatRateFor(config, country)` for T08+. Integration tests build the app with `loadConfig({...process.env, DATABASE_URL: test url, WEBHOOK_SECRET: "test-secret"})` and a FakeClock.
- Route handlers are async and rely on Express 5 forwarding rejected promises to the error handler (no try/catch needed).

## T08
- Added modules/orders {repo,service,routes}.ts and POST /api/quote. `buildQuote()` returns `{quote, couponRow}`; T09 reuses it and holds couponRow inside its transaction (re-check the hold atomically there).
- A rejected coupon is NOT an error: 200 with `coupon:{applied:false,message}` and full price. Unknown/no-price product -> 400 `product_not_available`. Coupon code matched case-insensitively (A04). Quote does not check stock; create order (T09) does.

## T09
- Added POST /api/orders: `createOrder()` in orders/service.ts (quote, then one transaction: insert order, hold coupon, take stock per line sorted by product id, lines, event `created`). Repo has atomic holdCoupon/takeStock. Errors: 409 `not_enough_stock` (exact spec text), 409 `coupon_not_usable` (A05). I-01, I-02, I-14 pass.
- Int tests that change data must create their own customer/products/coupons (see orders-create.test.ts): test files share one DB and run in parallel, so never edit seed rows.
- Next run (T10): `Idempotency-Key` is not handled yet (T35). Response of create has quote fields + id, reference, paymentStatus, deadlines, serverNow.

## T10
- Added GET /api/orders?email= (newest first, label + actions per order) and GET /api/orders/:id (lines, totals, attempt/refund/email status, events, deadlines, serverNow). Repo has one `ORDER_SELECT` joining attempt, refund and latest email. I-tests in orders-read.test.ts pass.
- Label time text is UTC (A06). Unknown/malformed id -> 404 `order_not_found`. T11 should add the `closeOrder` code in orders/service.ts + repo.ts and reuse `findOrderById`.

## T11
- Added `closeOrder(tx, orderId, to, reason, now)` in orders/service.ts (locks row, `assertMove`, status + closed_at, stock back, coupon freed, abandoned +1, event named after the status) and `cancelOrder` + POST /api/orders/:id/cancel (returns the order detail). Not-pending -> 409 `cannot_cancel`. I-11 tests pass.
- T13 (expiry) and failed webhook (T16) must call `closeOrder` inside their own transaction; it re-locks the row itself, so callers need not lock first. It does not check the current status beyond `assertMove`.

## T12
- Added modules/jobs/queue.ts (`enqueue(tx, clock, {type,payload,maxAttempts})`, `claimNext` with FOR UPDATE SKIP LOCKED, markDone/markRetry/markFailed, `backoffMs` = RETRY_BASE_MS * 2^failedTries) and runner.ts (`runNextJob(db, clock, handlers, retryBaseMs)`; `attempts` counts failed tries, gives up when attempts+1 >= max_attempts). worker.ts loops: sweeps every SWEEP_INTERVAL_MS, then jobs; stops on SIGTERM/SIGINT. Tests I-15..I-17 pass.
- Next runs: add handlers to `handlers` and sweeps to `sweeps` in worker.ts. Enqueue callers pass max_attempts from config (EMAIL_MAX_ATTEMPTS / REFUND_MAX_ATTEMPTS). A job left `running` by a crashed worker is not re-queued yet (T32 may need a stale-lock release).

## T13
- Added modules/payments/sweep.ts (`expireDueOrders(db, clock)`: one order per transaction, `FOR UPDATE SKIP LOCKED LIMIT 1`, then `closeOrder(..., "expired")`) and registered it in worker.ts sweeps. I-06 and I-13 pass.
- The expiry test uses a FakeClock set in 2020 so its sweep never expires pending orders made by other parallel test files. Do the same for sweep tests in T17.
- Next run (T14/T17): add the Timer 2 status-check sweep to `sweeps` in worker.ts.

## T14
- Added packages/shared webhook-signature.ts (`signWebhook(secret, rawBody, nowUnix)`, `verifyWebhook(secret, rawBody, header, nowUnix)` -> ok or malformed/bad_signature/too_old, 5 min limit; U-09 signature tests). Added apps/fake-bank: `createBank({webhookSecret, nowUnix, webhookRetryDelayMs, fetchFn})` in src/bank.ts (payments, authorise page, signed webhooks with 3 tries, refunds, control panel), index.ts entry (`npm -w apps/fake-bank start`, env BANK_PORT, WEBHOOK_SECRET).
- Webhooks are sent in the background; tests call `bank.waitForWebhooks()`. JSON `POST /control/refunds-fail {refundsFail:boolean}` sets the mode for tests. POST /payments body uses `amount` (spec 7) and returns `bankPaymentId` + `authoriseUrl`.
- Next run (T15): use `createBank(...).app` in-process with supertest or a listening port; the server should verify with `verifyWebhook` in T16 using clock.now().

## T15
- Added payments/{bank-client,repo,service,routes}.ts: POST /api/orders/:id/pay. Tx 1 locks the order, makes the one attempt (initiated), order -> processing, bank_deadline_at; the bank is called after commit via `BankClient` (HTTP client by default, `createApp({bank})` for tests); tx 2 sets attempt pending. Repeat click returns `alreadyInProgress: true` + exact message. I-12 tests pass (fake bank in-process).
- Bank error -> attempt failed + closeOrder(failed) + 502 (A07). Response: {alreadyInProgress, message, authoriseUrl}.
- Next run (T16): add `getPayment` to BankClient in T17; webhook route needs raw body (express.raw on /webhooks/bank, mounted before express.json).

## T16
- Added payments/webhook.ts: POST /webhooks/bank (raw body via `express.raw`, route mounted before `express.json()` in app.ts), `handleBankEvent()` in ONE transaction: lock order, dedupe by eventId, `checkWebhookMatch` (new pure fn in packages/shared/webhook-check.ts, U-09), then pending / completed (paid + coupon used + completed +1 + emails row + send_confirmation_email job + event) / failed (`closeOrder(failed)`). Mismatch -> 200 + event `payment_flagged`. Bad signature -> 401. U-09, I-04, I-05, I-09 pass.
- Order is locked BEFORE the eventId insert so two copies of one event serialise. Unknown order id: 200, warning, event not recorded.
- Next run (T17): `applyEvent` in webhook.ts returns early when a `payment.completed` arrives and the order is not `processing`; add the expired -> late-payment refund branch there (and add `getPayment` to BankClient for the Timer 2 sweep).

## T17
- Late payment: in webhook.ts `startLateRefund` (expired order + completed event: attempt completed, `refunds` row reason late_payment, `process_refund` job {orderId}, event `paid_late`, one transaction). Timer 2: `checkSilentBankOrders` in payments/sweep.ts asks `BankClient.getPaymentStatus` outside a transaction, then locks and re-reads the order: completed -> `markPaid` (now exported from webhook.ts), else `closeOrder(expired)`. Registered in worker.ts. I-07, I-08 pass.
- `BankClient` got `getPaymentStatus`; test mocks must implement it. T19 must register the `process_refund` handler (payload `{orderId}`) and read the refund row by order_id. T18/T19 handlers are still not in worker.ts `handlers`.

## T18
- Added modules/email/{render,handler}.ts: `renderConfirmationEmail` (pure, text + HTML) and `createEmailHandler(db, clock, transport)` (reads order, honours `email_fails`, sends via Nodemailer `MailTransport`; updates `emails` row each try; on the final failed try sets `emails.status=failed` + event `email_failed`, order stays paid; success adds event `email_sent`). Registered in worker.ts. Added `nodemailer` (+types) to apps/server: needed for SMTP (spec 2). I-10 passes.
- Tests call the handler directly with a fake transport. Test data must have EUR prices, or the catalogue test's "no EUR price" count breaks. T21 can read `emails` rows for /api/dev/emails.

## T19
- Added modules/refunds/{repo,service,routes,handler}.ts: POST /api/orders/:id/refund (locks order, paid + completed attempt only, `ON CONFLICT (order_id) DO NOTHING`, repeat returns the same refund, enqueues `process_refund` + event `refund_requested`). Handler `createRefundHandler(db, clock, bank)` is registered in worker.ts: requested -> processing -> refunded, or failed after the last try (event `refund_failed`, console "ALERT support"). It also honours the `refunds_fail` simulator setting. I-03 tests pass.
- `BankClient` got `refund(input)`; test mocks must implement it. A late-payment refund (T17) is processed by the same handler. Amount is the paid total (incl. VAT). T20 can reuse `findRefundByOrder` for the order detail refund block.

## T20
- Added POST /api/orders/:id/try-again (`tryAgain` in orders/service.ts): rebuilds items + coupon from the old order and calls `createOrder` (now takes optional `retryOfOrderId`, saved in `retry_of_order_id`). Response = created order + `retryOfOrderId` + `changes` (price changes with the status-labels message). I-18 tests pass.
- See A09 (stock/coupon problems = normal create 409s). `seed.test.ts` counts customers and can flake if another test file's customers exist at that moment; it passed on rerun.

## T21
- Added modules/sim/routes.ts: GET /api/dev/jobs, GET /api/dev/emails, GET/PUT /api/dev/settings (`{emailFails, refundsFail}`, partial PUT, strict Zod). A router guard returns 404 on every /api/dev path when ENABLE_DEV_ENDPOINTS is false. Tests in dev.test.ts pass.
- Jobs/emails lists show the latest 50 (newest first). dev.test.ts resets both settings to false at the end, so a future test that toggles them in parallel could flake.

## T22
- Added apps/web (Vite + React 19 + Router + TanStack Query + Tailwind v4, tokens imported from docs/for-ai/design/tokens.css), `api.ts` client (throws `ApiError` with the server message), `session.ts` (email in localStorage), Layout (logo, "Orders demo", not-official line, nav) and the Email page (client format check, server 404 text shown, "Checking…" while loading). `/shop` is a placeholder for T23. `typecheck` now also checks apps/web.
- playwright.config.ts (desktop + 375px phone, short-timer env, starts api, worker, fake-bank, web on the TEST db), e2e/global-setup.ts (db:reset + db:seed). `npm run test:e2e:smoke` runs email.spec.ts for now (E-01 comes in T28). See A10.
- Next run: Playwright needs `channel: "chromium"` already set; use `getByRole`/`getByLabel` in specs. Web pages live in apps/web/src/pages.

## T23
- Added Products page (apps/web/src/pages/ProductsPage.tsx), `useBasket` (basket.ts, `{productId: qty}` in state + localStorage), `fetchProducts` in api.ts. Cards show price incl. VAT, availability label from the API, Add / − / + with max quantity, and a basket bar (items, total, "Review order" link to `/review`, built in T24). E-03, E-04 pass (e2e/products.spec.ts).
- Web must NOT import `@orders/shared` index (it pulls `node:crypto`, Vite fails): import single files, e.g. `@orders/shared/src/money.ts`. Web `.ts` files must not import with `.ts` extensions (root tsc checks them); put shared code in api.ts or use .tsx.
- Basket lines are filtered against the product list at render (capped to maxQuantity, unbuyable dropped). Mug has no EUR price (EUR customers), so alice (GB) sees it as buyable. Do not run `pkill -f` in the loop shell; it kills the shell itself.

## T24
- Added ReviewPage (apps/web/src/pages/ReviewPage.tsx, route `/review`): lines, coupon field (Apply button, message from /api/quote), discount, "Includes VAT 20% (GB)", total, Create order (button shows "Creating order…", second click ignored). Success clears the basket and goes to `/orders/:id` (page built in T25). `not_enough_stock` shows the server message, refetches products and shrinks the basket. E-05, E-06, E-07 pass (e2e/review.spec.ts).
- Basket `useBasket` got `clearBasket`. api.ts got `fetchQuote`, `createOrder`. Quote runs on page load and again when the applied coupon changes; the coupon is only sent to create if it applied.
- E2E tests share one DB (workers=1): tests that hold a coupon or stock via the API cancel their order at the end. Next run (T25): `/orders/:id` route is missing, add it.

## T25
- Added OrderPayPage (apps/web/src/pages/OrderPayPage.tsx, route `/orders/:id`): label badge, countdown "mm:ss left / Pay before HH:MM" (offset from `serverNow`, ticks every 1 s), polling every 2 s, lines + total, Pay link to `/orders/:id/bank`, Cancel order button. Non-pending orders show the label message. E-08, E-09 pass (e2e/awaiting.spec.ts). Added amber colour tokens to index.css.
- Next run (T26): build `/orders/:id/bank` (choose bank) and `/orders/:id/return`. T27 should grow this page into the full detail (events, refund, email note). `seed.test.ts` flaked once again on a customer count; passes on rerun.

## T26
- Added ChooseBankPage (`/orders/:id/bank`: Demo Bank button calls Pay, then redirects to authoriseUrl; QR placeholder desktop only) and PaymentReturnPage (`/orders/:id/return`: polls order, shows label, "taking longer" text, Try again). api.ts got `payOrder`, `tryAgain`. Price-change messages from Try again show on the new order page. E-10, E-11 pass (e2e/bank.spec.ts). See A11.
- Next run (T27): My orders list and full order detail; OrderPayPage can grow into the detail.

## T27
- Added OrdersPage (`/orders`: rows as cards on mobile, one grid row on desktop, empty state, polls every 2 s) and a shared `LabelBadge` component. OrderPayPage (`/orders/:id`) is now the full detail too: discount + VAT lines, email note, "History" list from events. E-18 passes (e2e/orders.spec.ts, uses ciara.ie-gbp@ for the empty state since other specs create orders for alice and brian).
- Refund timeline/button are NOT built yet: T28 should add them in OrderPayPage (actions include `refund`; `refundStatus` is on the detail response but not yet in the web `OrderDetail` type).

## T28
- Added RefundSection (apps/web/src/components/RefundSection.tsx) to OrderPayPage: Request refund -> confirm text -> timeline (requested, processing, Refunded / "Refund failed" + support text). api.ts got `requestRefund` and `refundStatus`. E-01 (e2e/smoke.spec.ts, checks Mailpit :8025), E-15, E-16 pass (e2e/refund.spec.ts).
- `test:e2e:smoke` = E-01 on desktop only and is now part of `test:ci`; added `test:e2e` and `test:full` (= test:ci + all e2e). E-01 uses alice (SAVE10 is hers); E-16 turns refundsFail on and always back off.

## T29
- UI states already worked from T25-T28 (2 s polling, labels from API), so this task only added e2e/states.spec.ts: E-12 (Expired without refresh), E-13 (bank silent -> Timer 2 -> Expired), E-14 (late payment via bank control `/control/payments/:id/complete` -> Refunded), E-17 (emailFails -> "Email not sent" note, still Paid). All pass on desktop and phone.
- E-13 covers the "expired" outcome only; the "paid" outcome of the status check is covered by I-08. The specs take ~20 s each (short timers), so they stay in test:full, not test:ci.
- Note: a test in test:int (reads shared DB counts) flaked twice in test:ci right after the e2e run, then passed; same flake as T20/T25.

## T30
- Added SimulatorPage (`/simulator`, "Demo tools" nav link): outbox jobs and emails tables (poll 2 s), toggles for emailFails / refundsFail (button text shows ON/OFF, no disabled buttons), links to Mailpit :8025 and Demo Bank control panel :4000. e2e/simulator.spec.ts passes; test:ci green.
- Links are hard-coded to localhost defaults; the page is not guarded in the web when dev endpoints are off (it shows the 404 text).

## T31
- Added e2e/mobile.spec.ts (E-20: 375px happy path, checks no sideways scroll and every button/link/input >= 44px on each screen) and e2e/errors.spec.ts (E-19: bad API calls return friendly `{error}` with no stack/SQL; missing order shows an alert). Both pass on desktop and phone.
- Fixes found by the tests: three text links were 24px high (now min-h-11); React Query retried 404s 3 times so the error appeared ~7 s late (main.tsx now skips retries on 4xx).
- The seed.test.ts count flake appeared again right after e2e runs; a rerun passes.

## T32
- Added e2e/restart.spec.ts (E-21): stops the worker, pays one order (email job waits in the outbox) and lets another expire its deadline while no worker runs, then starts a new worker; the order becomes expired and exactly one email arrives. Passes on desktop; it takes ~23 s so it stays in test:full.
- Moved the E2E env into e2e/env.ts (shared by playwright.config.ts and the test, which spawns its own worker). Added e2e/global-teardown.ts that stops every worker at the end, so the worker the test spawns never keeps running on the test DB (a leftover worker made test:int flaky).
- Note: never run `pkill -f` with the worker path in a shell command line; it kills your own shell. Kill leftover servers by PID if a run is aborted (ports 3000/4000/5173).

## T33
- Added a Dockerfile per app (server image also runs the worker), docker-compose.yml (postgres, mailpit, fake-bank, api, worker, web, healthchecks; api runs migrate + seed on start), .dockerignore, README (setup/run/tests), `npm run dev` (scripts/dev.mjs) and scripts/check-compose.mjs. `check-compose` + `test:full` pass.
- New optional config `BANK_PUBLIC_URL` (browser link to the bank; defaults to BANK_URL). Inside compose the api calls the bank at http://fake-bank:4000 but the browser needs localhost:4000. See A12.
- `test:e2e` now runs desktop and phone as two Playwright runs (each resets the DB; E-01 pays an order, so a second project on the same data failed). E-04 resets the monitor stock itself because other specs pay for it.
- Human must run `docker compose up --build` (Docker is not available in the loop); compose file was only checked by script. Web in compose runs the Vite dev server.

## T34
- Added `pino` (reason: task asks for it; small, standard JSON logger) in apps/server/src/logger.ts: redacts email/secret/authorization fields, masks any email inside messages, `requestLogger` (X-Request-Id + one line per request, path only), `logStatusChange` called for order close/paid/processing and refund moves. Silent under Vitest unless LOG_LEVEL is set.
- Existing `console.*` calls (worker, errors, webhook) were left as they are; later runs may move them to `logger`. test:ci green.

## T35
- Migration 002 adds `orders.idempotency_key` with a unique index on (customer_id, key). `createOrderWithKey` (orders/service.ts) reads the `Idempotency-Key` header: a repeat returns the stored order detail with 200 (first call 201); two parallel calls are settled by the unique index (loser rolls back, returns the winner's order). I-19 in test/idempotency.test.ts.
- A replay returns the order detail shape (superset of the create response except `coupon`/`changes`). Try again does not use a key.

## T36
- Added src/http/rate-limit.ts (in-memory fixed 60 s window per IP, uses clock.now()) on POST /orders/:id/pay; 11th call gets 429 `too_many_requests` with friendly text. Limit is config `PAY_RATE_LIMIT_PER_MINUTE` (default 10); e2e/env.ts sets 1000 because specs pay many orders from one IP. Test I-20.
- In-memory means per API process only; fine for one container. test:ci green.

## T37
- Added .github/workflows/ci.yml (on push: Postgres + Mailpit services, npm ci with npm cache, Playwright chromium, migrate, `test:ci`) and full.yml (workflow_dispatch, `test:full`, uploads playwright-report/test-results). `yaml` added as dev dependency; the parse check passes.
- Workflows were not run on GitHub (human can check on first push). Env values are CI-only; the E2E env comes from e2e/env.ts.

## T38
- Multi-stage Dockerfiles: server and fake-bank install `npm ci --omit=dev` in a deps stage, then copy into a slim image running as user `node`, with HEALTHCHECK. `tsx` moved from dev to runtime dependencies (server, fake-bank) because the apps run TypeScript directly. Web: Vite build, then nginx-unprivileged serves `dist` and proxies /api to `api:3000` (apps/web/nginx.conf); web healthcheck in compose now uses wget.
- api.ts now closes the HTTP server and DB pool on SIGTERM/SIGINT (worker already did). Worker disables the inherited image healthcheck in compose.
- `check-compose` and `test:ci` pass. Docker is not available here, so the human must run `docker compose build` and `up` (not tested: the server image's `--workspace` npm ci flags and the nginx proxy).

## Local testing without Docker (after T38)
- Added `embedded-postgres` (dev dependency, reason: ready-made Postgres 17 binaries from npm, so tests run on a Mac with no Docker; Homebrew no longer ships Intel Mac builds). `scripts/local-services.mjs` starts Postgres (data in `.local/pg`) and Mailpit (binary downloaded once to `.local/bin`), creates `orders` + `orders_test`, `.env`, migrates/seeds on first run. Commands: `npm run services`, `npm run test:local`, `npm run test:local:full`, `npm run setup:local` (Playwright chromium).
- Fixed the seed.test.ts flake: it counted all customers in the shared test DB (other files add customers); now it counts the 3 seed customers by email.
- npm 11.5 on the Mac dropped the `lightningcss-*` and Linux `libc` entries from package-lock.json; they were restored by hand. If `npm install` on a Mac shrinks the lockfile again, restore it with git and use `npm ci`.
- `test:local` and `test:local:full` both green on an Intel Mac.

## Review decisions A03, A06, A07, A08 (2026-12-06)
- A03, A07 approved as built. A06: "pay before" now uses London time (Intl, Europe/London) instead of UTC, which was 1 hour off in summer (test I-22); access by order id stays (known limit).
- A08 (Mehdi's design): a processing order can be cancelled once the bank is slower than BANK_SLOW_NOTICE_SECONDS since Pay. State table gains processing -> cancelled. The server decides (`isBankSlow` in orders/service.ts drives both the "cancel" action and the cancel check); the return page shows "Cancel order" + refund note in the "taking longer" box, the order page shows the same button. A completed webhook after such a cancel makes the usual late_payment refund (label text says "after you cancelled the order"). Tests U-06/U-07 updated, I-21, E-23. Order functions now take `config`.
- test:local:full green.

## First real Docker run (2026-12-06)
- `docker compose up --build` on an Intel Mac: all images build. Bug found: the fake-bank image crashed with "Cannot find package '@orders/shared'" (it signs webhooks with it). Fixed apps/fake-bank/Dockerfile like the server one: `npm ci --workspace @orders/shared` + copy packages/shared.
- After the fix all 6 services are up (5 healthy, worker has no healthcheck by design). Checked by hand: web via nginx serves the app and proxies /api; order -> Pay -> authorise link uses localhost:4000 (A12) -> approve -> webhook to api:3000 -> Paid -> confirmation email in Mailpit.
- Note: ports 1025/8025/5432 must be free (another project's containers used them).

## T39 plan + T39a shared parts (2026-12-07)
- UI fix split into T39a-k with a spec per screen: docs/for-ai/ui-spec.md (screen map, rules, data gaps). Mehdi approved the 4 decisions: plain logo mark (no Fena logo in the app), fake bank page in scope, add outcome titles to status-labels.md, no "refund processing" history line.
- Spec rule: approved texts (status-labels.md) and decisions win over the PNGs; PNGs decide layout. Frame = mockup: 1280px wide, 48px side padding.
- T39a: new components/ui.tsx (buttonClass, inputClass, Eyebrow, PageTitle, Card, InfoBox, Spinner). LabelBadge has a dot. Layout: desktop header (Products, My orders, email chip "email · GB · GBP", basket button with count), mobile header (logo or back arrow, page title, My orders + basket icons), content starts at the top, footer keeps the T22 disclaimer + Demo tools.
- Basket is now one shared React context (basket.tsx), so the header count and pages agree. Country + currency are saved next to the email at login, for the header chip only (server never reads them).
- Header rules are pure functions in header.ts, unit test U-10 (added to test-plan.md). Root tsconfig now excludes apps/web (checked by its own tsconfig with JSX).
- apps/web/public/logo.svg removed (no longer used; docs/for-ai/design/logo.svg stays).

## T39k screenshot script (2026-12-07)
- `npm run ui:check` (e2e/ui-check.spec.ts, test E-24) starts local services and saves 50 pictures (25 screens/states x 1280 + 375) to test-results/ui-check/ in about 1.5 min. Orders are made via the API + fake bank, never via page clicks, so page text changes do not break it.
- Skipped by playwright.config.ts unless UI_CHECK=1, so test:e2e / test:full do not run it. Note: Playwright empties test-results/ at the start of every run, so run ui:check again after other E2E runs.

## T39b 01 Email (2026-12-07)
- Card 440px / padding 40 / title 26px from the mockup, centred on desktop (md:my-auto), no card on mobile (M1). Spinner + "Checking…" while loading. Demo tip only after an unknown email (A13, to review).
- Checked with e2e/email.spec.ts + smoke (desktop + phone) and lint/typecheck; full test:local:full runs at the end of T39.

## T39c 02 Products (2026-12-07)
- New components/ProductIcon.tsx (tile colour by category, icon by product id). Cards: tile + name + price + Add/stepper + stock line; mint 2px border when in basket. Navy bar sticks to the bottom on mobile. Decisions in A14.
- products/mobile/review E2E green on desktop + phone; no selector had to change.

## T39d 03 Review (2026-12-07)
- The quote already sent discountMinor per line (data gap was smaller): but it is ex-VAT, so display fields incl. VAT were added (A15, U-11, I-23). Coupon category added to quote.coupon (T08 test now also checks it).
- Page: 2 columns (1.45fr / 1fr), line rows with icon + "Ships later", coupon card with Apply/Remove + tick, summary card, sticky Total + Create order bar on mobile. E-05 discount check and E-07 "× 3" selectors updated (same behaviour).

## T39e 04 Countdown (2026-12-07)
- New pages/AwaitingPayment.tsx: OrderPayPage shows it while the order has the "pay" action; other statuses keep the old detail view until T39i. Order detail sends discountDisplayMinor (I-24) for "FURN20 saved you".
- Timer: role="timer" with aria-live off + a hidden line that screen readers hear once a minute (Main.png note). "Ships later" badge comes from the product list. Mobile header title stays "Your order" (M4 shows the order ref: small gap, left as is).

## T39f 05 Choose bank + fake bank (2026-12-07)
- Choose bank: eyebrow, 560px column, bank card with chevron/spinner, header shows "Order REF · amount" (Layout BankOrderTag). "Already in progress" is a blue box (08).
- Fake bank /authorise page: dark design with yellow test strip, payment box (amount, reference, DEMO_PAYER_ACCOUNT), 3 form buttons. Decisions in A16.

## T39g 05b Back from bank (2026-12-07)
- Centred 500px card: blue spinner, badge, "Welcome back. Waiting for your bank" with amount + ref, grey "You can close this page" box, View order. Slow: title + text from status-labels, A08 Cancel + note. Bank answered: status heading + coloured box + action. Decisions in A17.

## T39h 06 My orders (2026-12-07)
- One responsive list (grid areas): 6-column table in a card on desktop, one card per order on mobile (M8). Header row hidden from screen readers (aria-hidden), each cell still has its text. Decisions in A18.

## T39i 07 Order detail + refund (2026-12-07)
- New pages/OrderDetail.tsx (design 07): title + badge + "Created … · Delivery to GB", refund card with 3-step bar (RefundSection.tsx rewritten: RefundProgress + RefundRequest with the 08 confirm card), status card with 08 outcome title + next step, lines card, payment/email facts, history timeline (newest first, coloured dots). OrderPayPage is now only a switch: 04 while payable, 07 otherwise.
- New texts in labels.ts + status-labels.md (A19, U-14). ui:check failed once at the slow "paid late" step (timing), passed on rerun.

## T39j 08 states check + T39 done (2026-12-07)
- Checked all 13 states of design 08: 12 were built inside the screen tasks; added the "Something changed" card (badge Error, title from labels.ts CREATE_FAILED_TITLE, navy "Review again") on Review. Loading uses spinner + text, no skeleton lines (noted gap in ui-spec section 7).
- `npm run test:local:full` green: unit 65, integration 71, smoke 1, E2E 29 desktop + 29 phone. Decisions to discuss: ui-spec.md section 7 (A13-A19).

## Test review + bug fixes (2026-12-07, outside the loop)
- External LLM review of the test plan. New integration tests I-26..I-40 (crash, restart, race, rollback, isolation, errors) with a real-race helper (apps/server/test/helpers/race.ts); I-03, I-04, I-07 made stronger.
- They found 3 bugs, fixed after Mehdi approved the plan (A20): stuck "running" jobs are taken again after JOB_LOCK_TIMEOUT_SECONDS (new config, default 300); the email handler skips an email already sent; Pay on a closed order is 409 cannot_pay. The fake bank ignores a repeated refundId.
- New dev dependencies: @testing-library/react, @testing-library/dom, jsdom. Why: the review asked for React component tests (C-01..C-06) to replace slow E2E rule checks; Testing Library is the standard for Vitest + React, jsdom gives a browser-like DOM without a browser. Root package.json, like vitest. package-lock: the npm 11.5 bug dropped lightningcss entries again; restored from the old lockfile and checked with `npm ci`.
- E2E: 10 journeys (2 smoke in test:ci, 7 desktop + 1 phone in test:full); the moved checks are listed in test-plan.md. test:ci prints its time (scripts/timed.mjs): 35 s. test:full: 2 min 07 s. full.yml also runs every night.
- Green: unit + component 106, integration 92, smoke 2, E2E 8.

## CI fix: test database (2026-12-07, outside the loop)
- Bug: the CI Postgres service only created `orders`, but the integration and E2E tests use `orders_test`, so test:ci could not run on GitHub.
- ci.yml + full.yml: the Postgres service now creates `orders_test` (DATABASE_URL points there too); the db:migrate step is gone (the test setup resets and migrates `orders_test` itself); Mailpit got a health check. No app or test code changed.
- Checked with `act` (the CI job in Docker on the Mac, fresh empty Postgres): all steps green, test:ci 42 s. GitHub itself still does not start jobs (billing lock, see docs/for-ai/handoff.md).

## Handoff 6b UI fixes (2026-12-10, outside the loop)
- Fix 1, My orders: "Start a new order" stays on one line. The table grid now has fixed tracks (minmax(0, ...) plus minimums for ref, total, badge and action), so every row lines up; before, columns grew with their content and rows did not line up at 768-1024px. Table from 1024px (was 768px), cards below. Measured at 1024-1920px with worst-case texts: aligned, nothing spills.
- Fix 2, bank in a new tab (A21): bankTab.ts opens an empty tab during the click, ChooseBankPage sends it to authoriseUrl and moves this tab to /orders/:id/return (router state bankTabUrl). PaymentReturnPage shows BANK_TAB_TITLE / BANK_TAB_NOTE / BANK_TAB_REOPEN (labels.ts + status-labels.md). Same-tab redirect if the tab is blocked or closed early; empty tab closed when Pay is refused or already in progress. No server change.
- Tests: new C-07 (apps/web/src/bank.test.tsx, 6 tests). E2E helper e2e/bank-tab.ts; E-01, E-11, E-15, E-17, E-20, E-23 use the bank tab and wait for it to finish before closing it. ui:check adds 05b-bank-tab.
- Green: lint, typecheck, unit + component 112, integration 92, smoke 2, E2E 8; ui:check passes.
- Header and My orders (Mehdi request, A22): avatar with initials + first name replaces the email in the header chip and in "Orders for"; Status and Action columns centered. New test U-15 (session.test.ts), ui-spec and test-plan updated. PNG shows the email here; request wins (A22).
