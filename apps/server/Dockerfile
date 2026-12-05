# Build context is the repo root (npm workspaces share one lockfile): docker compose sets it.
FROM node:24-bookworm-slim
WORKDIR /app
COPY . .
RUN npm ci
EXPOSE 3000
CMD ["sh", "-c", "npm run db:migrate && npm run db:seed && node --import tsx apps/server/src/api.ts"]
