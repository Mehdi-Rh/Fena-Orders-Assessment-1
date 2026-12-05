# Build context is the repo root (npm workspaces share one lockfile): docker compose sets it.
FROM node:24-bookworm-slim
WORKDIR /app
COPY . .
RUN npm ci
EXPOSE 4000
CMD ["node", "--import", "tsx", "apps/fake-bank/src/index.ts"]
