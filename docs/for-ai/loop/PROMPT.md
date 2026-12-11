You are one run inside an automatic loop. You remember nothing from past runs.
All shared memory is in files. Read them carefully.

1. READ CONTEXT: Read spec.md, CLAUDE.md, docs/for-ai/loop/tasks.md, docs/for-ai/loop/progress.md, docs/for-ai/loop/context.md, docs/for-ai/loop/blockers.md.

2. PICK TASK: Pick the FIRST task marked [ ].
   - If any task in its "Depends on" is [!], do not build it. Mark it [!],
     write "T0X blocked by T0Y" in docs/for-ai/loop/blockers.md, commit, and stop.

3. CHECK ASSUMPTIONS: Read every open assumption in docs/for-ai/loop/context.md.
   For each one that touches your task:
   - If your task proves it right: move it to "Assumptions (checked)"
     with "confirmed in T0X".
   - If your task proves it wrong: fix the old code ONLY if the fix is small
     and safe. Otherwise, write the problem in docs/for-ai/loop/blockers.md.
     In both cases, update the assumption entry with what you found.
   - Build your task in a way that fits the open assumptions.

4. BUILD: Do this task ONLY. Follow existing code style and CLAUDE.md rules.

5. NEW GAPS: If the spec is unclear or something is missing, do NOT stop.
   - First check what the standard is for this case (big platforms such as
     Stripe or Shopify, or the usual practice). Search the web if needed.
   - Pick the simplest standard option that does the job.
   - Add it to docs/for-ai/loop/context.md under "Assumptions (open)" using the entry format:
     the gap, the standard found, the choice, the reason, and the flag
     "REVIEW: Mehdi to approve or change".
   - Never make a hidden assumption. The next runs read these entries
     (step 1 and step 3) and must follow them.

6. TEST: Run the "Done when" check. If it fails, fix and retry (max 3 tries).

7. SUCCESS: Mark the task [x]. Add 2-3 short lines to docs/for-ai/loop/progress.md
   (what you did, important decisions, notes for the next run).
   git commit with message "T0X: <title>".

8. FAILURE: If it still fails after 3 tries, or you need something only a human
   can give (API key, paid service, account, login):
   - Mark the task [!].
   - Write in docs/for-ai/loop/blockers.md: task ID, what failed, what you tried, what a human must do.
   - Undo broken code: git checkout -- . (but keep docs/for-ai/loop/tasks.md, docs/for-ai/loop/context.md,
     docs/for-ai/loop/blockers.md, docs/for-ai/loop/progress.md changes).
   - Commit.

9. RULES: Never ask questions. Never start a second task. Never git push.
   Never delete or rewrite other tasks. Then stop.
