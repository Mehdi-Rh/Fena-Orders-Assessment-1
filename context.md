# Context (shared memory between runs)

Entry format (one line each):
A01 | made in T0X | gap (what was unclear) | standard found (e.g. Stripe, Shopify, usual practice) | choice | why | tasks it may affect | REVIEW: Mehdi to approve or change

Every run reads these entries before coding and follows the open ones.

## Assumptions (open)

A01 | made in T02 | spec says products have `id` but not its type; brief seed format not yet seen | usual practice: stable string SKU/handle ids (Stripe/Shopify use opaque strings) | products.id and order_lines.product_id are `text`, customers/coupons/orders ids are uuid | seed JSON ids can be copied as-is; T03 may change the column type in a new migration if the brief's ids are numbers | T03, T07, T09 | REVIEW: Mehdi to approve or change

A02 | made in T03 | brief's exact seed JSON structure not available (spec 13) | usual practice: camelCase JSON mirroring the API model; seeds must not wipe live data | customers.json: {id (uuid), name, email, deliveryCountry, orderCurrency, completedOrdersCount, abandonedOrdersCount, coupons:[{code, expired, discountPercentage, category}]}; products.json: {id (string), name, shortDescription, inStock, allowSellingWhenOutOfStock, category, gbpMinor, eurMinor}. Re-seed updates static fields only; stock, counters and coupon held/used are kept | re-running db:seed in dev must not reset stock or open orders; db:reset gives a clean state | T07, T09 | REVIEW: Mehdi to approve or change
A03 | made in T07 | spec gives maxQuantity only for low stock | usual practice: cap by available stock | maxQuantity = min(in_stock, 99) for normal stock; 99 when backorder allowed; 0 when it cannot be added | keeps the quantity limit rule (1..99) and stock rule in one number for the web | T09, T23 | REVIEW: Mehdi to approve or change

A04 | made in T08 | spec does not say if coupon codes are case-sensitive | usual practice (Shopify, Stripe promo codes): case-insensitive | code is trimmed and matched with upper() on both sides | friendlier for typing | T09, T24 | REVIEW: Mehdi to approve or change

A05 | made in T09 | spec does not say what create order does when the typed coupon cannot be used | usual practice (Shopify checkout): invalid discount code is shown as an error, order is not placed silently at full price | create returns 409 `coupon_not_usable` with the coupon message; no order is made | customer never pays a price they did not see in the quote | T24 | REVIEW: Mehdi to approve or change

A06 | made in T10 | spec does not say which time zone "pay before HH:MM" uses; GET /api/orders/:id takes no email | usual practice: show times in the customer's zone, but customers have no zone field; order ids are unguessable uuids | label text uses UTC HH:MM (the web may show its own local time from paymentDeadlineAt); detail is by id only, malformed id = 404 | simplest, no zone data exists | T22, T25, T27 | REVIEW: Mehdi to approve or change

A07 | made in T15 | spec does not say what Pay does when the bank call fails, nor where authoriseUrl comes from on a repeated click | usual practice (Stripe): create the payment object first, and a failed create leaves nothing payable; keep URLs derivable | bank is called after the attempt transaction commits (rule 3). If the bank call errors: attempt failed, order closed as `failed` (stock + coupon released), 502 `bank_unavailable`; customer can Try again. Repeated Pay returns authoriseUrl rebuilt as BANK_URL/authorise/<bankPaymentId> (null if the bank call is still in flight). returnUrl = WEB_URL/orders/<id>/return, callbackUrl = API_URL/webhooks/bank | no extra column needed; no order stuck in processing without a bank payment | T16, T26 | REVIEW: Mehdi to approve or change

A08 | made in T17 | spec does not say what the Timer 2 sweep does when the bank status check itself fails | usual practice: do not guess a payment outcome, retry later | order stays `processing` and is checked again on the next sweep; only an answered non-completed status (or no bank payment id) expires it | avoids expiring an order the customer may have paid | T29 | REVIEW: Mehdi to approve or change

A09 | made in T20 | spec does not say what Try again does when the old coupon or stock can no longer be used, or if it may be repeated | usual practice (Shopify reorder): the new order follows the normal checkout rules and the customer is told what changed | Try again calls the normal create (so an unusable coupon = 409 `coupon_not_usable`, too little stock = 409 `not_enough_stock`, no order made). Only price changes are listed in `changes` (message from status-labels.md). Allowed only from failed/expired/cancelled (else 409 `cannot_try_again`); may be repeated, each new order points to the old one via retry_of_order_id | keeps one set of create rules; no hidden coupon drop | T24, T29 | REVIEW: Mehdi to approve or change

A10 | made in T22 | design mockup shows demo emails amira/sean, but the seed has alice.gb@, brian.ie@ | seed is the source of truth | Email screen tip names the seeded emails (alice.gb@example.com GB/GBP, brian.ie@example.com IE/EUR). Playwright uses `channel: "chromium"` (full Chromium, new headless) because the headless-shell download did not finish in the loop container; web calls /api through the Vite proxy (no CORS) | keeps the tip truthful; E2E works with the one browser installed | T23-T31 | REVIEW: Mehdi to approve or change

A11 | made in T26 | spec says the "taking longer" text shows after BANK_SLOW_NOTICE_SECONDS but gives no start point, and the web cannot read server config | usual practice: show a notice after a wait measured on the page | the web counts seconds since the return page opened, using `VITE_BANK_SLOW_NOTICE_SECONDS` (default 120; E2E sets 3). Price changes after Try again are passed to the order page by router state and shown there | simplest, no new API field | T29 | REVIEW: Mehdi to approve or change

A12 | made in T33 | one BANK_URL is used both by the api to call the bank and as the link the browser opens; in docker compose these differ (fake-bank:4000 vs localhost:4000) | usual practice: separate internal and public base URLs | optional BANK_PUBLIC_URL for the authorise link, falls back to BANK_URL; compose sets API_URL=http://api:3000 so the bank can reach the webhook | keeps local dev with zero extra config | T38 | REVIEW: Mehdi to approve or change

## Assumptions (checked)
