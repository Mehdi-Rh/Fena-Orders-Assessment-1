# AI-Assisted Development (details)

> Short version: [ai-usage.md](../one-pagers/ai-usage.md). Raw working notes: [ai-log.md](../for-ai/ai-log.md).

**AI wrote all of the code. My job was the thinking, the plan, the review and the checks.**
I split my work in two: **thinking time** (with me at the laptop) and **building time** (AI alone, overnight or while I rest).

## 1. My method, step by step

I first wrote a plan of the steps to follow, and asked AI to guide me through each one.

| # | Step | What came out of it |
|---|---|---|
| 1 | Extract the rules from the brief | Project rules in `CLAUDE.md` (money in minor units, one transaction per status change, outbox, injected clock, never weaken a test…) |
| 2 | Functional and non-functional requirements | `requirements.md`, with Must / Should / Could priorities |
| 3 | Find the gaps in the brief and decide | 10 decisions (D-01 to D-10), each with a reason and an "is it standard?" check |
| 4 | Global architecture | API + worker + PostgreSQL + outbox + fake bank |
| 5 | UI/UX design and mockups | 9 desktop and 9 mobile screens, design tokens, status texts |
| 6 | Roadmap and tasks with detailed specs | `spec.md` (full spec) + 38 small tasks in `tasks.md`. Each task has: what to build, which files, what it depends on, and a "Done when" command or test. Priorities: Must / Should / Could |
| 7 | Test plan | Tests chosen by risk, two sets (`test:ci` and `test:full`) |
| 8 | Overnight loop | The 38 tasks built automatically (section 2) |
| 9 | Morning review | I checked every AI guess and fixed what the loop missed |

All plan files are in [docs/for-ai/](../for-ai/).

## 2. The overnight loop

### Why I work this way

- **No context switching.** When I am at the laptop, I only think, plan and research. I don't wait for code to run.
- **No blocking.** Running the code while planning means I wait, get interrupted, or hit the AI usage limit in the middle of my thinking.
- **More output from the same credit.** The loop runs when I rest and at night, when I would not use the AI anyway.

### How it never gets blocked

| Problem | What the loop does |
|---|---|
| The AI loses track in a long session | Each task runs in a **new, fresh Claude Code process**. Its only memory is files: `spec.md`, `tasks.md`, `progress.md`, `context.md`. |
| A task is unclear | Tasks are **very detailed**: what to build, which files, and a "Done when" test. |
| A decision is missing | The AI **does not stop**. It checks the industry standard, picks the simplest option, and writes it in `context.md` with "REVIEW: Mehdi to approve". **No hidden guesses.** |
| A task keeps failing | 3 tries inside the run. Then the task is marked blocked, with the reason in `blockers.md`, and the loop moves on. |
| A run breaks the code | The script saves the changes to a file and goes back to the last good commit. |
| The usage limit is reached | The script waits 30 minutes and tries the same task again (up to 6 hours). |
| A run hangs | Each run stops after 90 minutes. |
| Quality drops | `npm run test:ci` must stay green after every task, and each task is its own commit. |

Files: `scripts/loop/loop.sh`, `docs/for-ai/loop/PROMPT.md`, `scripts/loop/Dockerfile.loop` (Postgres and Mailpit inside, so the AI can run the real tests).

### Result

38 runs, 38 tasks done, 0 blocked. The AI wrote down 12 guesses. In the morning I approved 10 and changed 2 (section 4).

## 3. Review at every step

- **Self-review** of each output before moving on.
- **"Is it standard?"** For each gap, I checked what big platforms do (Stripe webhooks, Shopify and Magento for stock and coupons).
- **Reviews by other AIs.** I asked Claude to write critical review prompts, then ran them in ChatGPT, Gemini and fresh Claude sessions (sometimes also Perplexity and Grok), one role per chat. Different models have different blind spots, so together they catch more. Roles: Fena reviewer, fintech CTO, product manager, security expert, Open Banking expert. Every prompt ends with "Be critical. Do not praise."
- **I don't accept everything.** I wrote down the feedback I rejected, with the reason (example 1).
- **Lessons go back into the process.** After the UI problem (section 4), I changed how I write AI tasks.

