# Test plan v1 (5 Dec 2026)

Idea (Mehdi): **check everything while building, but keep CI small and cheap.**
- **Set 1 = Full check** (local). Many E2E tests: every flow and every state on the design. The overnight loop uses them to prove each task really works. `npm run test:full`. Not run on every push; also a manual CI button before a big release.
- **Set 2 = CI** (every push). Unit tests for maths and rules, integration tests (real Postgres) only for money risks, 1 E2E smoke test. `npm run test:ci`. Target **under ~2 min**.
- Set 1 always includes Set 2.

Interview line: "I verify everything while building, but CI keeps only the tests that protect money, so deployment stays fast and cheap."

## Tools (proposal)
| Level | Tool | Why |
|---|---|---|
| Unit | Vitest | Fast, TypeScript, same tool for API and React |
| Integration | Vitest + Supertest + real PostgreSQL (Docker service in CI) | Races and locks only show up on a real DB; a fake DB would lie |
| E2E | Playwright (desktop + one phone size) | Real browser, works with docker compose |

Time control: the code reads time from one injected **clock**, and timers come from config. Tests use a fake clock or short timers (e.g. 10 min -> 3 s). No test waits 10 real minutes.
Races: run two requests at the same time with `Promise.all` against the real DB.

## Set 2: CI (every push)

### Unit (pure functions, no DB)
| ID | Given / When / Then | Links |
|---|---|---|
| U-01 | Given 2 lines in GB / When total is calculated / Then each line = price x qty - discount + 20% VAT, total = sum of lines, all in minor units | F4, N8, D-07 #3 |
| U-02 | Given a line with a half penny / When rounded / Then round half-up per line | D-07 #4 |
| U-03 | Given delivery IE + currency EUR, and delivery GB + currency EUR / When calculated / Then VAT 23% and 20%, currency EUR | F4, D-07 #5 |
| U-04 | Given a category coupon / When applied / Then only items of that category get the discount; no category = all items | D-04 |
| U-05 | Coupon rejected with the right reason: unknown, expired, not owner, no matching items | F3, D-04 |
| U-06 | Given the state table / When every move is tried / Then allowed moves pass, all others are refused (e.g. paid -> pending, refunded -> refunded) | F25, F14 |
| U-07 | Given internal states / When mapped / Then the customer label and allowed actions match status-labels.md | F21, D-10 |
| U-08 | Quantity 0, 100, negative, not a number -> refused | N11, D-07 #9 |
| U-09 | Webhook check: wrong secret, wrong order, wrong amount -> refused | N14, D-06 |
| U-10 | Given a basket and a route / When the header is built / Then the count = sum of quantities, and the mobile title and back link match the page (T39a) | UI, docs/ui-spec.md §2 |
| U-11 | Given a priced line with a coupon / When the discount is shown incl. VAT / Then price incl. VAT x qty - shown discount = line total; a line without a coupon shows 0 (T39d) | D-07, docs/ui-spec.md rule 2c |
| U-12 | Given order lines / When summarised / Then itemCount = sum of quantities and itemsSummary = "first name ×qty, +n more" (T39h) | docs/ui-spec.md 06 |
| U-14 | Given every event type the server writes and every label / When the order page builds history and titles / Then each event has a text (internal ones hidden) and closed orders get the design 08 title (T39i) | docs/ui-spec.md 07/08, decision 3 |
| U-13 | Given an order time and the server time / When shown in My orders / Then "Today, HH:MM" (London time), "Yesterday" or "2 Dec" (year added if not this year) (T39h) | docs/ui-spec.md 06, A06 |

