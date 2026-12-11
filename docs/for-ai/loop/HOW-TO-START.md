# How to start the overnight loop (Mac)

Needs: Docker Desktop running, Claude Code on the Mac (`npm i -g @anthropic-ai/claude-code`), git.

1. Unzip this folder, for example to ~/code/fena-orders. Open Terminal there.
2. Optional: put Fena's data in seed/customers.json and seed/products.json.
3. Get a token (once): `claude setup-token` -> copy the token.
4. `export CLAUDE_CODE_OAUTH_TOKEN=<paste token>`
5. `caffeinate -dims bash scripts/loop/run-docker.sh`   (caffeinate stops the Mac from sleeping)
6. Keep the Mac on power, lid open. Go to sleep.

Morning: read the SUMMARY in Terminal, then docs/for-ai/loop/blockers.md, docs/for-ai/loop/context.md (open assumptions), docs/for-ai/loop/progress.md, `git log --oneline`.
Stop early: Ctrl+C (or `docker stop fena-orders-loop`). Start again: step 5 (it continues from the first [ ] task).
Change number of runs: MAX_RUNS at the top of scripts/loop/loop.sh. Choose a model: `export MODEL=opus` before step 5.
