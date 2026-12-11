# Test plan v2 (7 Dec 2026, after the external LLM review)

v1 (5 Dec) had many E2E tests. v2 moves rule checks down to unit, component and API tests, keeps 10 browser journeys, and adds crash, restart and race tests. Every ID below is in a real test name (`I-01 last item ...`), and every test ID in the code is in this file.

## The sets

| Set | When | What | Time (Mac, 7 Dec) |
|---|---|---|---|
| `npm run test:ci` | Every push (GitHub Actions `ci.yml`) | lint, typecheck, unit (U), component (C), integration (I) on real Postgres, 2 E2E smoke journeys (E-01, E-11) | **35 s** (printed at the end: "test:ci:steps: passed in 0m 35s"; over 120 s prints a warning) |
| `npm run test:full` | Every night 03:00 UTC + "Run workflow" button (`full.yml`) | test:ci + 7 desktop journeys + 1 phone journey | **2 min 07 s** |
| `npm run ui:check` | By hand | Screenshots of every screen (E-24), checks nothing | ~2 min |

All integration tests are in test:ci: together they take about 12 s, so there was no need to pick only some.

Interview line: "Rules are tested where they live: maths in unit tests, screens in component tests, money and races against a real Postgres. The browser only checks that the journeys join up."

## Labels

- **Required**: the Fena brief asks for it (the F requirements and the named hard scenarios in D6 of requirements.md).
- **Assumed (D-xx / A-xx)**: the brief was silent; we chose a rule. The link says which decision.
- **Extended**: goes beyond the brief (crash safety, security, UI design details).

Note for Mehdi: the brief text itself is not in the repo, so the Required column is based on requirements.md. Please check it.

## Brief requirement -> tests

| Brief requirement | Tests |
|---|---|
| Browse products, prices in the customer's currency (F1) | T07 catalogue tests, C-05 |
| Create an order: email + products + quantities (F2) | I-26, I-33, I-14, T09 tests |
| Coupons: one per order, owner only, clear reasons (F3) | U-04, U-05, I-02, C-05 |
| VAT by delivery country; totals, VAT and rounding (F4, D6) | U-01, U-02, U-03, U-11, T08 quote tests, I-23 |
| Review the order (F5) | I-23, C-05 |
| Stock rules; last item bought by two customers (F8, D6) | I-01, I-06, I-33, T09 backorder |
| Simulate payment success and failure (F12) | I-27, E-01, E-11 |
| Unpaid orders expire after 10 minutes (F13) | I-06, I-35, I-36, E-12, C-04 |
| Expiry racing payment (D6, F15) | I-07, I-08 |
| Duplicate notification (D6, F14) | I-04, I-05 |
| Double Pay (D6) | I-12 |
| Same coupon used twice (D6) | I-02 |
| Confirmation email; email failing after payment (F16, D6) | I-09, I-10, I-34, E-01, E-17 |
| Full refund, once only (F17-F19, D6) | I-03, I-28, I-32, E-01, E-15 |
| List and view orders, statuses, allowed actions (F20, F21) | I-31, I-24, I-25, U-07, C-01, C-02 |
| Customer counters (F24) | I-06 (abandoned), I-04 (completed) |
| Seed data with one command (D1) | T03 seed tests |
| Simulated parts are demoable (D4) | C-06, T21 dev tests |

