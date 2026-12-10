# Setup Instructions (details)

> Short version: [README.md](../../README.md). This page has every step, the env variables and troubleshooting.

A take-home for Fena, by Mehdi. It is **not** an official Fena product.

A customer picks products, pays with a (fake) bank, and can ask for a refund. Behind it: a Node/TypeScript API and worker, a React web app, PostgreSQL, a fake bank called "Demo Bank", and Mailpit to catch emails.

![The orders page](../screenshots/orders.png)

## 1. Quick start with Docker (one command)

You need Docker Desktop (or Docker Engine) with Docker Compose. Nothing else.

```bash
docker compose up --build
```

The first build takes a few minutes. When the logs calm down, open:

| What                   | URL                                                  |
| ---------------------- | ---------------------------------------------------- |
| Web app (the shop)     | http://localhost:5173                                |
| API                    | http://localhost:3000/health (answers `{"status":"ok"}`) |
| Demo Bank              | http://localhost:4000 (control panel)                |
| Mailpit (emails)       | http://localhost:8025                                |
| Demo tools (simulator) | http://localhost:5173/simulator                      |

The API container creates the tables and the sample data by itself on start.

There is no login. Type one of these sample emails on the first page:

| Email                      | Country | Currency | Coupons                                   |
| -------------------------- | ------- | -------- | ----------------------------------------- |
| `alice.gb@example.com`     | GB      | GBP      | `SAVE10`, `FURN20` (furniture), `OLD15` (expired) |
| `brian.ie@example.com`     | IE      | EUR      | `TECH25` (electronics)                    |
| `ciara.ie-gbp@example.com` | IE      | GBP      | none                                      |

Stop: `Ctrl+C`, then `docker compose down`. Add `-v` to also delete the data.

## 2. Demo walkthrough (about 5 minutes)

