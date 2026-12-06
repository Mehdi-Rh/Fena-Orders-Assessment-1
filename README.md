# Orders demo

Take-home demo for Fena by Mehdi · not an official Fena product.

An orders module: Node/TypeScript API and worker, React web app, PostgreSQL, a fake bank ("Demo Bank") and Mailpit for emails.

## Requirements

- Docker with Docker Compose (for the one-command run)
- Node 24 and npm (for local development and tests)

## Run everything with Docker

```bash
docker compose up --build
```

The api container runs the migrations and the seed on start (the seed is safe to run twice).

| What                  | URL                                         |
| --------------------- | ------------------------------------------- |
| Web app               | http://localhost:5173                       |
| API                   | http://localhost:3000 (`/health`)           |
| Demo Bank             | http://localhost:4000 (control panel at `/`) |
| Mailpit (emails)      | http://localhost:8025                       |
| Demo tools (simulator) | http://localhost:5173/simulator             |

Try the shop with `alice.gb@example.com` (GB, GBP) or `brian.ie@example.com` (IE, EUR).

## Local development

1. Copy `.env.example` to `.env`.
2. Start Postgres and Mailpit (`docker compose up -d postgres mailpit`).
3. Create the tables and sample data: `npm install && npm run db:migrate && npm run db:seed`.
4. Start the api, worker, fake bank and web together: `npm run dev`.

`npm run db:reset` drops and recreates the **test** database.

**Without Docker (easy way):** run `npm ci && npm run setup:local` once (installs the test browser). Then `npm run test:local` starts Postgres and Mailpit inside the project (folder `.local/`, no Docker, no Homebrew), runs `npm run test:ci` and stops them again. `npm run test:local:full` does the same for `test:full`. For `npm run dev`, keep `npm run services` running in a second terminal (Ctrl+C stops it).

## Tests

| Command                  | What it runs                                                        |
| ------------------------ | ------------------------------------------------------------------- |
| `npm run test:unit`      | Unit tests (pure rules in `packages/shared`)                        |
| `npm run test:int`       | Integration tests on the real Postgres test database                |
| `npm run test:e2e:smoke` | The happy-path browser test                                         |
| `npm run test:ci`        | Lint, typecheck, unit, integration and the smoke test (under 2 min) |
| `npm run test:full`      | `test:ci` plus every Playwright test (slower: short timers)         |

Postgres and Mailpit must be running for the integration and browser tests.

## Seed data

`seed/customers.json` and `seed/products.json` hold the sample customers, coupons and products. `npm run db:seed` upserts them: static fields are updated, stock and order counters are kept.
