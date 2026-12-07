# Fena Orders module: requirements v3 (5 Dec 2026, after 5 reviews + Fena reviewer round 2)
M = Must, S = Should, C = Could. (R) = gap answer, to review in "Assumptions and decisions".
Reviews merged: Fena reviewer + Fintech CTO, Senior PM, Security & compliance, Open Banking expert.

## Functional
### Catalogue and order creation
F1 M Browse products; prices shown in the customer's currency once the customer is identified by email (R: browse before email = show both currencies?). A product with no price in that currency is shown as "not available in your currency" and cannot be ordered. Prices are displayed incl. VAT; stock labels "Ships later" / "Sold out" / "Only N left". (D-10)
F2 M Create an order: email + 1 or more products + quantities. Unknown email = refused (R: wording that does not leak whether an email exists vs brief rule).
F3 M Apply one eligible coupon that belongs to this customer (in their discountCoupons). Clear reason when rejected: invalid, expired, not for these products, already in use. (R: per-customer or per-order use, category scope)
F4 M Add VAT from delivery country (GB 20%, IE 23%). Currency comes from orderCurrency, VAT from deliveryCountry; mixes like GB + EUR are allowed. (R: calculation order discount/VAT, rounding per line or total; mixed case)
F5 M Review order: products, quantities, discount, VAT, total.
F6 M Order keeps its own copy of prices, VAT rate and discount; later catalogue changes never change it. (R)
F7 M Orders cannot be edited after creation; to change, cancel it (while awaiting payment) and create a new order. (D-07, D-09)
F8 M Stock rules: reserve on creation; refuse if short unless allowSellingWhenOutOfStock; release on expiry; a refund does NOT restore stock (money back is not a product return). (see decisions D-03)
F9 M Coupon lifecycle: held while order is pending, consumed on payment, freed on expiry, failure or cancel. (D-04, D-09)
F9b M Cancel order: customer can cancel an order that is awaiting payment; stock and coupon are released at once. (D-09)

### Payments (Open Banking style, simulated)
F10 M Payment initiation and payment completion are separate events. A payment attempt has its own status, separate from the order status.
F11 M A payment attempt can stay pending until its outcome is confirmed. Unknown outcome is not the same as failed. (R)
F12 M Simulate outcomes: completed, failed (with reason), and pending. One payment attempt per order: a failed attempt closes the order; a one-click "Try again" creates a new order (see decisions D-02).
F13 M Unpaid orders expire 10 minutes after creation; the PAYMENT status shows "expired" as the brief says (R: exact status model in the state table), by a background job, independent of the browser. The customer sees it is expired and how to start a new order.
F14 M Duplicate, delayed and out-of-order payment notifications never create a wrong state; an older status never overwrites a newer one. Proven by tests, no delay simulator.
F15 M Payment confirmed after expiry (or expiry racing payment): never a contradictory state; late money is returned by a refund. (R: exact rule)

### Confirmation email
F16 M After successful payment, a confirmation email with order details is sent in the background and never blocks payment. Temporary failures are retried; after N failed tries the email is marked failed and is visible (not silently lost).

### Refunds
F17 M Full refund of a paid order only.
F18 M A refund is a separate outgoing payment, not a reversal: it references the original payment, never exceeds the paid amount, happens once, and has its own status (requested, processing, refunded, failed). The original payment record stays unchanged.
F19 M A failed refund never shows as refunded. (R: can it be retried)

### Order management
F20 M List orders, view one order, see order, payment and refund statuses, and the actions allowed now.
F21 M Customer-friendly status labels (e.g. "Awaiting payment", "Refund being processed"), separate from internal statuses.
F22 S Order event history (created, payment attempts, paid, expired, refund steps).
F23 C Countdown of time left to pay.
F24 S Update customer counters (given data = business rules) (completed +1, abandoned +1). Eventual consistency is fine; never used for money decisions. (R)

F25 M A written state table: order, payment attempt and refund states, allowed moves, and who triggers each move. F10-F20 are tested against it.

Out of scope: login/sign-up/roles, customer and product management, partial refunds, order editing, real payments/banks/redirects/SCA, real refund payments, chargebacks/voids, real emails, reconciliation with banks, fraud detection.

## Non-functional
### Scale and reliability
N1 M Correct on several servers at once: two workers never expire, pay, refund or email the same order twice.
N2 M Background work (expiry, emails, refunds) runs without requests; API and workers scale separately.
N3 M Concurrent customers never break stock, coupons or totals (e.g. last item, same coupon twice).
N4 M Survives restarts/crashes: after a restart, every pending order, email and refund continues and reaches a final state.
N5 M Email problems never delay or break payment.
N6 M (docs) Architecture doc shows how to grow with more traffic.
N7 M Money and stock: refuse rather than guess (consistency first). Emails, history, lists, counters may be eventually consistent.

### Money
N8 M Exact totals in minor units; calculation order and rounding rules written down. (R)
N9 M Idempotent: Pay, Refund, and notifications use at-least-once processing + idempotent handlers: doing the same thing twice has the same result as doing it once. A worker can send an email and crash before marking it done, so handlers must be safe to run twice.

### Security and privacy
N10 M Server calculates all amounts; never trust client prices or statuses.
N11 M Validate all input.
N12 M Safe DB queries (no SQL injection).
N13 M Order IDs are unguessable but are NOT authentication; this limit is documented.
N14 M Trusted payment boundary: only the simulated provider can confirm payment; notification is checked for authenticity, correct order, correct amount, and cannot be replayed (one simple check, not a full signing system).
N15 M Logs and error responses never show secrets, credentials or unnecessary personal data.
N16 M Collect and show only the personal data the order needs (data minimisation).
N17 M Secrets in config, not code.
N18 C Rate limiting: one simple limit on Pay; the rest in docs.
N19 (docs) Encryption: HTTPS and encryption at rest in production (documented; plain HTTP locally).
N20 (docs) Production: retention/deletion policy, backups, key management, international data transfer rules.

### Usability and operations
N21 M Runs locally, easy setup.
N22 M Works on phone, tablet, desktop with a consistent experience.
N23 M Clear errors with next step, without leaking internals.
N24 S Traceable: logs + order history.
N25 S Maintainable: clear modules, typed code.

Out of scope: penetration tests, PCI DSS (no cards), full GDPR workflows, real hosting, real load tests, production key management, multi-region.

## Deliverables (brief section 8, and 4/5)
D1 M Seed: the provided customers and products load as initial data with one command.
D2 M README: setup and run instructions, dependencies, seed.
D3 M Architecture diagram + list of components with their responsibilities; marked implemented / simulated / needed for production.
D4 M Simulated parts (queue, scheduler, email, payment provider) are visible and demoable (e.g. outbox table and email log viewable, fake bank page).
D5 M Technical decisions, business assumptions, and known limitations (e.g. no login, order ID is not auth).
D6 M Automated tests for named hard scenarios, each linked to a requirement ID: expiry racing payment, double Pay, duplicate notification, last item bought by two customers, same coupon used twice, email failing after payment, refund once only, totals/VAT/rounding.
D7 M Production readiness: what to add to go live now, and options for later (high traffic, high concurrency).
D8 M AI usage write-up with real examples, including these review rounds and the feedback that was rejected and why.
