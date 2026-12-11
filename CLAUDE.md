# CLAUDE.md: project rules

Always read docs/for-ai/loop/context.md before coding.
Current status and what happened after the overnight loop: docs/for-ai/handoff.md (read it first in a new session).

## What this is
Orders module take-home (Node/TS API + worker, React web, PostgreSQL, fake bank, Mailpit). Full spec: spec.md. Tasks: docs/for-ai/loop/tasks.md (overnight loop: notes in docs/for-ai/loop/, scripts in scripts/loop/).
The human owner must explain every module in an interview: keep code simple, readable and boring. No clever tricks.

## Stack (do not change, do not add big libraries without a reason in docs/for-ai/loop/progress.md)
Node 24, TypeScript strict, npm workspaces. Express 5 + Zod. `pg` with parameterised SQL (never string-concatenate values into SQL). Plain SQL migrations. React 19 + Vite + React Router + TanStack Query + Tailwind v4. Vitest, Supertest, Playwright.

## Folders
apps/server (src/api.ts, src/worker.ts, src/modules/<name>/{routes,service,repo}.ts, test/), apps/fake-bank, apps/web, packages/shared (pure: money, pricing, states, labels, types), e2e/, seed/, docs/.

## Commands
- `npm run db:up` start local Postgres + Mailpit (inside the loop container they already run; this is a no-op there)
- `npm run db:migrate`, `npm run db:seed`, `npm run db:reset` (test DB)
- `npm run lint`, `npm run typecheck`
- `npm run test:unit`, `npm run test:int`, `npm run test:e2e:smoke`
- `npm run test:ci` (must stay green after every task, < 2 min)
- `npm run test:full` (everything)

## Code rules
1. Money: integer minor units only. Never floats. All maths in packages/shared/src/money.ts + pricing.ts.
2. Every status change: `assertMove()` from packages/shared/src/states.ts, inside a DB transaction that locks the order row first (`SELECT ... FOR UPDATE`).
3. Side effects that must not be lost (email, refund) = insert a row in `jobs` in the SAME transaction (outbox). Never call SMTP or the bank inside a request transaction.
4. Time: always `clock.now()` (src/clock.ts). Never `new Date()` / `Date.now()` in business code. Timers come from config.
5. Server computes all amounts and statuses. Ignore any price/total/status sent by the client.
6. Validate every input with Zod at the route. Errors: `{error:{code,message}}`, friendly text, no stack traces, no SQL, no secrets, no unneeded personal data in logs.
7. Config only via src/config.ts (env, Zod-validated). No secrets in code. `.env` never committed.
8. Customer texts come from packages/shared/src/labels.ts and must match docs/for-ai/design/status-labels.md word for word.
9. Small functions, clear names, a short comment on WHY for any non-obvious rule (link the requirement ID, e.g. `// D-03: stock back on expiry, not on refund`).
10. Tests: name starts with the test-plan ID (`I-01 last item [N3]`). Integration tests use the real Postgres test DB, not mocks. Never skip, delete or weaken a test to get green.
11. Web: follow docs/for-ai/design/png and docs/for-ai/design/mockups; tokens from docs/for-ai/design/tokens.css; no disabled buttons (show a short text); mobile first, 44px touch targets.
12. Keep `npm run test:ci` fast: heavy E2E goes in test:full, not test:ci.
13. Commit only through the loop instructions (docs/for-ai/loop/PROMPT.md). Never git push.
