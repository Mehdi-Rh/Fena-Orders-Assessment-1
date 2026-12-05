# Progress

## T01
- Set up npm workspaces, strict TS (tsconfig.base.json), ESLint 9 flat + Prettier, root Vitest config (unit only), .env.example, sample test in packages/shared.
- test:ci = lint + typecheck + test:unit. ESLint ignores docs/; Prettier ignores *.md so it does not rewrite project docs.
- Next run (T02): add a separate vitest config for integration tests (test:int); unit config includes only packages/** and apps/*/src/**/*.test.ts.
