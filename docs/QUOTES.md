# Quotes, approvals and performance

Terra Desk v0.6.0 development guide · Milestone 5

## Prepare a quote

1. Sign in as the owner and choose the business. Check the business name and the public contact card in Guided setup. The customer will see this branding.
2. Enable pricing in Sales preferences. Set fixed GBP prices for enabled services in Skills. **Fixed catalogue prices only** allows one of each service. Choose **Owner confirms price** if you need multiple units. Services with variable prices need a fixed rate before you can include them.
3. Open **Sales → Quotes → New quote**. Choose an open opportunity or create a standalone offer. Check the recipient, title and expiry date.
4. Enter the scope and at least one required service. Mark any extras the customer may choose. Use each service once. Terra Desk calculates the amounts in pence from the approved rates. Keep prices out of the scope. Discounts and custom line prices are unavailable.
5. To request a deposit, first add the customer in **Invoices**, then select that billing customer and check the mode. The deposit must be at least £0.30 and leave at least £0.30 before extras. Leave **No Stripe deposit** selected to record a sale without requesting payment.
6. Save the draft. Review the services, scope, maximum total and any deposit. Check the approval box and choose **Approve and create link**. Live deposit approval authorises a real invoice when the customer accepts.

### Optional drafting assistance

With drafting enabled, open **Sales and quote assistant** and enter the request. **Match catalogue** works locally. **Ask sales agent** shares a masked request with the configured AI provider and uses the business's AI permissions and budget. Omit sensitive details. Review the suggested services, extras and missing information before using the proposal. Confirm quantities, deadlines and access with the customer. The agent cannot set prices, approve or send a quote.

## Share and revise

Use **Copy private link** and send the complete link privately to the intended customer. Terra Desk does not email the quote automatically. **Anyone with the link can respond** until the first decision or expiry. A typed name and confirmation record a decision without verifying the person's identity. Use **Withdraw** promptly if a link goes to the wrong person.

The customer can select extras, check the total, enter a name and confirm acceptance or decline. Changing extras or the decision requires confirmation again. The link expires at the end of the selected UK calendar day. The customer needs no Desk account. Treat the complete URL, including everything after the hash, as confidential.

**Revise quote** creates a new draft when saved and immediately disables the old link. Approve the new version and share its new link. Use **Version history** to inspect the earlier terms. If a separate offer for the same opportunity is blocked, revise or withdraw the old offer first. Accepted versions are final.

## Follow up on a deposit

A regular acceptance records a won opportunity. A sandbox deposit keeps the test sale separate from the real pipeline. Acceptance reserves one project and deposit invoice when a deposit is requested. Repeated clicks return the recorded decision. The customer can use the hosted Stripe payment page when the invoice is ready.

If the payment link is missing, check **Invoices** in the same mode and confirm the original invoice in Stripe. Use **Retry invoice** on the existing draft or **Sync** for an existing Stripe invoice. Avoid creating a second invoice. A payment reduces the outstanding project balance. A successful refund increases it again.

For example, a £1,200 website with a £250 extra books £1,450 on acceptance. A £300 deposit leaves £1,150 outstanding. A £50 refund leaves £250 collected and £1,200 outstanding.

## Read the report

Open **Reports → Business performance**. Choose an inclusive UK date range and billing mode. Select a metric and then a group to inspect the underlying records. Leads and replies cover the business in either mode.

| Metric | How to read it |
| --- | --- |
| Lead sources | Opportunities created in the period. Messages linked to one purchase count once. |
| First reply | Elapsed time to the first accepted delivery or manual reply for eligible messages received in the period. Unanswered messages are excluded from the average. |
| Quote decisions | Acceptances out of all acceptances and declines by decision date. |
| Booked sales | Accepted totals including selected extras by decision date. Live mode also includes other current wins by opportunity creation date, counting each linked sale once. Offers without a deposit appear in Live. |
| Net collected | Payments by payment date less successful refunds by refund creation date. An unpaid win contributes no cash. Legacy payments may use the invoice paid date. Sync invoices if the report warns of incomplete history. |

## Local verification

Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`. The signed-out browser test is in `tests/quotes.spec.ts`. The separate `tests/verify-quotes.mjs` scenario needs an isolated two-business API fixture, fake model and payment adapters, a £600 unpaid win, a £1,200 required service and a £250 extra. Use fictional data only. Before release, check the public HTTPS route, Stripe Sandbox events and configured AI provider in a dedicated test environment.
