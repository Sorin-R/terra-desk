# Stripe invoices and payments

This optional feature needs a running HTTPS installation with owner sign-in. Local samples, the private trial and the preparation environment cannot connect to Stripe or send invoices. Existing installations start disconnected. Dashboard access through a chat connector does not grant a self-hosted server access.

## Connect one business at a time

1. Open the intended business in Terra Desk. Select **Invoices**, then **Sandbox**. Use only fictional data when testing.
2. In the corresponding [Stripe sandbox](https://docs.stripe.com/sandboxes), create a [restricted API key](https://docs.stripe.com/keys). Allow the account lookup, customer and invoice reads and writes, invoice item writes, payment intent, charge, invoice payment and refund reads, and webhook endpoint reads and writes. Grant tax rate writes only for manual VAT and refund writes only for issuing refunds. Use a separate restricted key for live payments. Keep both keys out of chat, screenshots, email and source control.
3. Enter the sandbox key under **Stripe settings** and select **Test and connect**. Desk checks the account, customer and invoice access and registers a signed webhook at the installation's own HTTPS address. The API key and signing secret are stored encrypted. Test connection checks the endpoint and access again. The first successfully verified event confirms inbound delivery.
4. Create a fictional client, or supply the existing Stripe customer ID with its matching name and email. **Sync customer** refreshes their name and billing email. The history is for invoices issued by this Desk workspace. Other invoices in Stripe are outside the dashboard totals.
5. Create a project with its agreed VAT-inclusive price in GBP. Choose a deposit, milestone, ordinary invoice or final balance. Check each item and the due date before approving. Creation finalises an invoice in Stripe. No email is sent at creation.
6. Open **View in Stripe** and use a [Stripe test payment method](https://docs.stripe.com/testing) on the sandbox page. Check the payment history, project balance and webhook status. Test a refund and check that the payment total falls. Sandbox email delivery is disabled.
7. For real collections, choose **Live**, configure the matching business account and confirm live mode. Sandbox and live records are separate. Check the currency, customer, tax information, invoice branding, terms and any Stripe reminder settings before issuing a real invoice. Select **Send invoice** to approve an email from Stripe, or **Copy payment link** to share the hosted invoice. The private URL belongs to that invoice. Never publish it.

## Workflow and limits

- From Sales, select **Create invoice** on a deal. Confirm the customer and price even if a quotation is available. The workflow keeps deal value separate from amounts paid.
- A deposit defaults to half the project and is editable. Additional milestones cannot exceed the unbilled project amount. A final invoice covers the unbilled balance. Remaining project value includes unbilled work. Outstanding payments include only open invoices.
- Desk offers up to ten GBP items with whole quantities. VAT defaults to none. The optional inclusive 5% and 20% lines use manual Stripe tax rates. Desk does not determine registration, tax treatment or compliance. Automatic Stripe Tax is not enabled.
- Net payments are the amounts paid on tracked invoices less successful refunds, before Stripe fees. They are not a payout report. Partial and externally recorded payments may affect those totals. Overdue is the subset of open balances past their due date.
- A paid deposit allows the owner to start a project. Full settlement allows completion. Neither action changes the sales stage automatically. A full refund is available for eligible single-charge invoices after confirmation. Review partial refunds, disputed charges, credit notes and corrections in Stripe.
- The webhook verifies signatures and reloads Stripe state. The dashboard refreshes every 30 seconds. **Sync** reloads a single invoice. A scheduled check also revisits stale records. If a request is interrupted, refresh and use **Retry invoice** on the original row. Check Stripe before repeating an action. Never create a second payment request to fix a timeout.
- Before rotating credentials, check the correct account and mode. **Disconnect** removes the registered endpoint and locally stored credentials, retaining billing history. Existing hosted invoice links can remain payable. Revoke retired keys in Stripe. Keep the Desk database and encryption keys together in protected backups.

## Upgrade from the previous installation

Use a verified backup, including all key volumes and configuration. Build the matching API and dashboard together and apply the normal database migration before switching services. Migration 0027 adds billing profiles, records and event identifiers. It does not change existing messages. Roll back the application using the previous image while retaining the added tables. Disconnect any newly enabled account before reverting. Avoid restoring an old payment snapshot over newer transactions. Reconcile against Stripe after disaster recovery.
