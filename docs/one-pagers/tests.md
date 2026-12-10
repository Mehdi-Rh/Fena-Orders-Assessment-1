# Automated Tests

I chose the test scenarios by **risk**, not to reach a coverage percentage. The riskiest ones touch money, so they run on a real PostgreSQL. Each section below links to its detail in the annex.

## 1. Money risks (tested first)

📖 **Read more:** [Details and test IDs (I-01 to I-36)](../annex/tests-details.md#1-the-scenarios-i-chose-first-money-risks)

| Risk | What the test proves |
|---|---|
| Double refund | Two refund clicks at once give 1 refund. A database unique rule blocks the second. |
| Duplicate webhook | The bank sends "paid" twice. The order changes once, 1 email is sent, and the counter goes up once. |
| Expiry vs payment race | Expiry and "paid" at the same moment: only one wins. If "expired" wins, the money is refunded. |
| Last item | Two buyers, one chair: one wins, stock never goes below 0. |
| Same coupon twice | One order wins, the other gets a clear message. |
| Lost email | If the email job cannot be saved, "paid" is not saved either (outbox). |
| Email down | Retries, then "failed". The order stays paid. |
| Worker crash during a refund | The job runs again with the same refund id, so there is still only 1 refund. |
| Worker down for an hour | On restart, every overdue order expires once. |
| Double Pay | One attempt, one bank payment. |
| Trusting the browser | Prices and status sent by the browser are ignored. |
| The 10-minute rule | Open at 9:59, expired at 10:00. |

## 2. How the hard tests work

📖 **Read more:** [this section in detail](../annex/tests-details.md#2-how-the-hard-tests-work)

- **Real races.** A helper locks the order row, starts every request on its own database connection, then releases the lock. So the requests really run at the same time (`Promise.all` alone does not guarantee this).
- **Injected clock.** The code gets the time from a `clock` object, not from `Date.now()`. Tests use a fake clock, so "10 minutes later" takes 0 seconds.
- **Crash tests.** We stop a job in the middle, run it again, and check that nothing is half-saved or done twice.

## 3. Two test sets

📖 **Read more:** [Sets and timing](../annex/tests-details.md#3-two-test-sets) · [levels and counts](../annex/tests-details.md#4-the-levels)

| Set | Runs | Contains |
|---|---|---|
| `npm run test:ci` | Every push | Lint, types, unit, component, all integration tests, 2 short browser tests of the main journeys |
| `npm run test:full` | Every night, or with a button | `test:ci` + 8 more browser journeys (desktop and phone) |

Levels: unit (money, VAT, coupons, states) · component (React screens) · integration (API + real Postgres) · end-to-end (Playwright). 183 test cases. Names start with an ID like `I-03`, so you can find them.

> **CI note:** the workflow is ready, but GitHub does not start jobs on my account because of a billing issue on the account (not the code). So I ran the same CI job on my Mac with [`act`](https://github.com/nektos/act) (it runs the GitHub workflow in Docker): all green. **183 test cases. `test:ci` passes in 42 s.**

## 4. Not tested, and why

📖 **Read more:** [Table with the reason for each](../annex/tests-details.md#5-what-i-did-not-test-and-why)

Load and performance, penetration tests, a real bank or email, pixel-perfect design (a screenshot script exists for a human), many API servers at once. The brief does not ask for these in a local demo. The database locks that make many servers safe are tested directly.

Rules I followed: never skip or weaken a test to get green. No test waits 10 real minutes.