## 4. What went wrong, and what I learned

Most important first.

### 1. The UI did not match my design.
- What happened: tasks said "build the screen per design", but did not name the design files (PNGs) and had no screenshot check. The loop built working screens that looked different.
- Fix: a new task (T39) with an exact UI spec (`docs/for-ai/ui-spec.md`) per screen and a screenshot script (`npm run ui:check`).
- Lesson: **each AI task must name its exact source files and have a "done when" that a test can check.** For UI: compare a screenshot with the design. Add a review task after each group of tasks.

### 2. A time bug: "Pay before 14:52" was 1 hour wrong in summer.
- The loop showed the time in UTC. UK and Irish customers live in London/Dublin time.
- Found by reviewing assumption A06. Fixed: Europe/London time, test I-22.

### 3. An order could stay "processing" forever.
- If the bank never answers, the order held the stock and the customer could do nothing.
- Found by reviewing assumption A08. My design: allow Cancel when the bank is slow, and refund automatically if the money arrives later (D-09 exception, tests I-21, E-23).

### 4. The fake bank Docker image crashed.
- The loop ran without Docker, so nobody had started the image.
- Found by running `docker compose up --build` myself. Lesson: run the real thing, not only the tests.

**5. Stronger tests found 3 real bugs** (see example 4).

## 5. Examples

### Example 1: Requirements review, and feedback I rejected

- **I asked** (same prompt, one role per chat):
  > You are a Fintech CTO. Focus on money correctness, consistency, failure handling […]
  > Review my requirements against the brief and against real fintech practice. […] Be critical. Do not praise.
- **AI gave:** the CTO and PM roles both said "a failed payment attempt should not fail the order" (better conversion, Open Banking failures are often temporary).
- **I decided:** rejected. One payment attempt per order, and a "Try again" button that makes a new order with the same items in one click.
- **Why:** simpler states, timers and tests, no retry-abuse loop, and one order = one clear story in the history. I wrote the trade-off down (D-02) so it can change later if data shows the need.

### Example 2: Design review found a missing feature

- **I asked:**
  > You are a senior product designer for fintech checkout and payments apps […] Review […] Customer journey, Trust, Missing states, Mobile, Accessibility […] Top 5 changes. Score out of 10. Be critical.
- **AI gave:** 6/10. One finding: an open order holds the coupon for 10 minutes, and orders cannot be edited. So a customer who wants to change their basket is blocked.
- **I decided:** added **Cancel order** (D-09). Also changed prices to "incl. VAT" everywhere and added a "Choose your bank" step (D-10).

### Example 3: The loop was told to never hide a guess

- **The loop prompt** (`PROMPT.md`, step 5):
  > If the spec is unclear or something is missing, do NOT stop. First check what the standard is […] Pick the simplest standard option […] Add it to context.md […] with the flag "REVIEW: Mehdi to approve or change". Never make a hidden assumption.
- **AI gave:** 12 written assumptions after the night (A01 to A12).
- **I decided:** approved 10 as built, changed 2 (A06 time zone, A08 stuck order, see section 4).
- **Why:** a loop that stops on every question gets nothing done overnight. A loop that guesses silently is dangerous. Written guesses + my review in the morning is the middle way.

### Example 4: Test review, and 3 bugs found

- **I asked:** an external review of my test plan.
- **AI gave:** use truly overlapping DB transactions for race tests (not `Promise.all`), add crash tests, say "at-least-once + idempotent jobs" instead of "exactly once", and move many browser tests down to faster component tests.
- **I decided:** accepted most. Skipped the worry about CI time: I measured it instead (`test:ci` about 35 s).
- **Result:** the new tests found 3 real bugs: a job left "running" by a crashed worker was never picked up again (a refund could be stuck forever), one email job could send 2 emails, and Pay on a failed order showed the wrong message. The AI stopped and listed them. I approved the fix plan (a 5-minute job lock timeout, among others).

## 6. Rules I used to stay in control

