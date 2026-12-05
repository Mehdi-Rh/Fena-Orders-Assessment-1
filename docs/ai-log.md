# AI log (Mehdi's working notes, feeds the "AI-assisted development" section)

Brief section 4 asks how AI helped to: analyse requirements and plan · research · implement · review and validate · find and fix issues.
Write one entry when something interesting happens (good or bad). 2-5 lines each. Keep real prompts/links. No personal data.

## Entry template
### L01 · <date> · <stage: plan | research | implement | review | fix>
- **I asked:** <prompt or short summary + link if shareable>
- **AI gave:** <what it proposed>
- **I decided:** <kept / changed / rejected>
- **Why:** <my reason, with requirement or decision ID>

## Entries already worth writing up (from the planning days)
- Requirements v1 -> v3 with 5 AI reviewer roles (Fena reviewer, Fintech CTO, PM, Security, Open Banking expert). Prompts: docs/strategy (review-prompt*.md in my notes).
- Rejected feedback: "a failed attempt should not fail the order" (CTO/PM). Kept one attempt per order. Why: D-02.
- Design review by AI (score 6/10) -> v0.2: Cancel order found, became D-09.
- Overnight loop: spec.md + tasks.md + PROMPT.md, one fresh Claude process per task in Docker. What worked / what I had to fix in the morning: <fill>
- Morning review: bugs or bad choices the loop made, and how I found them (tests, reading code, running the app): <fill>

## Loop facts to fill in the morning
- Runs: <n> · Tasks done: <n> · Blocked: <n> · Open assumptions: <n>
- Assumptions the loop made (context.md) that I kept / changed:
