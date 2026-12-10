# Handoff: project status (last updated 10 Dec 2026)

Read this first in a new session. It says where the project is, what was done after the overnight loop, and what is left.

## 1. Status in one look

| Item | Status |
|---|---|
| Tasks (tasks.md) | 38 / 38 done. M: T01-T33 · S: T34-T35 · C: T36-T38 |
| Overnight loop | Finished (38 runs, logs/run-01..38.log). Not running. blockers.md is empty. |
| Assumptions (context.md) | 12 / 12 approved by Mehdi on 6 Dec. None open. A06 and A08 were changed (see 3). |
| Tests on the Mac | All green on 10 Dec (after the 6b UI fixes): lint, typecheck, unit + component 112, integration 92, smoke 2; test:full adds 7 desktop + 1 phone journeys. (7 Dec times: test:ci 35 s, test:full 2 min 07 s.) See docs/for-ai/strategy/test-plan.md v2 and progress.md "Test review". New assumption A20 to approve. |
| Docker | `docker compose up --build` works (6 Dec). Full flow checked by hand: pay -> bank approve -> webhook -> Paid -> email in Mailpit. |
| GitHub | Pushed to https://github.com/Mehdi-Rh/Fena-Orders-Assessment-1 (public, branch main). |
| GitHub CI | NOT run: "The job was not started because your account is locked due to a billing issue." Account-wide (other repos too, since Sep 2026). Needs GitHub Support. The workflows themselves are fixed (commit 3cabd5c, 7 Dec): CI Postgres now creates `orders_test`. Checked with `act` on the Mac: test:ci green in 42 s. |

## 2. Commits after the loop (newest last)

| Commit | What |
|---|---|
| 3a139cf | Local testing without Docker (`npm run test:local`), seed.test.ts flake fixed |
| 0d15869 | Review decisions: A06 London time, A08 Cancel while the bank is slow |
| ff8be61 | All remaining assumptions approved as built |
| ac7a505 | Fake-bank Docker image fixed (missing @orders/shared) |
| (this one) | This handoff, D-09 exception, ai-log facts |
| 3cabd5c | CI fix: Postgres service creates `orders_test` (ci.yml + full.yml) |

## 3. Changes made after the loop (why + where)

**Testing without Docker** (commit 3a139cf)
- The Mac is an Intel Mac. Homebrew no longer has ready-made Postgres/Mailpit for Intel, so it fails.
- `scripts/local-services.mjs` starts Postgres (npm package `embedded-postgres`, dev dependency) and Mailpit (binary downloaded once) inside `./.local/` (git-ignored). It creates `orders` + `orders_test`, `.env` and seeds on first run.
- Commands: `npm run test:local` (= test:ci), `npm run test:local:full` (= test:full), `npm run services` (keep running for `npm run dev`), `npm run setup:local` (Playwright browser).
- seed.test.ts counted every customer in the shared test DB; now it counts the 3 seed customers by email.

**A06: "Pay before HH:MM" uses London time** (commit 0d15869)
- Was UTC, so 1 hour wrong in UK/IE summer. Now `Intl` with `Europe/London` in apps/server/src/modules/orders/service.ts. Test I-22.
- Order detail by id only stays (no login in scope; ids are random UUIDs). Known limit.

