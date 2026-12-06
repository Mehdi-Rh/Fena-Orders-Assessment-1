# Build context is the repo root (npm workspaces share one lockfile): docker compose sets it.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/fake-bank/package.json apps/fake-bank/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# The bank signs webhooks with @orders/shared, so that workspace is installed and copied too.
RUN npm ci --omit=dev --workspace @orders/fake-bank --workspace @orders/shared --include-workspace-root

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY apps/fake-bank ./apps/fake-bank
COPY packages/shared ./packages/shared
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD node -e "fetch('http://localhost:4000/').then(() => process.exit(0), () => process.exit(1))"
CMD ["node", "--import", "tsx", "apps/fake-bank/src/index.ts"]
