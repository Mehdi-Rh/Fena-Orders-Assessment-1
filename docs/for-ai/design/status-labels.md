# Customer-friendly status labels (v0.2, after review)
Prices shown incl. VAT. One reference format everywhere: K7Q2-9XFD (no #).

One label per order, built from order + payment attempt + refund status. Internal names stay in API/logs (F21).
Colour rule: amber = waiting on customer, blue = waiting on bank/us, green = done, red = failed, grey = closed, nothing taken.

| Internal state | Label | Colour | Message | Actions |
|---|---|---|---|---|
| payment pending, Timer 1 running | Awaiting payment | amber | 09:42 left. Pay before 14:52 to keep your items and coupon. | Pay with bank, Cancel order |
| attempt initiated, Timer 2 | Payment processing | blue | We are waiting for your bank. This can take a few minutes. You can close this page. | none (Pay again shows "already in progress"); after the "Bank slow" time: Cancel order (A08) |
| payment completed | Paid | green | Thank you! Your payment is confirmed. A confirmation email is on its way. | Request refund |
| order cancelled (by customer) | Cancelled | grey | No money was taken. Your items and coupon are free to use again. | Start a new order |
| payment failed | Payment failed | red | Your bank did not approve the payment. No money was taken. Your items are released. | Try again |
| payment expired | Expired | grey | The 10 minutes to pay ran out. No money was taken. | Start a new order |
| expired + late completed, auto refund | Paid late, refunding | blue | Your payment arrived after the order expired. We are sending the money back automatically. | Start a new order |
| cancelled while bank slow + late completed, auto refund (A08) | Paid late, refunding | blue | Your payment arrived after you cancelled the order. We are sending the money back automatically. | Start a new order |
| failed + late completed (e.g. bank call timed out), auto refund | Paid late, refunding | blue | Your payment arrived after we marked it as failed. We are sending the money back automatically. | Start a new order |
| refund requested | Refund requested | blue | We have your refund request for £X. It goes to Current ····4821. | none |
| refund processing | Refund being processed | blue | Your refund is on its way. Usually within 2 working days. | none |
| refund refunded | Refunded | green | £X was sent back to your bank account. | none |
| refund failed (after retries) | Refund failed | red | We could not send your refund. Your money is safe. Our support team will email you within 1 working day. | none |
| email failed (after retries) | Email not sent (small note) | grey | Your order is paid. We could not send the confirmation email; your order details are here. | none |

## Other messages
- Unknown email: "We couldn't find a customer with this email. Check the spelling, or use the email from your account."
- Coupon: unknown "We don't recognise this coupon code." · expired "This coupon has expired." · in use "This coupon is already used in another open order." · no match "This coupon doesn't apply to any item in your basket." · success "FURN10 applied: 10% off furniture items."
- Product: "Not available in your currency" · "Ships later" (backorder) · "Sold out" (cannot order) · "Only 3 left".
- Pay clicked while processing: "Your payment is already in progress. Please wait for your bank; don't pay twice."
- Try again with changes: "The Linen armchair is now £359.00 (was £349.00). Please check the new total before you pay."
- Refund confirm: "We will send £X back to the account you paid from. You can only refund an order once."
- Coupon held by another order: "This coupon is already used in another open order. Cancel that order to use it here."
- Bank slow (after 2 min): "Your bank is taking longer than usual. You don't need to do anything. If your bank has not answered within 15 minutes, we ask it for the result and update your order. You will never be charged twice." With it: button "Cancel order" and the note "If your bank takes the money after you cancel, we send it back automatically." (A08)
- Bank in a new tab (A21): title "Waiting for your bank", blue note "The bank page opened in a new tab. Approve or decline the payment there, then come back here. This page updates by itself." and a white button "Open the bank page again". If the browser blocks the new tab, the bank opens in the same tab as before and this text is not shown.
- Create failed (stock changed): "Sorry, only 2 Wireless speakers are left. We updated your basket. Please check the new total."

## Outcome titles (decision 3, T39i; shown above the message on the order page)
- Expired: "Time to pay ran out" · Payment failed: "Your bank didn't approve it" · Cancelled: "Order cancelled" · Paid late, refunding: "Your payment came too late" · Refunded: "Refund complete" · Refund failed: "We couldn't send your refund" · Email not sent: "Paid, but no email" · Create failed (Review page): "Something changed", button "Review again".

## Order history lines (T39i, newest first; other event types are not shown)
- created "Order created" · payment_started "Payment started" · paid "Payment confirmed by bank" · paid_late "Payment arrived after the order closed" · failed "Payment failed" · cancelled "Order cancelled" · expired "Time to pay ran out" · email_sent "Confirmation email sent" · email_failed "Confirmation email not sent" · refund_requested "Refund requested" · refunded "Refunded" · refund_failed "Refund failed".

