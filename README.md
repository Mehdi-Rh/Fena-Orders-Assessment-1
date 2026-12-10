# Orders demo

A take-home for Fena, by Mehdi. It is **not** an official Fena product.

A customer picks products, pays with a fake bank ("Demo Bank"), and can ask for a refund.
Behind it: a Node/TypeScript API and worker, a React web app, PostgreSQL, and Mailpit to catch emails.

## Read this first

| Deliverable (brief section 8) | What it covers |
|---|---|
| 8.1 Source Code | This repository: https://github.com/Mehdi-Rh/Fena-Orders-Assessment-1 |
| 8.2 [Setup Instructions](#run-it-one-command) | Run it with one command (below). [Full guide](docs/annex/setup-details.md) |
| 8.3 [High-Level Architecture Diagram](docs/one-pagers/architecture.md) | Diagrams and what is built, fake, or to add |
| 8.4 [Technical Decisions and Assumptions](docs/one-pagers/decisions.md) | Gaps in the brief, key choices, limits |
| 8.5 [Automated Tests](docs/one-pagers/tests.md) | Which scenarios and why |
| 8.6 [Production Readiness](docs/one-pagers/production-readiness.md) | What a real launch needs |
| 8.7 [AI-Assisted Development](docs/one-pagers/ai-usage.md) | How I used AI: plan by day, build by night (overnight loop) |

Each doc is one page. Every section links to its details.

**How `docs/` is organised:** `one-pagers/` (short, for humans) · `annex/` (the details of each one-pager, plus the [full setup guide](docs/annex/setup-details.md)) · `for-ai/` (spec-level files used to build the app: requirements, decisions, test plan, UI spec, design).

## Run it (one command)

📖 **Read more:** [Details, ports and sample emails](docs/annex/setup-details.md#1-quick-start-with-docker-one-command) · [without Docker](docs/annex/setup-details.md#3-without-docker) · [environment variables](docs/annex/setup-details.md#6-environment-variables)

You need Docker Desktop. Nothing else.

```bash
docker compose up --build
```

The first build takes a few minutes. Then open:

| What | URL |
|---|---|
| Shop | http://localhost:5173 |
| Emails (Mailpit) | http://localhost:8025 |
| Demo Bank | http://localhost:4000 |
| Demo tools (make things fail) | http://localhost:5173/simulator |

There is no login. On the first page type `alice.gb@example.com` (GB, GBP, coupon `SAVE10`).
Other sample emails: `brian.ie@example.com` (IE, EUR), `ciara.ie-gbp@example.com`.
Stop with `Ctrl+C`, then `docker compose down`.

## Try it (2 minutes)

📖 **Read more:** [Full 7-step demo, short timers](docs/annex/setup-details.md#2-demo-walkthrough-about-5-minutes)

1. Add 2 products, click **Review order**, apply `SAVE10`, **Create order**, **Pay**, choose **Demo Bank**.
2. The bank opens in a new tab. Click **Approve payment** there. Go back to the shop tab: it shows **Paid** by itself, and the email is in Mailpit.
3. Open the order and click **Request refund**. It becomes **Refunded**.
4. Make another order and click **Decline payment**. Then try **Try again**.

## Test it

📖 **Read more:** [All test commands and setup](docs/annex/setup-details.md#4-tests) · [troubleshooting](docs/annex/setup-details.md#7-troubleshooting)

Stop the Docker app first (`docker compose stop`): tests use the same ports.

```bash
npm ci                 # install packages (once)
npm run setup:local    # Mac: installs the test browser (once)
npm run test:local     # Mac: starts Postgres and Mailpit for you, runs lint, types, unit, integration and short browser tests
npm run test:ci        # any machine that has Postgres and Mailpit running
```

> **CI note:** the workflow is ready, but GitHub does not start jobs on my account because of a billing issue on the account (not the code). So I ran the same CI job on my Mac with [`act`](https://github.com/nektos/act) (it runs the GitHub workflow in Docker): all green. **183 test cases. `test:ci` passes in 42 s.**

## Project map

📖 **Read more:** [Full structure](docs/annex/setup-details.md#5-project-structure)

```
apps/server     API and background worker
apps/web        React app
apps/fake-bank  Demo Bank
packages/shared Pure code used by both: money, VAT, states
e2e/            Browser tests
docs/           one-pagers/, annex/, for-ai/ (see above)
```