**A08: Cancel while the bank is slow** (commit 0d15869; Mehdi's design)
- Problem: if the bank never answers, the order stays "processing" forever and holds stock.
- New rule: once the bank is silent longer than `BANK_SLOW_NOTICE_SECONDS` (2 min) since Pay, the customer may cancel. State table: `processing -> cancelled` (packages/shared/src/states.ts).
- Server decides: `isBankSlow()` in orders/service.ts drives both the "cancel" action in the label and the check in `cancelOrder`.
- Web: the "taking longer" box (PaymentReturnPage) and the order page show "Cancel order" + note "If your bank takes the money after you cancel, we send it back automatically."
- If the bank pays later, the webhook makes the usual late-payment refund (webhook.ts: expired OR cancelled). Label: "Your payment arrived after you cancelled the order. We are sending the money back automatically."
- Docs updated: spec.md (state table, late payment), status-labels.md, test-plan.md (I-21, I-22, E-23), context.md, decisions.md (D-09 exception).
- Order service functions now take `config` (getOrderDetail, listOrders, cancelOrder).

**Fake-bank Docker image** (commit ac7a505)
- Crashed with "Cannot find package '@orders/shared'". apps/fake-bank/Dockerfile now installs and copies packages/shared, like the server image.

## 4. Mac setup notes (things that confused us)

- `docker` command: Docker Desktop 4.49 is installed, but the `/usr/local/bin/docker` shortcut was never made. Fixed by adding `/Applications/Docker.app/Contents/Resources/bin` to PATH in `~/.zshrc` and `~/.zshenv`. Start Docker with `open -a Docker`.
- Ports: Docker app and `npm run test:local` use the same ports (5432, 1025, 8025, 3000, 4000, 5173). Run one at a time: `docker compose stop` before tests, `docker compose start` after.
- Another project (`sth-spa`) also uses 5432/1025/8025. Stop it first: `docker stop sth-spa-mailpit-1 sth-spa-db-1`.
- npm bug (npm 11.5 on the Mac): `npm install` may delete `lightningcss-*` entries from package-lock.json. Use `npm ci`. If the lockfile shrinks, restore it with git.
- GitHub token needed the `workflow` scope to push .github/workflows (`gh auth refresh -h github.com -s workflow`).

## 5. Known risks / small notes

- Docker uses Postgres 16; local tests use Postgres 17. Both work.
- docker-compose publishes ports on 0.0.0.0 (whole network). Fine for a demo.
- `console.*` calls remain in worker/errors/webhook (T34 note); logger is pino.
- In-memory rate limit on Pay (per API process only).

## 6. What is left (for Mehdi)

1. GitHub billing lock: contact https://support.github.com (Billing). Then `gh run rerun 47906097295` (the first run with the CI fix; the older run 47674373565 has the old workflow and would fail) and check CI.
2. docs/for-ai/ai-log.md: facts are filled; the personal "I asked / I decided" entries (L01...) are still to write.
3. **T39 UI match (7 Dec): built, T39a-k done.** Review the 7 decisions taken during the build (context.md A13-A19, list in docs/for-ai/ui-spec.md section 7), and look at the pictures: `npm run ui:check` saves every screen at 1280 and 375 to test-results/ui-check/ (Docker app stopped first). The Docker images show the new UI only after `docker compose up --build`.
4. Interview prep: be ready to explain each module (see CLAUDE.md folders) and the A06/A08 decisions.
5. **Test review (7 Dec, commit 379d502): done.** Still to do:
   - Approve or change context.md **A20** (5-minute job lock timeout, a stopped try counts as a failed try, one extra email possible after a crash).
   - Check the **Required** column in docs/for-ai/strategy/test-plan.md (the brief text is not in the repo; it is based on requirements.md).
   - DONE: README rewrite committed (c612e3a, one-pager README + docs/one-pagers + docs/annex); `docs/screenshots/` committed. Doc titles use the brief's exact deliverable names (section 8.1-8.7, commit 8c05aff).
   - Interview: be ready to explain at-least-once jobs + idempotent handlers, and the race helper (apps/server/test/helpers/race.ts).

## 6b. Noted UI fixes (noted 9 Dec, DONE 10 Dec)

1. DONE. "Start a new order" in My orders wrapped on two lines. Now: the button stays on one line, and the table columns have fixed minimum widths so every row lines up (they did not at 1024px, and not at 768px even before). The table now starts at 1024px; below that, cards (like the phone). Checked by measuring at 1024-1920px with the longest badge and a £12,345.67 total. apps/web/src/pages/OrdersPage.tsx.
2. DONE (A21 in context.md, approved). Demo Bank opens in a NEW tab: an empty tab is opened during the click (so browsers do not block it), then sent to the bank link (apps/web/src/bankTab.ts, ChooseBankPage.tsx). This tab goes to the return page: "Waiting for your bank", the note "The bank page opened in a new tab. Approve or decline the payment there, then come back here. This page updates by itself." and "Open the bank page again". It checks the order every 2 s. Fallbacks: tab blocked or closed early -> same-tab redirect like before; Pay refused / in progress -> empty tab closed, message shown. Tests: C-07 (6 component tests), E-01/E-11/E-15/E-17/E-20/E-23 click Approve/Decline in the bank tab and check the shop tab updates by itself; ui:check has 05b-bank-tab. Docker images show it only after `docker compose up --build`.

## 7. Quick commands

```
npm ci && npm run setup:local   # once on a new machine
npm run test:local              # fast tests (needs Docker app stopped)
npm run test:local:full         # all tests (~6 min)
npm run ui:check                # screenshots of every screen (~2 min), test-results/ui-check/
docker compose up --build       # whole app: http://localhost:5173, Mailpit :8025, Demo Bank :4000
docker compose down             # stop it
```
