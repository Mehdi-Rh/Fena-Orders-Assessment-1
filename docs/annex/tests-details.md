# Automated Tests (details)

> Draft. The most important parts come first.
> The full list, with every test ID, is in [docs/for-ai/strategy/test-plan.md](../for-ai/strategy/test-plan.md).

## The idea in one line

Test each rule where it lives: maths in unit tests, screens in component tests,
**money and race conditions against a real PostgreSQL**. The browser tests only check that the journeys join up.

## 1. The scenarios I chose first: money risks

These are the bugs that lose money or upset a customer. Each one has a test.
They all run against a real Postgres, because a fake database cannot show a real race.

| Risk | What could go wrong | What the test proves | Test |
|---|---|---|---|
| Double refund | Two refund clicks at the same time pay the customer twice. | Only 1 refund row. A DB unique constraint blocks the 2nd. | I-03 |
| Duplicate webhook | The bank sends "paid" twice. We send 2 emails and count the order twice. | 1 status change, 1 email job, counter +1 once. | I-04 |
| Expiry vs payment race | The order expires at the same moment the bank says "paid". | Only one result wins. If "expired" wins, the money is refunded automatically. | I-07, I-08 |
| Last item | Two customers buy the last chair at once. | 1 order wins. Stock is 0, never -1. | I-01 |
| Same coupon twice | Two orders use one coupon at once. | 1 wins. The other gets a clear message. | I-02 |
| Lost email | The server crashes between "paid" and "send email". | Outbox: if the email job cannot be saved, the "paid" change is not saved either. | I-09 |
| Email server down | Email fails after payment. | Retries, then "failed". The order stays paid. | I-10 |
| Worker crash during refund | The worker calls the bank, then dies before "done". | The job runs again with the same refund id. Still 1 refund. | I-28 |
| Worker down for an hour | Orders should have expired while it was off. | On restart, every overdue order expires, once. | I-29, I-36 |
| Double Pay | The customer clicks Pay twice. | 1 payment attempt, 1 bank payment. | I-12 |
| Fake data from the browser | The browser sends its own price or total. | The server ignores it and calculates everything itself. | I-14 |
| The 10-minute rule | Expiry happens too early or too late. | Still open at 9:59, expired at 10:00. | I-35 |

## 2. How the hard tests work

**Real races, not `Promise.all`.**
A helper (`raceOnOrder()`) locks the order row first. Then it starts each request on its own DB connection.
Postgres shows them all waiting. Then the lock is released, so they really run at the same time.

**Time is injected.**
Business code never calls `Date.now()`. It asks a `clock` object.
Tests use a `FakeClock`, so "10 minutes later" takes 0 seconds.
Browser tests use a short timer (20 seconds) instead of 10 minutes.

**Crash tests.**
We stop a job in the middle, then run the worker again. The test checks nothing is half-saved and nothing happens twice.

## 3. Two test sets

| Set | When it runs | What is in it | Time (on my Mac) |
|---|---|---|---|
| `npm run test:ci` | Every push (GitHub Actions) | Lint, typecheck, unit, component, all integration tests on real Postgres, 2 browser smoke tests | about 35 s on my Mac, 42 s in the CI container |
| `npm run test:full` | Every night + a manual button | `test:ci` + 8 more browser journeys (desktop and phone) | about 2 min |

Why two sets: every push must stay fast (under 2 minutes), but the long browser journeys still run every day.

> **CI status note:** the workflows are ready, but GitHub does not start jobs on my account because of a billing issue on the account (not the code). I ran the same CI job on my Mac with [`act`](https://github.com/nektos/act), which runs the GitHub workflow in Docker on a fresh, empty Postgres: all steps green, `test:ci` in 42 s.

## 4. The levels

| Level | Tool | How many | Examples |
|---|---|---|---|
| Unit | Vitest | 14 scenarios | VAT and rounding, coupon rules, allowed status changes, webhook signature check |
| Component | Vitest + Testing Library | 6 scenarios | Order page shows only allowed buttons, countdown uses the server time, error messages |
| Integration | Vitest + Supertest + real Postgres | 40 scenarios | All money risks above, cancel, try again, rate limit, safe error messages |
| End to end | Playwright | 11 journeys | Pay, get the email in Mailpit, refund. Pay fails, try again, cancel. Phone size. |

183 test cases in total. Every test name starts with its plan ID (for example `I-03 double refund`), so you can find it fast.

## 5. What I did not test, and why

| Not tested | Why |
|---|---|
| Load and performance | Out of scope. It needs a real environment to mean anything. |
| Security (penetration tests) | Out of scope. Basic checks are covered: signed webhooks, rate limit, no internals in errors. |
| Real bank and real email | No real integrations in the brief. The fake bank and Mailpit are tested instead. |
| Pixel-perfect design | Fragile and slow. `npm run ui:check` takes screenshots for a human to look at. |
| Many API servers at once | The tests use one API. The DB locks that make many servers safe are tested directly. |

## Rules I followed

- A task was "done" only when its tests passed **and** `test:ci` was green.
- Never skip or weaken a test to get green.
- No test waits 10 real minutes.
