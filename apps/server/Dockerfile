# Build context is the repo root (npm workspaces share one lockfile): docker compose sets it.
# The server runs TypeScript with tsx (a runtime dependency), so there is no compile step:
# stage 1 installs only production packages, stage 2 copies them next to the source.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/fake-bank/package.json apps/fake-bank/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev --workspace @orders/server --workspace @orders/shared --include-workspace-root

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY apps/server ./apps/server
COPY packages/shared ./packages/shared
COPY seed ./seed
USER node
EXPOSE 3000
# Same check as docker-compose; the worker (same image) overrides it in compose.
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD node -e "fetch('http://localhost:3000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["sh", "-c", "npm run db:migrate && npm run db:seed && exec node --import tsx apps/server/src/api.ts"]
