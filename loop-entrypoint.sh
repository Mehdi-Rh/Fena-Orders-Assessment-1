#!/usr/bin/env bash
# Starts Postgres + Mailpit inside the container, sets git identity, then runs the loop.
set -euo pipefail

PGBIN=/usr/lib/postgresql/16/bin
PGDATA="$HOME/pgdata"
if [ ! -d "$PGDATA" ]; then
  "$PGBIN/initdb" -D "$PGDATA" -U postgres --auth=trust > /dev/null
fi
"$PGBIN/pg_ctl" -D "$PGDATA" -l "$HOME/postgres.log" -o "-c listen_addresses=localhost -k /tmp" -w start
for db in orders orders_test; do
  psql -h localhost -U postgres -tc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 \
    || psql -h localhost -U postgres -c "CREATE DATABASE $db" > /dev/null
done

mailpit --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025 > "$HOME/mailpit.log" 2>&1 &

export DATABASE_URL="postgres://postgres:postgres@localhost:5432/orders"
export DATABASE_URL_TEST="postgres://postgres:postgres@localhost:5432/orders_test"
export SMTP_HOST=127.0.0.1 SMTP_PORT=1025

git config --global user.name "${GIT_USER_NAME:-Overnight loop}"
git config --global user.email "${GIT_USER_EMAIL:-loop@localhost}"
git config --global --add safe.directory /workspace
git config --global init.defaultBranch main

echo "Postgres + Mailpit running. Starting: $*"
exec "$@"
