# Context (shared memory between runs)

Entry format (one line each):
A01 | made in T0X | gap (what was unclear) | standard found (e.g. Stripe, Shopify, usual practice) | choice | why | tasks it may affect | REVIEW: Mehdi to approve or change

Every run reads these entries before coding and follows the open ones.

## Assumptions (open)

A01 | made in T02 | spec says products have `id` but not its type; brief seed format not yet seen | usual practice: stable string SKU/handle ids (Stripe/Shopify use opaque strings) | products.id and order_lines.product_id are `text`, customers/coupons/orders ids are uuid | seed JSON ids can be copied as-is; T03 may change the column type in a new migration if the brief's ids are numbers | T03, T07, T09 | REVIEW: Mehdi to approve or change

## Assumptions (checked)
