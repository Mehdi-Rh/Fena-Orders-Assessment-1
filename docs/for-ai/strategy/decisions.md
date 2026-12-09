# Assumptions and decisions (in progress)

## D-01 Payment timers (LOCKED 5 Dec)
- Timer 1, payment window: starts at order creation, 10 min (brief). If no payment started, payment status -> expired.
- Clicking Pay cancels Timer 1 and starts Timer 2 (bank answer window, e.g. 15 min).
- Bank answers success -> paid. Bank answers failed -> order closed as failed (see D-02).
- Timer 2 runs out -> ask the bank for the status once (reconciliation, simulated locally). Success -> paid. Otherwise -> expired.
- Money arrives after expiry -> automatic refund. Customer always sees a clear message.
- Clicking Pay again while pending shows the payment in progress (no second payment).
- Assumption documented: "10 minutes is the time to start payment; once the bank is processing we wait for its answer."
- Every state change locks the order row.

## D-02 One payment attempt per order (LOCKED 5 Dec)
- A failed payment closes the order (payment failed); stock and coupon are released.
- "Try again" button creates a new order with the same items and coupon in one click; customer is told clearly if stock or price changed.
- Why: simpler states/timers/tests, no retry-abuse loop, clean audit history (one order = one story). Brief only asks to simulate success and failure.
- Rejected reviewer feedback (CTO/PM): "a failed attempt should not fail the order". Their reason: conversion, transient OB failures, stock may be lost between orders. Accepted trade-off; can be enhanced later (retries on same order with an attempt limit) if data shows the need.

## D-03 Stock (LOCKED 5 Dec)
- Decrease inStock at order creation, in one atomic DB step that only succeeds if inStock >= quantity (no overselling the last item).
- Put stock back when the order expires or payment fails. NOT on refund (money back is not a product return).
- allowSellingWhenOutOfStock = true: stock may go below 0 (= items owed, backorder); customer sees "Ships later".
- Standard: same as Shopify "continue selling when out of stock" and WooCommerce backorders (negative inventory).

