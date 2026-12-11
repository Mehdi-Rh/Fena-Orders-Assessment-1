# AI-Assisted Development

**AI wrote all of the code. I did the thinking, the plan, the review and the checks.**
My key idea: I split **thinking time** (me at the laptop) from **building time** (AI alone, overnight or while I rest).

## 1. My method

📖 **Read more:** [this section in detail](../annex/ai-usage-details.md#1-my-method-step-by-step)

I wrote a plan of steps, and asked AI to guide me through each one:

1. Extract the rules from the brief into `CLAUDE.md` (the rules the AI must always follow).
2. Write functional and non-functional requirements.
3. Find the gaps in the brief and decide each one, with a reason (10 decisions).
4. Design the architecture.
5. Design the UI and make mockups.
6. Set the roadmap and the tasks with **detailed specs**: 38 small tasks, each with what to build, which files, what it depends on, and a "Done when" test.
7. Write a test plan.
8. Let an overnight loop build the tasks. Review everything in the morning.

## 2. The overnight loop

📖 **Read more:** [Details: why, and how it never gets blocked](../annex/ai-usage-details.md#2-the-overnight-loop)

**Why:** when I am at the laptop, I only plan and research. I don't wait for code to run, I don't switch context, and I don't hit the AI usage limit in the middle of my thinking. The code is built at night or during rests, with credit I would not use anyway.

**How it never gets blocked:**
- Each task runs in a **new Claude Code process**, so the AI never gets lost in a long session. Its memory is only files (spec, tasks, progress).
- Tasks are **very detailed**, each with a "Done when" test.
- If a decision is missing, the AI **does not stop**. It picks the industry standard and writes it down with "REVIEW: Mehdi to approve". No hidden guesses.
- If the usage limit is reached, the script waits and retries. If a run breaks the code, it goes back to the last good commit.
- `test:ci` must stay green after every task.

**Result:** 38 tasks, 38 done, 0 blocked. The AI wrote 12 guesses; I approved 10 and changed 2.

## 3. Review at every step

📖 **Read more:** [this section in detail](../annex/ai-usage-details.md#3-review-at-every-step)

- I review each output myself, and I ask: **"what is the industry standard?"** (Stripe, Shopify).
- I ask AI to write critical review prompts, then run them in **other AIs** (ChatGPT, Gemini, fresh Claude sessions, sometimes Perplexity and Grok) with 5 roles (Fena reviewer, CTO, product manager, security, Open Banking). Different models catch different problems. Each prompt says "Be critical. Do not praise."
- I don't accept everything. Example: I rejected "a failed payment should not close the order" and kept one try per order plus **Try again**, because it keeps states and tests simple. [more details](../annex/ai-usage-details.md#example-1-requirements-review-and-feedback-i-rejected)
- A design review found a missing **Cancel order** button. [more details](../annex/ai-usage-details.md#example-2-design-review-found-a-missing-feature)
- A test review led to stronger tests, which found 3 real bugs. [more details](../annex/ai-usage-details.md#example-4-test-review-and-3-bugs-found)
- **Real prompts:** my two-timer idea, the overnight loop setup prompt, and a [ChatGPT review of Claude's work](https://chatgpt.com/share/6b196051-68c8-83ea-8c26-4e0f21e0259a). [more details](../annex/ai-usage-details.md#7-real-prompts-from-my-chats)

## 4. What went wrong, and how I caught it

↳ [Details: all problems](../annex/ai-usage-details.md#4-what-went-wrong-and-what-i-learned)

- **AI drifts from the brief.** It often adds things the brief did not ask for, or misses important points. Example: AI wrote my functional and non-functional requirements, and **security was missing**. I asked "what about security?" and it said "nice catch". Now the requirements have a security part (the server calculates all amounts, all input is validated, DB queries are safe from SQL injection).
- **What I do now.** I check every AI output against the brief myself. I ask "what is missing?" and "what is not in the brief?".
- **Other things I caught in review:** a time zone bug, an order that could stay "processing" forever, and a Docker crash I found by running the real app.

**My rules:** decisions written before code · small tasks with tests · never weaken a test · I run the real app myself · I can explain every module. [→](../annex/ai-usage-details.md#6-rules-i-used-to-stay-in-control)