## Unit (pure code, no DB) - test:ci
| ID | What is checked | Label | Links |
|---|---|---|---|
| U-01 | 2 lines in GB: price x qty - discount + 20% VAT; total = sum of lines; minor units | Required | F4, N8, D-07 #3 |
| U-02 | Half a penny rounds half-up, per line | Assumed (D-07 #4) | N8 |
| U-03 | IE 23% and GB 20% on the same EUR prices | Required | F4, D-07 #5 |
| U-04 | Category coupon only discounts that category; no category = all items | Required | F3, D-04 |
| U-05 | Coupon refused with the right reason: unknown, not owner, expired, used, held by another open order, no matching item | Required | F3, D-04 |
| U-06 | State table: allowed moves pass, every other move is refused | Extended | F25 |
| U-07 | Each state maps to the label words and actions in status-labels.md | Assumed (D-10) | F21 |
| U-08 | Items: quantity 0, 100, negative, not a number, duplicate product, empty list are refused | Assumed (D-07 #9) | N11 |
| U-09 | Webhook check: wrong secret, old signature, wrong order, amount, currency or payment id are refused | Extended | N14, D-06 |
| U-10 | Header: basket count = sum of quantities; mobile title and back link follow the page | Extended | docs/for-ai/ui-spec.md 2 |
| U-11 | Discount shown incl. VAT: items - discount = total; no coupon = 0 | Assumed (A15) | D-07 |
| U-12 | Items summary "first name ×qty, +n more"; count = sum of quantities | Extended | docs/for-ai/ui-spec.md 06 |
| U-13 | "Today, HH:MM" (London time), "Yesterday", "2 Dec" from serverNow | Assumed (A06) | docs/for-ai/ui-spec.md 06 |
| U-14 | Every event type has a history line (internal ones hidden); closed orders get a title | Extended | docs/for-ai/ui-spec.md 07/08 |
| U-15 | Navbar avatar initials and first name from the customer name; no name falls back to the email | Extended | docs/for-ai/ui-spec.md 2, 06 |

## Component (React + Testing Library, jsdom) - test:ci
Fake `fetch`, real labels from `buildLabel()` (packages/shared/src/labels.ts).

| ID | What is checked | Label | Links | Replaces |
|---|---|---|---|---|
| C-01 | Status badge shows the words and colour of every state; unknown colour falls back to grey | Assumed (D-10) | F21 | - |
| C-02 | Order page shows exactly the buttons the server allows for each state (Try again, Start a new order, Cancel order, Request refund); slow bank note; Refund failed never says "Refunded"; history newest first; awaiting payment shows Pay + Cancel; My orders rows (Pay, Waiting for bank, Try again, Start a new order, View) and empty state | Required | F20, F21, F22, F23, A08, D-05 | E-08, E-16, E-18 |
| C-03 | Error messages: wrong email format (no server call), unknown email + demo tip, no network, server crash page never shown, Try again refused, refund refused | Extended | N15, N23, F2 | E-02, E-07 (message), E-19 (screen) |
| C-04 | Countdown from the SERVER deadline, each second, even with a wrong browser clock; stops at 00:00; price-change note after Try again | Extended | F23, A09 | E-08 |
| C-05 | Shop: prices incl. VAT, no Add for "Not available in your currency" and "Sold out", "Only N left" turns + into "Max N", basket survives a reload. Review: every coupon message, discount line, stock changed -> message + basket shrinks, double click = one order | Required | F1, F3, F5, F8, N9, N23, D-10 | E-03, E-04, E-05, E-06, E-07 |
| C-06 | Demo tools page lists Mailpit and the bank panel; a toggle changes the setting | Required | D4 | simulator.spec |
| C-07 | Bank in a new tab: the tab is sent to the bank link and this tab shows the new-tab note + reopen link; blocked tab or tab closed early -> same-tab redirect; Pay refused or already in progress -> empty tab closed, message shown; back in the same tab -> usual "Welcome back" text | Assumed (A21) | F12, N23 | - |

## Integration (API + real PostgreSQL, Supertest) - test:ci
Races use `raceOnOrder()` (apps/server/test/helpers/race.ts): one connection locks the order row, every operation starts on its own connection and waits, Postgres shows them all waiting, then the lock is released. So the race really overlaps; it is not just `Promise.all`.

| ID | Story / Given / When / Then | Label | Links |
|---|---|---|---|
| I-01 | **Last item.** Stock 1, two orders at once -> exactly 1 wins, stock 0, never -1 | Required | N3, D-03, D6 |
| I-02 | **Coupon twice.** Two orders with one coupon at once -> 1 wins, the other gets "already used in another open order" | Required | N3, D-04, D6 |
| I-03 | **Double refund.** Two refund requests truly at once -> 1 refund row, 1 job; the DB UNIQUE (order_id) refuses a 2nd row. Also: asking twice returns the same refund; unpaid refused; refund fails after retries and never shows refunded | Required | F18, F19, N9, D-05, D6 |
| I-04 | **Bank message twice.** Same event id twice, truly at once -> both answered OK; 1 webhook_events row, 1 status change, 1 email job, 1 email row; stock and coupon changed once; completed +1 once | Required | F14, N9, D-06, D6 |
| I-05 | **Out of order.** "completed" then a late "pending" -> order stays paid | Required | F14, D-06 |
| I-06 | **Expiry.** Timer 1 runs out -> expired, stock and coupon back, abandoned +1 | Required | F13, F8, F9, D-01 |
| I-07 | **Expiry vs payment race.** Timer 2 sweep and "completed" webhook on separate connections, truly at once (3 rounds) -> only one outcome commits: paid (no refund) OR expired + late-payment refund, stock released once. Also: bank says completed at the deadline -> paid; bank unreachable -> stays processing | Required | F15, N1, D-01, D6 |
| I-08 | **Late payment.** Expired order gets "completed" -> automatic refund + job, label "Paid late, refunding" | Assumed (D-01) | F15, D-05 |
| I-09 | **Outbox.** The email job cannot be saved -> nothing is saved (no paid order without its email job) | Assumed (D-08) | F16, N5 |
| I-10 | **Email fails.** Retries up to EMAIL_MAX_ATTEMPTS (config, not a typed number): "retries" = job pending, email pending; "final failure" = job failed, email failed and visible; order stays paid | Required | F16, N5, D6 |
| I-11 | **Cancel.** Awaiting payment -> cancelled, stock and coupon back at once; twice or after Pay refused; unknown id 404 | Assumed (D-09) | F9b |
| I-12 | **Double Pay.** One attempt, one bank payment; Pay after cancel or deadline refused; bank down -> order failed, stock back | Required | N9, D-01, D-02, D6 |
| I-13 | **Two sweeps** at once -> each order is expired once | Extended | N1, N4 |
| I-14 | **Never trust the client.** Price, total, status in the request are ignored | Extended | N10 |
| I-15 | Two workers never claim the same job (SKIP LOCKED) | Extended | N1 |
| I-16 | A failed job is retried later with backoff, then marked failed | Extended | N2 |
| I-17 | A successful job is marked done | Extended | N1 |
| I-18 | Try again: new order with the current price, price change reported, linked to the old order; refused for open or paid orders | Assumed (D-02, A09) | F12 |
| I-19 | Idempotency-Key on create: same key = same order (also at the same time); no key = new order | Extended | N9 |
| I-20 | 11th Pay in a minute gets a friendly 429 | Extended | N18 |
| I-21 | **Cancel while the bank is slow.** Refused right after Pay, allowed after BANK_SLOW_NOTICE_SECONDS (stock back); a later "completed" -> automatic late-payment refund | Assumed (A08, D-09 exception) | F15 |
| I-22 | "Pay before" uses London time, winter and summer | Assumed (A06) | F23 |
| I-23 | Quote display amounts incl. VAT and coupon category; items - discount = total | Assumed (A15) | F5 |
| I-24 | Order detail sends the discount as shown incl. VAT; no coupon = 0 | Assumed (A15) | F20 |
| I-25 | My orders list sends itemCount and itemsSummary, one query | Extended | docs/for-ai/ui-spec.md 06 |
| I-26 | **Order creation.** Valid customer + several products -> order and lines saved, right quantities, prices, totals, stock. Unknown customer, unknown product, product not sold in the customer's currency -> refused, nothing saved; a currency sent by the client is ignored | Required | F2, N8, N10 |
| I-27 | **Payment failure.** Bank says failed -> order failed, stock and coupon back; Try again makes a new order that holds them again and can be paid. Pay on a failed order makes no new bank payment and gets 409 | Required | F12, D-02, D-03 |
| I-28 | **Refund worker dies after calling the bank.** Restart -> the job is taken again after JOB_LOCK_TIMEOUT_SECONDS, refund finishes, still ONE refund row; both bank calls carry the same refundId | Extended | N4, D-05, A20 |
| I-29 | **Expiry crashes before it is done.** Nothing half-saved; rerun expires once; stock, coupon and abandoned changed once | Extended | N4, D-03, D-04 |
| I-30 | **Price snapshot.** Product price changes after the order -> order lines, totals, list and payment amount keep the old price | Assumed (D-07 #7) | F6, N8 |
| I-31 | **Customer isolation.** The list shows only this email's orders, newest first | Required | F20 |
| I-32 | **Refund refused** for unpaid, cancelled, expired and failed orders; no refund row, no job | Required | F17, D-05 |
| I-33 | **Rollback.** Creation fails halfway (second item out of stock) -> no order, no lines, stock taken in step 1 given back, coupon not held | Extended | N3, N7, D-03 |
| I-34 | **Same email job twice** -> one email, one "email sent" history line | Extended | N9, N5, A20 |
| I-35 | **10-minute rule** with real timestamps (PAYMENT_WINDOW_SECONDS=600): open at 9:59 ("00:01 left"), expired at 10:00 | Required | F13, D-01 |
| I-36 | **Restarted worker** picks up every overdue order on its first sweep; a fresh order stays open | Extended | N4, D-01 |
| I-37 | A job a live worker took recently is not taken by another; after JOB_LOCK_TIMEOUT_SECONDS it is (stopped try counts as failed) | Extended | N4, A20 |
| I-38 | Two workers try to take the same stuck job at once -> only one gets it | Extended | N1, N4, A20 |
| I-39 | A job that stops the worker on every try ends as failed, never an endless loop | Extended | N2, N4, A20 |
| I-40 | Errors: bad requests -> `{error:{code,message}}` with friendly text; a real server crash -> plain 500; never stack, SQL, DB name or password | Extended | N15, N23 |
| I-41 | **Sweep amount check.** Timer 2: the bank says "completed" but with another amount -> order not paid, stays processing, flagged once (not on every sweep) | Extended | N14, D-01 |
| I-42 | **Paid after we failed it.** The bank call timed out (order failed), then the bank says "completed" -> order stays failed, flagged, ONE late-payment refund + job, bank id saved for the refund | Extended | F15, D-05 |
| I-43 | **Idempotency key on Pay.** The bank call carries the attempt id as Idempotency-Key; the fake bank returns the same payment for the same key | Extended | N9, D-02 |
| I-44 | **Access check.** Someone else's order, or no X-Customer-Email header -> 404 on detail, cancel, pay, refund, try again, and nothing changes; email case and spaces do not matter; the list no longer reads the email from the URL | Required | F20 |

## E2E smoke (Playwright, project `smoke`) - test:ci
| ID | Journey | Label | Links |
|---|---|---|---|
| E-01 | Create -> pay -> email in Mailpit -> refund: email, shop, coupon, review, Pay, Demo Bank approve (in the new bank tab; the shop tab turns Paid by itself, A21), Paid, email, refund, Refunded | Required | F1-F20 |
| E-11 | Create -> pay fails -> Try again -> cancel: bank declines, Payment failed, Try again opens a new order, Cancel order, Cancelled | Required + Assumed (D-02, D-09) | F12, F9b |

## E2E journeys (Playwright) - test:full only
| ID | Journey | Label | Links |
|---|---|---|---|
| E-09 | Cancel -> Cancelled; the coupon works again in a new order | Assumed (D-09) | F9b |
| E-12 | Nobody pays -> "Expired" shows without a page refresh (short timer) | Required | F13 |
| E-14 | Late payment -> "Paid late, refunding" -> "Refunded" | Assumed (D-01) | F15 |
| E-15 | Refund: confirm text -> progress -> "Refunded" | Required | F17, F18 |
| E-17 | Email fails -> "Email not sent" note, order still Paid | Required | F16 |
| E-20 | Phone size (project `phone`): full happy path (bank in a new tab, A21), no sideways scroll, buttons at least 44px | Extended | N22, D-10 #10 |
| E-21 | Real worker process stopped and started again: the overdue order still expires, the email is still sent, once | Extended | N4 |
| E-23 | Bank slow: "Cancel order" with the refund note closes the order | Assumed (A08) | D-09 |
| E-24 | Screenshot run (`npm run ui:check` only): every screen at 1280 and 375 (incl. 05b-bank-tab, A21) | Extended | docs/for-ai/ui-spec.md 4 |

### Moved out of E2E (v1 -> v2)
| Old | What it checked | Now checked by |
|---|---|---|
| E-02 | Email page: wrong format, unknown email | C-03, T07 unknown email |
| E-03 | Prices incl. VAT, no EUR price, basket survives reload | C-05, T07 catalogue tests |
| E-04 | Stock labels, "Only N left" caps quantity | C-05, T07 labels + max quantity |
| E-05 | Every coupon message | U-05 (reasons), T08 rejected coupon, I-02 (held), C-05 (shown) |
| E-06 | Review numbers = API; Create order | I-23, U-11, C-05 (one order per double click) |
| E-07 | Stock changed: message + basket updated | I-01 (message), C-05 (basket shrinks) |
| E-08 | Awaiting payment: countdown, Pay, Cancel | C-02, C-04 |
| E-10 | Payment processing, slow text | E-23 (same screen, then cancel) |
| E-13 | Bank silent -> status check -> expired | I-07 (bank unreachable, then expired) |
| E-16 | Refund fails -> Refund failed, never Refunded | I-03 (fails after retries), C-02 |
| E-18 | My orders: empty, own orders only, history | I-31, I-25, C-02 |
| E-19 | Errors never show internals | I-40, C-03 |
| E-22 | Seed loads with one command | T03 seed tests (it never had its own E2E test) |
| D4 simulator.spec | Demo tools page | C-06, T21 dev tests |

## Other tests (task tests, no plan ID)
Written per task before the plan IDs existed; still run in test:ci: T03 seed (`seed.test.ts`), T02 DB (`db.test.ts`), T07 catalogue, T08 quote, T09 create order, T10 list/detail, T16 failed webhook, T21 dev endpoints, N15/N24 logger (`logger.test.ts`), fake bank (`apps/fake-bank/src/bank.test.ts`).

## Background jobs: at-least-once, not "exactly once"
Jobs (emails, refunds) use **at-least-once processing + idempotent handlers**. A worker can send an email and crash before it marks the job done; another worker then takes the job again after JOB_LOCK_TIMEOUT_SECONDS. So every handler must be safe to run twice: the email handler skips an email already sent (I-34), the refund handler resends the same refundId (I-28), and the DB has UNIQUE constraints (I-03, I-04). Known limit: a crash right after the mail server accepted the email can send one extra email.

## Time
Business code reads time only from the injected clock (`clock.now()`, src/clock.ts); timers come from config. Integration tests use a `FakeClock` with real timestamps (I-35: the real 10-minute rule; I-36: a worker that was down for an hour). E2E uses short timers (PAYMENT_WINDOW_SECONDS=20). No test waits 10 real minutes. Only the worker's loop timing uses the real clock (scheduling, not a business rule).

## Rules
- A task is "done" only when its own tests pass **and** `npm run test:ci` is green.
- Test names start with the plan ID (`I-01 last item [N3]`). New tests get the next free ID.
- Never skip, delete or weaken a test to get green. Moving a check to a lower level is allowed only when the new test is listed in "Moved out of E2E".

## Not tested (on purpose, documented)
Load tests, penetration tests, real banks, real emails, visual pixel tests. Reason: out of scope (requirements), and they cost CI time.