## D-04 Coupons (LOCKED 5 Dec)
- Only the owner (coupon in the customer's discountCoupons) can use it; not expired.
- Single use: consumed when payment succeeds.
- Held by the order at creation; a 2nd order gets "coupon already used in another order".
- Freed when the order expires or payment fails.
- Category coupon discounts only items of that category; no category = all items.
- Clear rejection reasons: unknown, expired, in use, no matching items.
- Standard: Magento counts at order placement and restores on cancel (same as ours); Shopify counts at payment (less safe).

## D-05 Refunds (LOCKED 5 Dec)
- Only paid orders; full paid amount only, never more.
- One refund per order, enforced by a DB unique rule (server-side). Button disabled after click for UX only ("never trust the client": tabs, network retries, direct API calls, multiple servers).
- Refund is a separate outgoing payment with its own status: requested -> processing -> refunded | failed. Original payment stays "paid".
- Processed by a background worker via the fake bank; auto-retry (e.g. 3 times, growing pause); then failed + "our team will contact you" (prod: alert support).
- Same flow is used for automatic refunds of late payments (D-01).
- After refund: stock unchanged (D-03), coupon stays used.

## D-06 Bank notifications (LOCKED 5 Dec)
- Each notification has a unique event ID; processed IDs are saved; repeats are ignored and answered "OK".
- Statuses only move forward (state table); a late "pending" after "completed" is ignored.
- Check authenticity (shared secret), order, and amount; wrong amount -> not paid, flagged.
- Saving the event ID and changing the status happen in one DB transaction.
- Standard: Stripe webhook guidance (dedupe by event ID, don't rely on order of events).

## D-07 Fast decisions (LOCKED 5 Dec)
1 Email first, then products/prices in the customer's currency. 2 Unknown email: "We couldn't find a customer with this email" (leak documented; prod needs login). 3 Per line: price x qty - discount + VAT; total = sum of lines (UK: VAT on discounted price). 4 Round half-up per line to minor unit. 5 GB+EUR allowed: currency from orderCurrency, VAT from deliveryCountry. 6 No price in currency: "Not available in your currency", cannot add. 7 Orders immutable. 8 Several open orders allowed. 9 Quantity 1-99. 10 Timer 2 = 15 min. 11 Email: 5 retries with backoff, then failed + visible. 12 Counters: completed +1 on paid; abandoned +1 on expired/failed; refund changes nothing. 13 Order list = orders of entered email; unguessable IDs. 14 VAT rates in config.

## D-08 Architecture (LOCKED 5 Dec)
- Modular monolith: one codebase, two programs (API, worker). Stateless API behind a load balancer.
- PostgreSQL = source of truth AND queue (outbox table, workers use FOR UPDATE SKIP LOCKED). Later: SQS/RabbitMQ.
- Jobs (added 7 Dec, A20): at-least-once processing + idempotent handlers. A job still "running" after JOB_LOCK_TIMEOUT_SECONDS (5 min) belonged to a worker that stopped, so another worker takes it again; that stopped try counts as a failed try. Handlers must be safe to run twice: email skips an email already sent; refund resends the same refundId (the bank's idempotency key). Tests I-28, I-34, I-37, I-38, I-39.
- Expiry: worker sweeps every 30 s (Timer 1 and Timer 2). Survives restarts.
- Fake bank service sends signed webhooks; Mailpit simulates email (viewable inbox).
- Local: docker compose (web, api, worker, postgres, fake-bank, mailpit).

## D-09 Cancel order (LOCKED 5 Dec)
- Customer can cancel an order only while it is "Awaiting payment" (Timer 1 running, no payment started).
- Cancel = order status "cancelled", stock and coupon released at once (same release code as expiry). No money involved.
- Not allowed once Pay was clicked (payment processing) or after paid (then use Refund).
- **Exception, changed 6 Dec (A08):** once the bank has been silent longer than BANK_SLOW_NOTICE_SECONDS (2 min) since Pay, the customer MAY cancel a processing order (state table: processing -> cancelled). The "taking longer" box shows "Cancel order" + "If your bank takes the money after you cancel, we send it back automatically." If the bank later says completed, the late-payment refund (D-01) sends the money back. Why: if the bank never answers, the order would stay "processing" forever and hold stock; the customer decides, and money is never kept for a cancelled order. Tests I-21, E-23.
- Counters: abandoned +1 (same as expired/failed).
- Why: orders are immutable (D-07 #7), and an open order holds the coupon (D-04). Without Cancel, a customer who wants to change something is blocked for 10 minutes ("coupon already used in another open order"). Found by the external design review.
- Standard: Shopify and Amazon let customers cancel unpaid / not yet processed orders.

## D-10 Design decisions v0.2 (LOCKED 5 Dec, after external design review 6/10)
Each item: decision, then why.
1. Prices shown incl. VAT everywhere (cards, basket, review); review shows "Includes VAT 20% (GB) £x". Why: UK shoppers expect VAT-inclusive prices; "excl. VAT" then +20% at review felt like a hidden cost. Backend still stores and calculates ex-VAT in minor units (D-07 #3, #4); this is display only.
2. Stock labels: "Ships later" = stock 0 but allowSellingWhenOutOfStock (can order); "Sold out" = can't order; "Only N left" when stock is low, quantity capped at stock. Why: "Out of stock" had two meanings. Matches D-03.
3. One reference format everywhere: K7Q2-9XFD (no #), in app, bank page and email. Why: two formats looked like two different payments; trust.
4. "Choose your bank" step before the fake bank (Demo Bank + "other banks in a real integration"), QR code option on desktop. Why: real Open Banking flows start with bank choice and often use a phone QR; Fena reviewers know this flow.
5. "Back from the bank" screen with "Payment processing", and after 2 minutes a "bank is taking longer than usual" text (we check with the bank after 15 min, D-01 Timer 2). Why: switching between apps is where customers get lost; waiting needs a clear next step.
6. Refund screens show the target account (····4821) and timing text "usually within 2 working days"; refund failed text "our support team will email you within 1 working day". Why: refunds need a when and a where to be trusted. Both are display texts only (assumption, no real SLA in this demo); Mehdi approved.
7. Removed: marketing hero on email screen, countdown ring (plain "09:42 left, pay before 14:52"), category filters, disabled buttons (replaced by short text). Why: visual design is "not a priority" in the brief; less to build, clearer.
8. "No login, anyone with an order link can open it" removed from the UI; documented in README known limitations (N13). Why: it is a note for reviewers, not for customers.
9. Added states: loading (buttons lock, one click = one order), empty My orders, error "stock changed at create", email not sent. Why: brief asks for clear errors (N23); reviewers check states.
10. Mobile: same flow on 9 screens, header with My orders + basket, orders as cards, 44px+ touch targets, 14px+ text. Why: brief asks for a consistent experience on all screen sizes (N22).
11. Design system page is internal (for building and the AI loop), not part of the submission. Fena logo not used on the hosted design canvas.