- Decisions are made by me and written down with a reason **before** code.
- Small tasks, one at a time, each with tests. `test:ci` must stay green after every task.
- Never skip or weaken a test to get green.
- Every AI guess is written down and reviewed by me.
- I run the real app myself. Tests alone are not enough.
- I must be able to explain every module. If I can't, I ask the AI to explain it, then I check the code.

## 7. Real prompts from my chats

Typos fixed, nothing else changed.

### My idea: two timers

> "Wait, why not set 2 timeouts: one for the user to click Pay after creating an order, and another for the bank response after the user clicks Pay?"

> "No wait, my idea is:
> - When the user creates an order, timeout 1 starts. If timeout 1 expires, the order expires. If the user clicks Pay, this timeout is cancelled, and we have another timeout to receive the payment: timeout 2. The first timeout has no effect in that case.
> - Once the user clicks Pay, timeout 2 starts. If it expires, we check the payment status. If it is a success, we keep the transaction. Otherwise we expire it. But if the payment succeeds by mistake after expiry, we make a refund.
>
> To be clear, I don't master the status labels, so I am not using the exact status names. What do you think?"

### The overnight loop setup prompt

<details>
<summary>Full prompt (click to open)</summary>

```text
I want to build this project overnight using an automatic loop.
Each task must run in a NEW Claude process (fresh, small context),
with full permissions, inside Docker so my computer stays safe.

Your job now is ONLY to set this up. Do NOT build the product yet.

## Step 1: Read the spec
Read spec.md. If something important is unclear or missing, ask me now.
This is the only time questions are allowed. After setup, nobody will answer.

## Step 2: Create tasks.md
Split the spec into small tasks. Rules:
- Each task is one small change that can be tested (about 30-60 min of human work).
- Order tasks so each one only needs earlier tasks (setup, then core, then features, then polish).
- Task 1 = project setup, with the test runner working.
- Use this exact format:
  - [ ] T01: <short title>
    - What: <what to build>
    - Files: <main files to create/change>
    - Depends on: <task IDs this task needs, or "none">
    - Done when: <exact command or test that must pass>
- Status marks: [ ] = to do, [x] = done, [!] = blocked.

## Step 3: Create PROMPT.md (used for EVERY loop run)
(the run prompt: see docs/for-ai/loop/PROMPT.md)

## Step 4: Create helper files
- progress.md: title only.
- blockers.md: title only.
- context.md: shared memory between runs, with two sections:
    ## Assumptions (open)
    ## Assumptions (checked)
  Entry format (one line each):
    A01 | made in T0X | what was unclear | what I assumed | why | tasks it may affect
- CLAUDE.md: short project rules (stack, folder structure, test command,
  code style), and this line: "Always read context.md before coding."

## Step 5: Docker
Create a Dockerfile and run-docker.sh:
- Install what the project needs (from the spec), plus git and Claude Code.
- Use a NON-root user (bypass mode does not work as root).
- Mount ONLY this project folder to /workspace. No other folders from my computer.
- Pass login through an env variable: CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY.
  Never write keys in files.
- Set git user.name and user.email inside the container so commits work.
- run-docker.sh builds the image and runs loop.sh inside the container.

## Step 6: Create loop.sh
- MAX_RUNS=40 at the top (easy to change).
- Before each run: stop if tasks.md has no "[ ]" left.
- Each run: claude -p "$(cat PROMPT.md)" --dangerously-skip-permissions
- Save the output of each run to logs/run-<number>.log
- Stop early if the same task fails 2 runs in a row.
- At the end, print a summary:
  tasks done [x], blocked [!], left [ ], open assumptions in context.md.

## Step 7: Finish
- git init if needed. Add a .gitignore (include logs/ and any .env files).
- Commit everything as "setup loop".
- Show me the full tasks.md list.
- Tell me the exact commands to: get my token, and start the loop.
```

</details>

The prompt each loop run receives is [PROMPT.md](../for-ai/loop/PROMPT.md).

### Review by another AI

ChatGPT reviewing Claude's work: [shared chat](https://chatgpt.com/share/6b196051-68c8-83ea-8c26-4e0f21e0259a)
