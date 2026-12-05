# Build context is the repo root (npm workspaces share one lockfile): docker compose sets it.
FROM node:24-bookworm-slim
WORKDIR /app
COPY . .
RUN npm ci
EXPOSE 5173
CMD ["npm", "-w", "apps/web", "run", "dev", "--", "--host", "0.0.0.0"]
