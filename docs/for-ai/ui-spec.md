# UI spec: make the web app match docs/for-ai/design (T39)

Written 7 Dec. One section per screen. Each section says: which design, which route and file, what must be on the screen, and how we check it.

## 0. Rules for all UI tasks

1. **What wins, in order:** (1) decisions in docs/for-ai/strategy (A01-A08, D-xx) and status-labels.md, (2) the PNG for layout, (3) the HTML mockup for exact sizes. The PNGs are older than some decisions (example: A08 Cancel while the bank is slow is not drawn). When they disagree, follow the higher one and write one line in progress.md.
2. **Texts.** Status words and customer messages come from packages/shared/src/labels.ts (= docs/for-ai/design/status-labels.md). The PNG wording is a draft. Example: PNG 08 says "You didn't start paying within 10 minutes…", labels.ts says "The 10 minutes to pay ran out. No money was taken." → use labels.ts. A new text (a title, a history line) is added to status-labels.md AND labels.ts first, with a unit test.
2b. **Sample data.** The PNGs use placeholder data (amira@example.com, "Oak side table", 6 products). The real seed has alice.gb@example.com, brian.ie@example.com and 9 products. Build from the real data; never hard-code a PNG name or amount.
2c. **Prices incl. VAT everywhere** (design v0.2). PNG 07 shows lines without VAT + "VAT £23.60" added on top: do NOT copy that. Show lines incl. VAT and "Includes VAT 20% (GB) £23.60" like 03 and 04.
3. **Width.** Desktop designs are drawn at **1280px** wide (PNG = 2560px at 2x). Mobile designs are **375px** wide.
4. **Only looks change.** No change to prices, statuses, timers or API rules. If a screen needs new data, the task says so and adds it to the API (read-only, with a test).
5. **Keep (not in design, asked for in T22):** the small line "Take-home demo for Fena by Mehdi · not an official Fena product" and the "Demo tools" link.
6. **Design notes are not UI.** The dashed "Design note · other states" box (01) and the right column of 05b ("After 2 minutes…", "Bank answered") show other states. Build those states. Do not build the note boxes.
7. **No disabled buttons.** Show a short text instead (CLAUDE.md rule 11). Touch targets at least 44px.
8. **Done check for every screen:** screenshot of the app next to the PNG at 1280px and at 375px, saved in docs/ui-check/<screen>-{desktop,mobile}.png, looked at by the human. Then `npm run test:local` is green.

## 1. Screen map

