# Progress

## T01
- Set up npm workspaces, strict TS (tsconfig.base.json), ESLint 9 flat + Prettier, root Vitest config (unit only), .env.example, sample test in packages/shared.
- test:ci = lint + typecheck + test:unit. ESLint ignores docs/; Prettier ignores *.md so it does not rewrite project docs.
- Next run (T02): add a separate vitest config for integration tests (test:int); unit config includes only packages/** and apps/*/src/**/*.test.ts.

## T02
- Added config.ts (Zod; `loadDbConfig` for scripts/test setup that only need DB URLs), clock.ts (realClock + FakeClock), db/pool.ts (`createPool`, `withTransaction`), db/migrate.ts (runner + `--reset`), 001_init.sql with all spec tables. bigint is parsed to number in pg.
- Scripts: db:migrate, db:reset (test DB), test:int (vitest.int.config.ts, globalSetup resets test DB); test:ci now includes test:int. Scripts load `.env` if present (`--env-file-if-exists`).
- Next run (T03): seed needs products.id type decision, see A01. Postgres is reachable at localhost:5432 in the loop container.
