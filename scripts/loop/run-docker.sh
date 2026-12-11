#!/usr/bin/env bash
# Builds the loop image and runs loop.sh inside it.
# Usage: export CLAUDE_CODE_OAUTH_TOKEN=...   then   bash scripts/loop/run-docker.sh
set -euo pipefail
# Lives in scripts/loop; builds and mounts the whole repo.
cd "$(dirname "$0")/../.."

if [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] && [ -z "${ANTHROPIC_API_KEY:-}" ]; then
  echo "Missing login. Run 'claude setup-token', then: export CLAUDE_CODE_OAUTH_TOKEN=<token>"
  exit 1
fi

if [ ! -d .git ]; then
  git init -b main
  git add -A
  git commit -m "setup loop"
fi

docker build -f scripts/loop/Dockerfile.loop -t fena-orders-loop .

# Only this folder is mounted. Keys come from env variables, never from files.
docker run --rm -it --init --name fena-orders-loop \
  -v "$PWD":/workspace \
  -e CLAUDE_CODE_OAUTH_TOKEN \
  -e ANTHROPIC_API_KEY \
  -e MODEL \
  -e GIT_USER_NAME="$(git config user.name || echo 'Overnight loop')" \
  -e GIT_USER_EMAIL="$(git config user.email || echo 'loop@localhost')" \
  fena-orders-loop bash scripts/loop/loop.sh