### Integration (API + real Postgres): money risks only
| ID | Story / Given / When / Then | Links |
|---|---|---|
| I-01 | **Last item.** Stock = 1 / 2 customers create an order at the same time / Then exactly 1 succeeds, stock = 0, never -1 | N3, D-03 |
| I-02 | **Coupon twice.** One coupon / 2 orders use it at the same time / Then 1 succeeds, the other gets "already used in another open order" | N3, D-04 |
| I-03 | **Double refund.** Paid order / 2 refund requests at the same time / Then 1 refund row, amount = paid amount | F18, N9, D-05 |
| I-04 | **Bank message twice.** Same event ID sent twice / Then processed once, both answered OK | F14, N9, D-06 |
| I-05 | **Out of order.** "completed" then a late "pending" / Then order stays paid | F14, D-06 |
| I-06 | **Expiry.** Timer 1 runs out / sweep runs / Then expired, stock and coupon back, abandoned +1 | F13, F8, F9, D-01 |
| I-07 | **Expiry vs payment race.** Sweep and "completed" webhook at the same time / Then never both: either paid, or expired + automatic refund | F15, N1, D-01 |
| I-08 | **Late payment.** Order expired / "completed" arrives / Then auto refund created, label "Paid late, refunding" | F15, D-01, D-05 |
| I-09 | **Outbox in the same transaction.** Payment completes but the email job insert fails / Then nothing is saved (no paid order without its email job) | F16, N5, D-08 |
| I-10 | **Email fails.** Mail server down / Then order still paid, email retried 5 times, then "failed" and visible | F16, N5, D-07 #11 |
| I-11 | **Cancel.** Awaiting payment / customer cancels / Then cancelled, stock and coupon back at once; cancel after Pay is refused | F9b, D-09 |
| I-12 | **Double Pay.** Click Pay twice (or 2 tabs) / Then one payment attempt; second shows "already in progress" | N9, D-01 |
| I-13 | **Two workers.** 2 workers run the same sweep / Then each order is expired once, each email sent once | N1, D-08 |
| I-14 | **Never trust the client.** Request sends its own price or status / Then server ignores it and uses its own | N10 |
| I-21 | **Cancel while the bank is slow.** Processing order / customer cancels / Then refused before BANK_SLOW_NOTICE_SECONDS, allowed after (stock and coupon back); a later "completed" webhook makes an automatic late-payment refund | A08, F15 |
| I-23 | **Quote display amounts (T39d).** Quote with a category coupon / Then each line has its price incl. VAT and the discount as shown incl. VAT (0 for lines the coupon skips), items - discount = total, and the coupon category is sent | docs/ui-spec.md 03 |
| I-24 | **Order detail display discount (T39e).** Order with a 10% coupon / Then detail sends the discount as shown incl. VAT (price incl. VAT x qty - total); without a coupon 0 | A15 |
| I-25 | **My orders items (T39h).** List of orders / Then each order has itemCount (sum of quantities) and itemsSummary ("name ×qty", ", +n more"), loaded in one query | docs/ui-spec.md 06 |
| I-22 | **Pay-before time zone.** Order in winter and in summer / Then "Pay before" shows London time (UTC in winter, UTC+1 in summer) | A06 |

### E2E smoke (1 test)
| ID | Given / When / Then | Links |
|---|---|---|
| E-01 | Happy path: email -> products -> coupon -> review -> Pay -> Demo Bank "approve" -> "Paid" -> email in Mailpit -> refund -> "Refunded" | F1-F20 |

## Set 1: Full check (local, `npm run test:full`)
Set 2 + these E2E tests. One test per flow or state on the design (status-labels.md). Desktop, plus phone size for E-20.

| ID | Flow / state checked on screen | Links |
|---|---|---|
| E-02 | Unknown email -> clear message | F2, D-07 #2 |
| E-03 | Prices incl. VAT in customer currency; "Not available in your currency" cannot be added | F1, D-10 #1 |
| E-04 | Stock labels: "Ships later" orderable, "Sold out" not, "Only N left" caps quantity | F8, D-10 #2 |
| E-05 | Each coupon message (unknown, expired, in use, no match, success) | F3, D-04 |
| E-06 | Review shows lines, discount, "Includes VAT", total; same numbers as the API | F5 |
| E-07 | Create fails because stock changed -> basket updated + message | N23, D-10 #9 |
| E-08 | Awaiting payment: countdown text, Pay and Cancel shown | F23, D-10 #7 |
| E-09 | Cancel -> "Cancelled", coupon usable again in a new order | F9b, D-09 |
| E-10 | Choose bank -> Demo Bank -> back -> "Payment processing"; "taking longer" text after 2 min (fake clock) | D-10 #4, #5 |
| E-11 | Bank rejects -> "Payment failed" -> Try again creates a new order (price-change message if changed) | F12, D-02 |
| E-12 | No payment for 10 min (fake clock) -> "Expired" without page refresh | F13 |
| E-13 | Bank silent 15 min -> status check -> paid or expired | D-01 Timer 2 |
| E-14 | Late payment -> "Paid late, refunding" -> "Refunded" | F15 |
| E-15 | Refund: confirm text -> requested -> processing -> "Refunded" | F17, F18 |
| E-16 | Refund fails after retries -> "Refund failed" + support text, never "Refunded" | F19, D-05 |
| E-17 | Email fails -> "Email not sent" note, order still paid | F16 |
| E-18 | My orders: empty state, list of this email only, open detail, event history | F20, F22, D-07 #13 |
| E-19 | Errors never show internals (no stack trace, no SQL) | N15, N23 |
| E-20 | Phone size: full happy path, buttons usable | N22, D-10 #10 |
| E-21 | Restart the worker mid-flow -> pending order still expires / email still sent | N4 |
| E-22 | Seed loads with one command; app starts from a fresh clone | D1, N21 |
| E-23 | Bank slow: "Cancel order" shows with the refund note; clicking it shows "Cancelled" | A08 |
| E-24 | Screenshot run (`npm run ui:check`, not in test:ci/test:full): every screen and order state at 1280 and 375 saved to test-results/ui-check/ for a human to compare with docs/design/png | T39k, docs/ui-spec.md section 4 |

## Rules for the overnight loop
- A task is "done" only when its own tests pass **and** `npm run test:ci` is green.
- Tests are written from this plan (requirement IDs in the test name, e.g. `I-01 last item [N3]`).
- Never skip, delete or weaken a test to get green; write the problem in blockers.md instead.

## Not tested (on purpose, documented)
Load tests, penetration tests, real banks, real emails, visual pixel tests. Reason: out of scope (requirements), and they cost CI time.