1. **Order and pay.** Open http://localhost:5173, type `alice.gb@example.com`, click **Continue**. Click **Add** on 2 products, then **Review order**. Type coupon `SAVE10`, click **Apply**, then **Create order**. Click **Pay ... with your bank**, then choose **Demo Bank**.
2. **Bank says yes.** The Demo Bank page opens in a new tab. Click **Approve payment** there. Go back to the shop tab: the order turns **Paid** by itself, no reload needed.
3. **See the email.** Open Mailpit (http://localhost:8025). The email "Your order ... is confirmed" is there.
4. **Refund.** Click **View order**, then **Request refund**, then **Yes, refund**. In a few seconds the order is **Refunded**.
5. **Bank says no.** Make a new order and pay, but click **Decline payment (fail)**. The order is **Payment failed**. Click **Try again**: you get a new order with the same items.
6. **Late payment.** Make a new order and pay, but click **Leave pending (no answer yet)**. Wait until the order is **Expired** (about 1 minute with the short timers below). Then open the Demo Bank control panel (http://localhost:4000), find the order reference and click **Send completed webhook now**. The order shows **Paid late, refunding**, and a few seconds later **Refunded**: the money goes back by itself.
7. **Make things break.** On http://localhost:5173/simulator (link **Demo tools** at the bottom) you can make emails or refunds fail, and see the outbox jobs and emails.

### Short timers for the demo

By default the customer has 10 minutes to pay and the bank has 15 minutes to answer. For a demo, make them short. Create a file `docker-compose.override.yml` next to `docker-compose.yml` (Docker Compose reads it by itself):

```yaml
x-short-timers: &short-timers
  PAYMENT_WINDOW_SECONDS: "60"
  BANK_WINDOW_SECONDS: "60"
  BANK_SLOW_NOTICE_SECONDS: "20"
  SWEEP_INTERVAL_MS: "2000"

services:
  api:
    environment: *short-timers
  worker:
    environment: *short-timers
```

Then run `docker compose up --build` again. Delete the file to go back to normal timers.

## 3. Without Docker

You need:

- **Node 24** (tested with 24.5) and **npm 11**
- **PostgreSQL 16 or 17** on `localhost:5432`, user `postgres`, password `postgres`
- **Mailpit** on `localhost:1025` (SMTP) and `localhost:8025` (web)

On a **Mac** you do not need to install Postgres or Mailpit: `npm run services` starts both inside the project folder (`.local/`, git-ignored). It also creates `.env` and the sample data the first time.

**Mac, step by step (two terminals):**

```bash
npm ci
```

```bash
npm run services
```

Keep that terminal open. In a second terminal:

```bash
npm run dev
```

`npm run dev` starts the API, the worker, the Demo Bank and the web app. Open http://localhost:5173. `Ctrl+C` stops each one.

**Linux / Windows, or your own Postgres:**

1. Start Postgres and Mailpit. Easiest: `docker compose up -d postgres mailpit`.
2. `cp .env.example .env`
3. `npm ci`
4. `npm run db:migrate && npm run db:seed`
5. `npm run dev`

Timers come from `.env`, so for a short demo just change the numbers there (see section 6).

## 4. Tests

| Command                  | What it runs                                                                          | Time        |
| ------------------------ | ------------------------------------------------------------------------------------- | ----------- |
| `npm run test:unit`      | Unit tests: money, prices, VAT, coupons, state rules (`packages/shared`)              | seconds     |
| `npm run test:int`       | Integration tests on a **real** Postgres test database (payments, races, refunds...)  | ~30 s       |
| `npm run test:e2e:smoke` | One browser test of the happy path                                                    | ~20 s       |
| `npm run test:ci`        | Lint + typecheck + unit + integration + smoke                                         | under 2 min |
| `npm run test:full`      | `test:ci` + every browser test, desktop and phone size (short timers)                 | ~6 min      |

> **CI status note:** the workflows are ready, but GitHub does not start jobs on my account because of a billing issue on the account (not the code). I ran the same CI job on my Mac with [`act`](https://github.com/nektos/act): all green, `test:ci` in 42 s.

The tests use their own database (`orders_test`) and start their own API, worker, bank and web app. So **stop the Docker app first** (`docker compose stop`): they need the same ports.

**Mac (easiest):**

```bash
npm ci
```

```bash
npm run setup:local
```

```bash
npm run test:local
```

`setup:local` installs the test browser (Chromium) once. `test:local` starts Postgres and Mailpit, runs `test:ci`, and stops them again. `npm run test:local:full` does the same for `test:full`.

**Any machine, with Docker for the database:**

```bash
docker compose up -d postgres mailpit
```

```bash
docker compose exec postgres createdb -U postgres orders_test
```

```bash
cp .env.example .env && npm ci && npx playwright install chromium
```

```bash
npm run test:ci
```

(`createdb` is needed only once. It says "already exists" the next time: that is fine.)

## 5. Project structure

```
apps/
  server/        API (src/api.ts) and worker (src/worker.ts)
    src/modules/ one folder per area: orders, payments, refunds, email, jobs, catalogue, sim
    src/db/      SQL migrations, migrate and seed scripts
    test/        integration tests (real Postgres)
  web/           React app (Vite, React Router, TanStack Query, Tailwind)
  fake-bank/     "Demo Bank": pay page, webhooks, control panel
packages/
  shared/        pure code used by server and web: money, pricing, states, labels, types
e2e/             Playwright browser tests
seed/            sample customers and products (JSON)
scripts/         dev runner, local Postgres + Mailpit, compose check
docs/            one-pagers/ (for humans), annex/ (details), for-ai/ (strategy, design, ui-spec, handoff, AI log)
```

## 6. Environment variables

Copy `.env.example` to `.env`. The server checks every value when it starts (`apps/server/src/config.ts`).

| Name                        | Default                                                      | Meaning                                                        |
| --------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- |
| `DATABASE_URL`              | none (required)                                              | Main database                                                  |
| `DATABASE_URL_TEST`         | none                                                         | Test database. Tests wipe it.                                  |
| `API_URL`                   | `http://localhost:3000`                                      | Where the API runs (the bank sends webhooks here)              |
| `WEB_URL`                   | `http://localhost:5173`                                      | Where the web app runs (the bank sends the customer back here) |
| `BANK_URL`                  | `http://localhost:4000`                                      | Where the server calls the Demo Bank                           |
| `BANK_PUBLIC_URL`           | same as `BANK_URL`                                           | Bank address for the browser (differs inside Docker)          |
| `WEBHOOK_SECRET`            | none (required)                                              | Shared secret to sign bank webhooks. Same value for the bank.  |
| `SMTP_HOST` / `SMTP_PORT`   | `localhost` / `1025`                                         | Where emails go (Mailpit)                                      |
| `PAYMENT_WINDOW_SECONDS`    | `600`                                                        | Timer 1: time to pay before the order expires                  |
| `BANK_WINDOW_SECONDS`       | `900`                                                        | Timer 2: time the bank has to answer after Pay                 |
| `BANK_SLOW_NOTICE_SECONDS`  | `120`                                                        | After this, the customer may cancel while the bank is silent   |
| `SWEEP_INTERVAL_MS`         | `30000`                                                      | How often the worker looks for expired orders                  |
| `JOB_POLL_INTERVAL_MS`      | `1000`                                                       | How often the worker picks up jobs (emails, refunds)           |
| `EMAIL_MAX_ATTEMPTS`        | `5`                                                          | Email tries before "Email not sent"                            |
| `REFUND_MAX_ATTEMPTS`       | `3`                                                          | Refund tries before "Refund failed"                            |
| `RETRY_BASE_MS`             | `2000`                                                       | First wait between tries (it grows each time)                  |
| `JOB_LOCK_TIMEOUT_SECONDS`  | `300`                                                        | A job "running" longer than this is taken by another worker    |
| `PAY_RATE_LIMIT_PER_MINUTE` | `10`                                                         | Max Pay clicks per minute per IP address                       |
| `VAT_RATES`                 | `{"GB":2000,"IE":2300}`                                      | VAT per delivery country, in basis points (2000 = 20%)         |
| `ENABLE_DEV_ENDPOINTS`      | `false`                                                      | `true` turns on the Demo tools page. Never in production.      |

The Demo Bank reads `BANK_PORT` (default `4000`) and `WEBHOOK_SECRET`.

## 7. Troubleshooting

- **"Port is already allocated" / "address already in use".** Something else uses 5432, 1025, 8025, 3000, 4000 or 5173. Often it is the Docker app while you run tests, or the other way round. Run `docker compose stop`, or stop `npm run services`. To see who uses a port: `lsof -i :5432`.
- **Intel or Apple Silicon (ARM) Mac.** Both work. All Docker images exist for both. `npm run services` downloads the right Mailpit for your chip. Homebrew may not have ready-made Postgres for Intel Macs: that is why `npm run services` exists.
- **`docker: command not found` on a Mac.** Open Docker Desktop once (`open -a Docker`). If it still fails, add `/Applications/Docker.app/Contents/Resources/bin` to your `PATH`.
- **Start the data from zero.** Docker: `docker compose down -v`, then `docker compose up --build`. Without Docker: `npm run db:migrate && npm run db:seed` (the seed is safe to run twice). `npm run db:reset` wipes only the **test** database.
- **`database "orders_test" does not exist`.** Run the `createdb` command from section 4.
- **Playwright: "Executable doesn't exist" / browser missing.** Run `npx playwright install chromium` (on a Mac: `npm run setup:local`).
- **`package-lock.json` changed after `npm install`.** Use `npm ci` instead. It installs exactly what the lockfile says.

## 8. More docs

| Doc                                                              | What is inside                                     |
| ---------------------------------------------------------------- | -------------------------------------------------- |
| [spec.md](../../spec.md)                                               | Full spec: data, state table, API, rules           |
| [docs/for-ai/strategy/decisions.md](../for-ai/strategy/decisions.md)         | Decisions D-01 to D-10 (timers, stock, refunds...) |
| [docs/for-ai/strategy/architecture.md](../for-ai/strategy/architecture.md)   | How the parts talk to each other                   |
| [docs/for-ai/strategy/requirements.md](../for-ai/strategy/requirements.md)   | Requirement IDs (F.., N..)                         |
| [docs/for-ai/strategy/test-plan.md](../for-ai/strategy/test-plan.md)         | Every test ID and what it proves                   |
| [context.md](../../context.md)                                         | Assumptions and how each one was decided           |
| [docs/for-ai/design/status-labels.md](../for-ai/design/status-labels.md)     | Every text the customer can see                    |
| [docs/for-ai/ai-log.md](../for-ai/ai-log.md)                                 | How AI was used to build this                      |

## Seed data

`seed/customers.json` and `seed/products.json` hold the sample customers, coupons and products. `npm run db:seed` updates them: product and customer fields are refreshed, stock and order counters are kept.
