# Bookkeeping, languages, integrations and Shopify

Open **Settings → Open commerce** as the owner. Each business has separate credentials, subscriptions, policies and cases. Use a disposable environment with fictional data to test the features first.

## Currency and language

- New shared sales opportunities and standalone invoice projects can use GBP, EUR or USD. A currency is fixed for the life of that record. Existing records, catalogue quotes, linked GBP deals and booking deposits retain GBP. Never copy a price into another currency without agreeing the price with the customer.
- Choose the customer language when creating a project. Invoice dates, balance wording and overdue reminder drafts use English, French or Romanian. Show the draft to a person before sending it. The interface for staff remains in English.
- Customers can switch the client portal controls between the same three languages. Original messages, shared content and staff replies are preserved. Changing the language does not send a new request.
- Under **Jobs**, enable audio and choose automatic detection or a dictation language. Review the transcript before saving. Use **Keep edited notes only** to exclude new originals. The report holds up to 12 saved original transcripts, visible to staff with job access. Deleting a report clears them. Audio is sent to the configured provider when you stop recording. Obtain permission first.
- The payment rule under **Automation** can match a specific invoice currency. The browser shows separate sales, cash, payment and refund totals per currency. There is no exchange-rate conversion.
- The existing inclusive UK VAT options apply only to GBP lines. The ledger estimates included tax per line and leaves it blank when no line data is available. Check against the underlying invoice and your accountant’s settings before using those amounts.

## Close a period

1. Refresh invoices in the appropriate Stripe mode. In **Bookkeeping** choose Sandbox or Live records, set inclusive UK dates and select **Load period**.
2. Read the warnings. Check missing dates, partial payment history, disputes and pending refunds in Invoices. The ledger uses recorded finalisation dates where available and otherwise uses the Desk creation date. Void invoices contribute zero. Cash uses dated movements. Undated amounts are flagged for review.
3. Download the CSV. Customer and invoice IDs are stable Desk identifiers. The reference column identifies the invoice or financial movement. Invoice amounts and payments are positive, while fees and refunds are negative. Reconcile net receipts as payments less successful refunds and imported fees. Keep invoice totals separate from cash.
4. To reconcile a statement, paste up to 300 rows under **Match a statement and import fees**. Use the following six columns with no quotes, thousands separators or currency symbols. Replace the fictional IDs with the exported identifiers. Statement amounts use positive decimal values for all three types.

```csv
date,type,invoice_id,reference,currency,amount
2026-12-01,Payment,2d0ca761-f9b4-4946-8cdb-63275d75c137,ip_example,GBP,100.00
2026-12-02,Refund,2d0ca761-f9b4-4946-8cdb-63275d75c137,re_example,GBP,30.00
2026-12-02,Fee,2d0ca761-f9b4-4946-8cdb-63275d75c137,fee_example,GBP,2.50
```

5. Payment and refund rows must match existing amounts, dates, currencies and references. Imports add only fees. Review new fees before importing. Identical fee references are ignored on retry, and conflicting duplicates reject the whole batch. Reload the period and download the updated CSV. If the settlement currency differs, reconcile it separately.

This version uses CSV for bookkeeping software. Direct Xero or QuickBooks synchronisation remains a future choice.

## Event subscriptions

In **Integrations** select customers, tasks or both. Confirm what may leave Desk. Customer events include the contact ID, name and email. Task events include the ID, type, text, due date and completion state for stored Today tasks. Derived suggestions, invoices, payment data and other scopes are excluded. Events start at subscription creation. Each event reports a change, with the current record captured on first delivery. Retries reuse the same snapshot.

Choose **Signed pull API** for polling or a production HTTPS webhook hosted by Make or n8n Cloud. Redirects are refused. Save the masked token and signing key from the one-time display in a secret store. Select a field to copy it. Revoke and recreate a lost connection. Webhook delivery requires an active HTTPS installation. A receiver must be ready before subscribing.

### Poll and acknowledge

POST JSON to `/v1/events` at the installation origin with `Content-Type: application/json` and `Authorization: Bearer <token>`. No browser cookie is required. Never send credentials in URLs.

- Request `{"op":"next"}`. HTTP 204 means no pending event. HTTP 200 includes an event with `id`, `type`, `at`, `receipt` and `data`.
- Verify the signature before parsing. Use the exact signing key string as UTF-8 bytes. Calculate HMAC-SHA256 over the decimal `x-desk-time` header, one full stop and the original response body bytes. Compare the lowercase hex digest with `x-desk-signature` in constant time and reject timestamps outside a short tolerance such as five minutes.
- Deduplicate by event ID and save the result durably. Then post `{"op":"ack","id":"<event id>","receipt":"<current receipt>"}` using this same credential. A receipt expires after two minutes. Stale or repeated acknowledgements return HTTP 409. A retry has the same event ID and a new receipt. Acknowledge a duplicate without processing it again.
- For webhooks verify the same headers and request body, then return a 2xx response within five seconds after durable acceptance. Delivery is at least once within the retry window. The receiver is responsible for idempotency.
- Desk allows three delivery attempts and one owner-requested replay of a failed event. The history displays up to 150 entries and events expire after 30 days. Revocation disables future access and clears queued payloads. Previously delivered copies remain with the receiver.

## Shopify orders and returns

Use a separate test shop. Check `read_orders` and any required customer-data access. The standard order history window is 60 days. A failed lookup alone cannot establish that an order does not exist. Check the [Shopify order access requirements](https://shopify.dev/docs/api/admin-graphql/latest/objects/Order) before investigating older orders.

1. In **Shopify**, enter the prefix of the shop’s myshopify.com domain and a read-only Admin API token with order access. Use only the permissions needed. Desk checks the shop domain and rejects write scopes. This connector uses the [Shopify order query](https://shopify.dev/docs/api/admin-graphql/latest/queries/order) and [installation access scopes](https://shopify.dev/docs/api/admin-graphql/latest/objects/AppInstallation).
2. Select a Desk contact and paste the numeric order ID from the order URL. The customer-facing order number may differ. The order email must match one active contact. Check inaccessible orders, protected customer fields, duplicate buyers and orders with more than 100 lines manually. Verify identity separately before sharing details.
3. Open **Returns** and record the shop’s own review window, policy expiry date and suggested action. Review exceptions manually, including missing delivery evidence and multiple shipments. The suggestion reflects the policy at case creation.
4. Look up the order, check delivery and choose a line item. Record the request, reason and evidence or ticket reference. Desk rechecks the order and customer. The most recent lookup is valid for 15 minutes. A repeat request returns the existing case for that order line.
5. Record the owner’s decision and notes under **Returns**. Approval is internal. This connector has no refund, replacement or shop-write operation. Disconnecting removes the token and cached lookup. Existing cases remain available for follow-up.
