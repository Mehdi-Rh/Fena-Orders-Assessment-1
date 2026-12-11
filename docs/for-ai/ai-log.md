# AI log (Mehdi's working notes, feeds the "AI-assisted development" section)

Brief section 4 asks how AI helped to: analyse requirements and plan · research · implement · review and validate · find and fix issues.
Write one entry when something interesting happens (good or bad). 2-5 lines each. Keep real prompts/links. No personal data.

## Entry template
### L01 · <date> · <stage: plan | research | implement | review | fix>
- **I asked:** <prompt or short summary + link if shareable>
- **AI gave:** <what it proposed>
- **I decided:** <kept / changed / rejected>
- **Why:** <my reason, with requirement or decision ID>

## Entries already worth writing up (from the planning days)
- Requirements v1 -> v3 with 5 AI reviewer roles (Fena reviewer, Fintech CTO, PM, Security, Open Banking expert). Prompts: docs/for-ai/strategy (review-prompt*.md in my notes).
- Rejected feedback: "a failed attempt should not fail the order" (CTO/PM). Kept one attempt per order. Why: D-02.
- Design review by AI (score 6/10) -> v0.2: Cancel order found, became D-09.
- Overnight loop: spec.md + tasks.md + PROMPT.md, one fresh Claude process per task in Docker. What worked: 38 runs, 38/38 tasks committed, no blockers, every task kept `npm run test:ci` green. What I had to fix in the morning: see the next line.
- Morning review (6 Dec): bugs or bad choices the loop made, and how I found them:
  - "Pay before HH:MM" was in UTC, 1 hour wrong in UK/IE summer time. Found by reviewing assumption A06. Fixed: Europe/London time, test I-22.
  - No way out when the bank never answers (A08): order stuck in "processing" and holding stock. Found by reviewing A08. My design: Cancel button after the slow notice + automatic late-payment refund (D-09 exception), tests I-21, E-23.
  - Fake-bank Docker image crashed ("Cannot find package '@orders/shared'"). The loop had no Docker, so nobody ran it. Found by running `docker compose up --build`. Fixed in apps/fake-bank/Dockerfile.
  - seed.test.ts failed sometimes: it counted ALL customers in a test DB shared with other test files. Found by running the tests on my Mac. Fixed: count only the 3 seed customers.
  - Tests could not run on my Intel Mac without Docker (Homebrew no longer ships Intel builds). Added `npm run test:local` (embedded Postgres + Mailpit binary in ./.local).
- External LLM review of test plan (7 Dec). Accepted: real P0 integration tests (order creation, payment failure + Try again, refund worker crash, expiry crash, price snapshot, customer isolation, refund refused, rollback, email job run twice); stronger I-03/I-04/I-07 (truly overlapping DB transactions, DB unique constraint checked, all side effects counted); wording "at-least-once processing + idempotent handlers" instead of "exactly once"; fewer E2E (10 journeys) and new React component tests (C-01..C-06); email retries tested via the config value, not the number 5; test:ci with 2 smoke journeys and its time printed; test:full nightly + manual button; Required / Assumed / Extended labels and a brief -> tests table in test-plan.md. Skipped: CI time worry (we measure it: test:ci 35 s, test:full 2 min 07 s on my Mac).
  - The new tests found 3 real bugs the old tests missed (A20): a job left "running" by a stopped worker was never taken again (refund stuck forever), the same email job sent 2 emails, and Pay on a failed order said "already in progress". The AI stopped and listed them; I approved the fix plan (5 min lock timeout, stopped try = failed try, fake bank ignores a repeated refundId). Tests I-27, I-28, I-34, I-37-I-39.
- Final code review (11 Dec, the deadline day). An AI reviewer checked each point of two outside reviews against the code and sorted them: real money bugs, doc-only, partly wrong. I asked to fix only the important ones "without any risk": one commit per item, full tests after each, stop if a change grows.
  - Fixed: (1) the Timer 2 sweep marked an order paid without checking amount and currency (the webhook did check). Now same check, mismatch flagged once (I-41). (2) "completed" for an order we had already failed (for example our bank call timed out) was ignored, so money could be kept by mistake. Now flagged + automatic refund (I-42). (3) Pay now sends the attempt id as Idempotency-Key, so a timeout cannot make a second bank payment (I-43).
  - (4) An email check on every order endpoint touched about 14 test files, more than expected, so the AI stopped and asked me first. I chose to build it: the web sends `X-Customer-Email`, each order route checks ownership and answers 404 otherwise (I-44). Most test files use a small helper (`asCustomer`) that adds the header.
  - Docs: "differs from the brief" line for the timers, a "Not built" list and "Extras", the webhook arrow in the diagram, a neutral CI line, fewer definitions of common words. Skipped on purpose: moving the loop files into a folder (many paths in scripts, too risky on the last day).

## Loop facts to fill in the morning
- Runs: 38 · Tasks done: 38 · Blocked: 0 · Open assumptions: 0 (12 reviewed on 6 Dec)
- Assumptions the loop made (context.md) that I kept / changed: kept A01-A05, A07, A09-A12 as built; changed A06 (London time) and A08 (Cancel while the bank is slow).
