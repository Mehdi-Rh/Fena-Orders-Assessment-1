# Design (draft v0.1, 5 Dec)
- Canvas (all screens): https://claude.ai/artifact/SSzPkBLaruVNYfMKxwbJZx
- tokens.css: CSS variables. tailwind.tokens.js: same tokens for Tailwind.
- status-labels.md: labels + messages per state.
- mockups/: source of each screen (HTML).
Style inspired by fena.co (navy #13273F, mint #2CD19E, Montserrat, pill buttons, 20px cards). Not the Fena logo, not an official Fena product.
Sample products/prices are placeholders until the seed data is loaded.

## Logo (added 5 Dec)
- logo.svg = Fena wordmark (navy). Kept OFF the shared canvas on purpose (the canvas is a hosted page; a real company's logo there can look official).
- Use it in your own app header: logo + "Orders demo" + small line "Take-home demo for Fena by Mehdi · not an official Fena product".
- On dark backgrounds, change fill rgb(19,39,63) to #FFFFFF.

## v0.2 (5 Dec evening, after external review 6/10)
- Fixed: prices incl. VAT, one reference format (K7Q2-9XFD), consistent amounts, basket state on product cards, "Ships later" vs "Sold out" rule, mobile coupon bug.
- Added: Cancel order (frees coupon + stock), Choose your bank + QR, back-from-bank screen with "bank is slow" text, refund account + timeline, loading/empty/error states, mobile nav, mobile orders as cards (9 phone screens).
- Removed: marketing hero, countdown ring, category filters, disabled buttons.
- Moved to README "Known limitations" of the app: "Anyone with an order link can open it; no login in this demo."
- NEW BACKEND NEED: Cancel order = new state "cancelled" (customer action, only while awaiting payment). Needs decision D-09 in strategy/decisions.md.
- Assumptions to confirm: refund "usually within 2 working days", support reply "within 1 working day", max quantity = stock when stock is low.
- Design system page = internal only (for building / AI loop), not for the submission.