| # | Design (PNG + mockup) | Mobile | Route | Page file | Shown when |
|---|---|---|---|---|---|
| 01 | Desktop-01-Email | M1 | `/` | EmailPage.tsx | no session |
| 02 | Desktop-02-Products | M2 | `/shop` | ProductsPage.tsx | always |
| 03 | Desktop-03-Review | M3 | `/review` | ReviewPage.tsx | basket not empty |
| 04 | Desktop-04-Countdown | M4 | `/orders/:id` | OrderPayPage.tsx | status = Awaiting payment |
| 05 | Desktop-05-Bank (left half) | M5 | `/orders/:id/bank` | ChooseBankPage.tsx | after "Pay" |
| 05 | Desktop-05-Bank (right half) | M6 | fake-bank app | apps/fake-bank | bank page |
| 05b | Desktop-05b-Processing | M7 | `/orders/:id/return` | PaymentReturnPage.tsx | back from bank |
| 06 | Desktop-06-Orders | M8 | `/orders` | OrdersPage.tsx | always |
| 07 | Desktop-07-Detail | M9 | `/orders/:id` | OrderPayPage.tsx + RefundSection.tsx | status not Awaiting payment |
| 08 | Desktop-08-Messages | (none) | several | see section 08 | error, empty, loading, outcomes |
| Main | Main.png | - | all | components/* | design system |
| - | none | - | `/simulator` | SimulatorPage.tsx | Demo tools: keep as is, only use shared parts |

## 2. Shared parts (build first)

Design: Main.png + the header in every Desktop PNG + M1-M9.

| Part | Spec |
|---|---|
| **Header, desktop** | White bar, 1px line at the bottom. Left: logo (see DECISION 1) + "Orders demo". Right: links "Products", "My orders"; grey pill chip with a round navy avatar (initials, e.g. "AC") and "Alice · GB · GBP" (first name; the email shows on hover); navy round basket button with a mint count bubble (hidden when 0). On 01 (no session): logo only. On 05: logo + "Order K7Q2-9XFD · £402.36" on the right, no links. |
| **Header, mobile** | Back arrow (or logo on top pages) + page title + "My orders" icon button + basket button with count. |
| **Disclaimer + Demo tools** | Not in the design nav. Move both to a small footer: "Take-home demo for Fena by Mehdi · not an official Fena product · Demo tools". Header nav = "Products", "My orders" only (today it says "Shop"). |
| **Page frame** | Content max width 1280px, 48px side padding on desktop (mockup: header and main use `padding: 0 48px`), 16px on mobile. Content starts at the top (today Layout.tsx centres it vertically: that is the big empty space on 06). |
| **Eyebrow** | Mint dot + UPPERCASE text, 12/600, letter spacing +2px. Used for "SHOP", "ACCOUNT", "STEP 1 OF 3 · REVIEW". |
| **Page title** | Heading 40/700 navy. |
| **Card** | White, 1px Line border, radius 20, no shadow. |
| **Buttons** | Mint = main step (one per screen). Navy = strong second action. White + line = back/cancel. Red text on white = destructive. All pill shape, 48px high (44px small). Loading = spinner + text ("Checking…", "Creating your order…"). |
| **Status badge** | Pill with a coloured dot before the text, colours from tokens (amber, blue, green, red, grey). Update LabelBadge.tsx. |
| **Info box** | Soft coloured box, radius 12: red (error), blue (tip), amber (timer), grey (note), green (success). |
| **Money** | Tabular numbers. |

Task: **T39a**.

## 3. Screens

### 01 Email (Desktop-01-Email, M1)
- Centred white card: "Enter your email", grey sub text, label "Email address", input, full-width mint "Continue", small note "Demo app. Payments are simulated and no real money moves."
- States: unknown email = red box with the text from the design + blue "Demo tip" box with the two demo emails. Wrong format = red input border + red text under it. Loading = button shows spinner + "Checking…".
- Task: **T39b**.

### 02 Products (Desktop-02-Products, M2)
- Eyebrow "SHOP", title "Products", right side "All prices include 20% VAT (GB)" (rate and country from the customer).
- Grid of 3 columns (1 on mobile). Each card: coloured icon tile on the left (mint for furniture, blue for electronics, grey when sold out / not available), name, short description, price, then the action.
- Action: "Add" navy pill, or a − n + stepper when in the basket. Card in basket = mint 2px border.
- Line under: "In stock · 2 in your basket" (green), "Only 3 left · max 3 per order" (amber), "Ships later" amber badge + "Out of stock, you can still order", "Sold out" grey badge + "Can't be ordered right now", "Not available in your currency" + "Sold in EUR only".
- Sold out / not available cards: name and price greyed.
- Navy bottom bar: "4 items  £439.20  incl. VAT · add your coupon at review" + mint "Review order". On mobile the bar sticks to the bottom.
- Needs: an icon per product. Seed has 9 products in 3 groups (furniture, electronics, none). Pick the icon and tile colour by **category** (mint = furniture, blue = electronics, grey = other or not buyable), with a small inline SVG map by product name for nicer icons; unknown name → category icon. No new library.
- Task: **T39c**.

### 03 Review (Desktop-03-Review, M3)
- "← Back to products", eyebrow "STEP 1 OF 3 · REVIEW", title "Review your order", white "Edit basket" button.
- Left: card with one row per line: colour tile, name (+ "Ships later" badge), "2 × £106.80 · FURN10 −£21.36" (green) or "coupon is for furniture only", line total on the right.
- Left below: coupon card: input (mint border when applied, red when error), "Remove" button, green tick message or red error message.
- Right: "Order summary" card: Items (n), Discount (CODE) in green, line, "Total to pay" big, "Includes VAT 20% (GB)", delivery note, mint "Create order", grey box with clock "Then you have **10 minutes** to pay…" (minutes from config).
- Mobile: summary goes under the list, sticky bottom bar "Total £402.36" + "Create order".
- **Data gap (small):** pricing.ts already computes `discountMinor` per line (D-07); the quote response just does not send it. Add it to QuoteLine (+ int test). The text "coupon is for furniture only" comes from the coupon category, not hard-coded.
- Error "Something changed" (stock) and "Try again with changes" (price changed) texts: from status-labels.md "Other messages".
- Task: **T39d**.

### 04 Countdown (Desktop-04-Countdown, M4)
- Left card: eyebrow "STEP 2 OF 3 · PAY" + "Awaiting payment" badge, title "Your order is created", text with bold reference, amber timer box "09:42 left  Pay before 14:52", grey note "If time runs out…", full-width mint "Pay £402.36 with your bank" with bank icon, under it small text "You approve it in your bank…" + white "Cancel order".
- Right card: "Order summary" with lines (qty × name, badge, price), "FURN10 saved you £36.84" green, "Total", VAT line, grey box "Want to change something? Cancel this order…".
- Task: **T39e**.

### 05 Choose your bank (Desktop-05-Bank left, M5) and Demo Bank (right, M6)
- App side: special header (logo + order ref + amount). Eyebrow "STEP 3 OF 3 · APPROVE IN YOUR BANK", title "Choose your bank", text about the timer. Card "Demo Bank / Simulated bank for this demo" with mint border and chevron (the whole card is the link). Grey card "Other banks appear here in a real integration." Card with QR + "On a computer? Scan with your phone…" (desktop only; the QR is a picture, it does not need to work).
- Fake bank side (apps/fake-bank): yellow top strip "SIMULATED BANK · TEST ONLY · NO REAL MONEY", dark page, "Demo Bank" logo, "Payment request from Orders demo", box Amount / Reference / From account, buttons "Approve payment" (white), "Decline payment (fail)" (outline), "Leave pending (no answer yet)" (dashed), small note.
- **Question for the human:** is the fake bank page in scope? It is a separate app. Recommended: yes, it is the most visible part of the demo.
- **A21 (10 Dec, handoff 6b):** clicking Demo Bank opens the bank in a NEW tab (an empty tab opened during the click, then sent to the bank link, so browsers do not block it). This tab goes to 05b. If the tab is blocked, or the server refuses Pay, nothing changes from before: same-tab redirect, or the message on this page (the empty tab is closed).
- Task: **T39f**.

### 05b Back from the bank (Desktop-05b-Processing, M7)
- Centred card: spinner, "Payment processing" badge, title "Welcome back. Waiting for your bank", text with bold amount and reference, grey box "You can close this page…", white "View order".
- After 2 minutes: the text becomes "Your bank is taking longer than usual" + its text (minutes from config).
- **A08 (not in the PNG):** after BANK_SLOW_NOTICE_SECONDS also show white "Cancel order" + the note "If your bank takes the money after you cancel, we send it back automatically." The server already sends the `cancel` action; show it when it is there.
- "15 minutes" comes from config (bank deadline), not typed in.
- When the bank answers: green box "Paid. Thank you!…" or red box "Payment failed… Try again" (link).
- **A21 (not in the PNG):** when the bank opened in a new tab, the title is "Waiting for your bank" (no "Welcome back") and the grey box is replaced by the blue note "The bank page opened in a new tab. Approve or decline the payment there, then come back here. This page updates by itself." + white "Open the bank page again". The page checks the order every 2 s, so it changes by itself when the customer approves in the other tab. The bank tab itself also ends on this page (normal "Welcome back" version).
- Task: **T39g**.

### 06 My orders (Desktop-06-Orders, M8)
- Eyebrow "ACCOUNT", title "My orders", right side "Orders for Amira" (first name). Status and Action columns are centered on desktop. No big empty space above.
- Desktop (1024px and wider): one card with a table. Columns: ORDER (bold ref), CREATED ("Today, 14:42", "Yesterday", "2 Dec"), ITEMS ("Oak side table ×2, +2 more"), TOTAL (right-aligned), STATUS (badge; under it "09:42 left" amber when awaiting), ACTION (right-aligned).
- Actions per status: Awaiting = mint "Pay". Processing = grey text "Waiting for bank". Failed = navy "Try again". Expired / Cancelled = white "Start again". Others = white "View". The row ref also opens the order.
- Phone and tablet (below 1024px): one card per order: ref + total, "Today, 14:42 · 4 items", badge (+ timer), action button.
- Empty: "No orders yet" card (see 08).
- Button words: PNG 06 says "Start again", PNG 08 and status-labels.md say "Start a new order". Use "Start a new order" (labels win). It stays on one line: the table columns have fixed minimum widths (10 Dec, handoff 6b fix 1), so every row lines up at every width.
- Dates: "Today" / "Yesterday" are worked out from `serverNow`, not the browser clock (rule 4 spirit).
- **Data gap:** the orders list has no items. Add `lines` summary to GET /api/orders: `itemCount` and `itemsSummary` built by a pure function in packages/shared (first line "name ×qty", then ", +n more"), unit test + int test. One query for all orders (no query per order).
- Task: **T39h**.

### 07 Order detail (Desktop-07-Detail, M9)
- "← My orders", title "Order H4WE-6PJN", status badge on the right, sub line "Created 1 Dec, 10:12 · Delivery to GB".
- Left top (only when there is a refund): card "Refund of £141.60" + "Requested today, 09:30", 3-step bar Requested → Processing → Refunded with small texts, grey box "To **Current ····4821** (the account you paid from)" + "Usually within 2 working days".
- Left: lines card (qty × name, price), VAT line, "Total paid" big.
- Left: "Request refund" (red text button) when allowed, with the confirm card from 08.
- Right top: card "Original payment £141.60 paid 1 Dec, 10:14" and "Confirmation email Sent 1 Dec, 10:15" (green) or "Not sent" (grey).
- Right: "Order history" card: timeline, newest first, dot colour = blue (refund), mint (paid/email), grey (start). Texts from labels.ts.
- Data check (done 7 Dec): paid time = `paid` event, email time = `email_sent` / `email_failed` event: already in `events`. "Current ····4821" is a fixed demo text already in labels.ts: move it to one constant there, do not invent a payer table.
- **Real gaps:** (1) there is no "refund processing" event, so the history cannot show "Refund processing" → either add the event where the refund moves to processing (worker, same transaction) or leave that line out. (2) History line texts ("Order created", "Payment started", "Payment confirmed by bank", …) are new customer texts → add a map event type → text in labels.ts + status-labels.md first. Unknown event types are not shown.
- Refund confirm text: status-labels.md says "back to the account you paid from" (PNG says "Current ····4821"): use status-labels.md.
- Task: **T39i**.

### 08 Outcomes, errors, empty, loading (Desktop-08-Messages)
Not one page: each card is a state on another screen. Check each one:

Card titles ("Time to pay ran out", "Your bank didn't approve it", …) are NOT in status-labels.md. See DECISION 3.

| Card | Where it shows | Button |
|---|---|---|
| Expired "Time to pay ran out" | 07 | mint "Start a new order" |
| Payment failed "Your bank didn't approve it" | 07, 05b | mint "Try again" |
| Cancelled "Order cancelled" | 07 | mint "Start a new order" |
| Paid late "Your payment came too late" | 07 | white "Start a new order" |
| Refunded "Refund complete" | 07 | none |
| Refund failed "We couldn't send your refund" | 07 | none |
| Confirm "Request a full refund?" | 07 | red "Yes, refund" + white "Keep order" |
| Coupon messages | 03 | none (red text under input) |
| Error "Something changed" | 03 (on create) | navy "Review again" |
| Empty "No orders yet" | 06 | mint "Browse products" |
| Loading | 03, 04, 06, 07 | spinner button + grey skeleton lines |
| Email not sent "Paid, but no email" | 07 | none |
| Pay clicked again while processing | 04 | blue box, no button |

Task: **T39j** (build these inside the screen tasks; T39j is the final check of all 13).

## 4. Tests and checks
- E2E: if a text or role changes, update the selector, never the expected behaviour (CLAUDE.md rule 10). Do in the same task as the screen.
- Screenshots: add a Playwright script `e2e/ui-check.spec.ts`, run by its own command `npm run ui:check` (NOT in test:ci or test:full: it checks nothing, it only takes pictures). It opens each screen at 1280 and 375 and saves to `test-results/ui-check/` (git-ignored, so no big pictures in git). It makes the orders it needs (one per status) through the API and the Demo tools endpoints, like the other E2E tests do; it does not change seed/.
- Before each screen task, run the existing E2E for that screen once and note the selectors that use changed words (today: 136 getByText/getByRole). Change "Shop" → "Products" etc. in the same commit.

## 5. Decisions (approved by the human, 7 Dec: all four recommendations)
1. **Logo.** docs/for-ai/design/README says "use logo.svg (Fena wordmark) in your own app header", and Layout.tsx does that. The PNGs show a plain navy square with a mint dot. Recommended: the plain mark from the PNG, so the app does not look like an official Fena product.
2. **Fake bank page (05 right, M6).** Separate app (apps/fake-bank). Recommended: in scope, it is seen in every demo.
3. **Outcome titles (08).** Add short titles ("Time to pay ran out", …) to status-labels.md + labels.ts, or show only badge + message. Recommended: add them; they make 07 much clearer. You approve the words.
4. **Refund processing in history (07).** Add a new event, or leave the line out. Recommended: leave it out (no business code change); the 3-step refund bar already shows "Processing".

## 6. Task order
T39a shared parts → T39k screenshot script → screens in flow order (T39b 01, T39c 02, T39d 03, T39e 04, T39f 05, T39g 05b, T39h 06, T39i 07) → T39j final check of the 08 states. One commit per task. Screens with a data gap (03, 06, 07) do the server part first, with its test, then the page.
- Accessibility: buttons have names, the timer uses role="timer" and announces once a minute (Main.png note), colour is never the only signal (badge has text).

## 7. Decisions taken during the build (7 Dec, to discuss)
Mehdi asked to take the best option and note it. Each one is in context.md "Assumptions (open)" with REVIEW.

| ID | Task | Decision in one line |
|---|---|---|
| A13 | T39b | Demo tip shows only after an unknown email (as in PNG 01); no card around the form on mobile. |
| A14 | T39c | Product helper texts stay in ProductsPage (not status words); "Sold in X only" = the other currency; icons by product id; "+" becomes "Max N" at the limit. |
| A15 | T39d/e | Discount shown incl. VAT so Items - Discount = Total on screen; new display-only fields in quote and order detail; E-05 checks the shown discount. |
| A16 | T39f | Fake bank buttons use the design words; "Current ····4821" is one constant; on mobile the page h1 is for screen readers only. |
| A17 | T39g | "15 minutes" stays as typed in status-labels.md; after the bank answers, the status word is the heading. |
| A18 | T39h | My orders row actions (Pay, Waiting for bank, Try again, Start a new order, View); dates from serverNow in London time; empty state from 08. |
| A19 | T39i | New words for history lines and outcome titles (labels.ts + status-labels.md); refund confirm says "Yes, refund" / "Keep order"; history newest first. |

Known small gaps (left on purpose): mobile header says "Your order" where M4/M7/M9 show the order ref; no grey skeleton lines while loading (spinner + text instead); the Demo tools link in the footer is under the sticky bar on the mobile Products page (it is reachable on every other page).
