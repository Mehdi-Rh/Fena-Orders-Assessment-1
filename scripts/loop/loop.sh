#!/usr/bin/env bash
# The overnight loop: one fresh Claude process per task.
set -uo pipefail

MAX_RUNS=40              # change me
RUN_TIMEOUT=90m          # one run can never hang all night
MAX_LIMIT_WAITS=12       # usage limit hit: wait 30 min, up to 12 times (6 h)

# This script lives in scripts/loop; its notes (tasks, prompt, context) in docs/for-ai/loop.
# The AI works from the repo root.
cd "$(dirname "$0")/../.."
L=docs/for-ai/loop
mkdir -p logs

first_open_task() { grep -m1 -E '^- \[ \] T[0-9]+' "$L/tasks.md" | sed -E 's/^- \[ \] (T[0-9]+).*/\1/'; }
task_mark() { grep -m1 -E "^- \[.\] $1:" "$L/tasks.md" | sed -E 's/^- \[(.)\].*/\1/'; }

summary() {
  echo
  echo "===== SUMMARY ====="
  echo "Done    [x]: $(grep -cE '^- \[x\] T' "$L/tasks.md")"
  echo "Blocked [!]: $(grep -cE '^- \[!\] T' "$L/tasks.md")"
  echo "Left    [ ]: $(grep -cE '^- \[ \] T' "$L/tasks.md")"
  open=$(sed -n '/^## Assumptions (open)/,/^## Assumptions (checked)/p' "$L/context.md" | grep -cE '^A[0-9]+' || true)
  echo "Open assumptions in $L/context.md: $open"
  echo "Blocked tasks:"; grep -E '^- \[!\] T' "$L/tasks.md" || echo "  none"
  echo "Logs: logs/run-*.log"
}

fail_streak=0
last_failed=""
limit_waits=0
run=0

while [ "$run" -lt "$MAX_RUNS" ]; do
  task=$(first_open_task)
  if [ -z "$task" ]; then echo "No [ ] tasks left."; break; fi

  run=$((run + 1))
  log=$(printf 'logs/run-%02d.log' "$run")
  echo "[$(date '+%H:%M')] Run $run/$MAX_RUNS -> $task"

  timeout "$RUN_TIMEOUT" claude -p "$(cat "$L/PROMPT.md")" \
    --dangerously-skip-permissions \
    --output-format stream-json --verbose \
    ${MODEL:+--model "$MODEL"} > "$log" 2>&1

  mark=$(task_mark "$task")

  # Usage limit: not the task's fault. Wait and retry the same task.
  if [ "$mark" = " " ] && tail -n 20 "$log" | grep -qiE "usage limit|hit your limit|limit reached"; then
    limit_waits=$((limit_waits + 1))
    if [ "$limit_waits" -gt "$MAX_LIMIT_WAITS" ]; then echo "Usage limit too long. Stopping."; break; fi
    echo "Usage limit hit. Waiting 30 min ($limit_waits/$MAX_LIMIT_WAITS)..."
    git diff > "${log%.log}.diff"; git reset --hard -q; git clean -fdq
    run=$((run - 1))
    sleep 1800
    continue
  fi

  case "$mark" in
    x) echo "   $task done."; fail_streak=0 ;;
    !) echo "   $task blocked (see $L/blockers.md)."; fail_streak=0 ;;
    *)
      echo "   $task NOT finished. Saving diff and resetting to the last commit."
      git diff > "${log%.log}.diff"
      git reset --hard -q
      git clean -fdq
      if [ "$task" = "$last_failed" ]; then fail_streak=$((fail_streak + 1)); else fail_streak=1; fi
      last_failed="$task"
      if [ "$fail_streak" -ge 2 ]; then echo "$task failed 2 runs in a row. Stopping."; break; fi
      ;;
  esac
done

summary
