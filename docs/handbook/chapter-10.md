# Stripe and invoicing

Terra Desk v0.5.0 · [All chapters](README.md) · [Previous](chapter-9.md) · [Next](chapter-11.md)

Practise with fictional details in Sandbox. Stripe processes the payment and Desk tracks the project.

Live HTTPS installation · Restricted Stripe key · Provider fees may apply

- [Open the payment dashboard](#invoices)
- [Connect a Stripe sandbox](#sandbox)
- [Check automatic payment tracking](#webhook)
- [Create a billing client](#client)
- [Link an existing Stripe customer](#existing)
- [Record an agreed project](#project)
- [Request a deposit](#deposit)
- [Enter services and VAT](#items)
- [Choose a payment deadline](#due)
- [Finalise the invoice](#create)
- [Copy a payment link or download a PDF](#link)
- [Test a complete payment](#stripe-test)
- [Email a live invoice](#send)
- [Review a client’s payment history](#history)
- [Start work after a deposit](#start)
- [Bill a milestone and the final balance](#milestone)
- [Complete a paid project](#complete)
- [Review overdue invoices](#overdue)
- [Recover a missing payment update](#sync)
- [Void an unpaid invoice](#void)
- [Review or issue a refund](#refunds)
- [Reconcile collected revenue](#net)

<a name="invoices"></a>

## 75. Open the payment dashboard

1. Select **Invoices** and check the business and the selected mode.
2. Read Net payments, Outstanding, Overdue and Refunds before opening an individual invoice.

![Open the payment dashboard · highlighted control](../../apps/dashboard/public/help/img/invoices.webp)

**You should see** The dashboard shows GBP invoices created in this Desk workspace and mode.

**Good to know** Invoices created separately in Stripe are outside these totals.

[stripe notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/STRIPE.md)

<a name="sandbox"></a>

## 76. Connect a Stripe sandbox

1. Choose **Sandbox** and open **Stripe settings**. Follow the permission list in the Stripe setup notes to create a restricted sandbox key.
2. Enter it directly in Desk and choose **Test and connect**.

![Connect a Stripe sandbox · highlighted control](../../apps/dashboard/public/help/img/sandbox.webp)

**You should see** Desk checks access, saves encrypted credentials and registers a webhook.

**Good to know** Keep keys out of chat and screenshots. Live uses a separate restricted key, records and confirmation.

[stripe notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/STRIPE.md)

<a name="webhook"></a>

## 77. Check automatic payment tracking

1. In **Stripe settings**, choose **Test connection**. Check the account suffix and connection time.
2. After the first sandbox payment, return and check for a recent **Last event** time.

![Check automatic payment tracking · highlighted control](../../apps/dashboard/public/help/img/test.webp)

**You should see** A verified incoming event shows that the delivery route works. The open dashboard refreshes about every 30 seconds.

**Good to know** Waiting for the first signed event means delivery is still unconfirmed. If needed, inspect the endpoint in Stripe.

<a name="client"></a>

## 78. Create a billing client

1. Choose **New client**. Enter a name and billing email. In the sandbox try Example Studio and studio@example.test.
2. Check the spelling and choose **Save customer**.

![Create a billing client · highlighted control](../../apps/dashboard/public/help/img/new-client.webp)

**You should see** The client is linked to a Stripe customer for this mode.

**Good to know** For an existing Stripe customer use [Link an existing Stripe customer](chapter-10.md#existing) first.

<a name="existing"></a>

## 79. Link an existing Stripe customer

1. In **New client**, enter the exact name and email used in Stripe. Supply the matching customer ID beginning with cus_.
2. Choose **Save customer**. Use **Sync customer** under Clients to refresh later changes.

![Link an existing Stripe customer · highlighted control](../../apps/dashboard/public/help/img/existing.webp)

**You should see** The linked record uses the billing details from the connected Stripe account.

**Good to know** Check account and mode if details do not match. Avoid duplicate client records.

<a name="project"></a>

## 80. Record an agreed project

1. Select **New project**. Choose the customer and enter “Website build” with the agreed total of £2,000, including any applicable VAT.
2. Check the customer and price, tick the confirmation and select **Save project**.

![Record an agreed project · highlighted control](../../apps/dashboard/public/help/img/project.webp)

**You should see** The accepted project is available for billing.

**Good to know** Desk records amounts in GBP. Confirm the tax treatment with the appropriate adviser.

<a name="deposit"></a>

## 81. Request a deposit

1. Open the new project and choose **Create invoice**. Select **Deposit** as the invoice type before billing any other work.
2. Check the default half-price amount. For a £2,000 project use £1,000, then review the items and due date.

**You should see** The proposed deposit is below the full project price.

**Good to know** A deposit is available only on an unbilled project. Use a milestone or final invoice for work already partly billed.

<a name="items"></a>

## 82. Enter services and VAT

1. In the invoice form, enter the service, whole quantity and unit price in pounds. Use **Add item** to add another service.
2. Check the VAT included setting on each line. Available choices are No VAT, 5% and 20%.

![Enter services and VAT · highlighted control](../../apps/dashboard/public/help/img/item.webp)

**You should see** The invoice total updates as you edit up to ten items.

**Good to know** VAT here is inclusive and manual. Desk does not decide whether your business should charge VAT.

<a name="due"></a>

## 83. Choose a payment deadline

1. In **Due in days**, enter a whole number from 1 to 90, for example 14.
2. Review it with the total before confirming the invoice.

![Choose a payment deadline · highlighted control](../../apps/dashboard/public/help/img/due.webp)

**You should see** The Stripe invoice receives a due date based on that interval.

**Good to know** Check the issued date and amount on the hosted page.

<a name="create"></a>

## 84. Finalise the invoice

1. Check the customer, mode, project and unbilled amount. Choose **Create invoice and payment link**.
2. Read the confirmation and approve only the correct amount and recipient.

![Finalise the invoice · highlighted control](../../apps/dashboard/public/help/img/create.webp)

**You should see** Stripe finalises the invoice. Its hosted page becomes available after the operation succeeds.

**Good to know** Creation does not email the invoice. If interrupted, check [Recover a missing payment update](chapter-10.md#sync) before retrying.

<a name="link"></a>

## 85. Copy a payment link or download a PDF

1. Expand an open invoice. Choose **View in Stripe** and check the invoice number and amount.
2. Use **Copy payment link** to copy the hosted page. Open the PDF link when Stripe provides one.

![Copy a payment link or download a PDF · highlighted control](../../apps/dashboard/public/help/img/link.webp)

**You should see** The link belongs to that invoice. The client can use the hosted payment page.

**Good to know** Treat this URL as private. Never publish a customer’s link or reuse it for another invoice.

<a name="stripe-test"></a>

## 86. Test a complete payment

1. On a sandbox invoice, open **View in Stripe**. Check that it is a test page and use a Stripe test payment method.
2. Return to Desk, check [Check automatic payment tracking](chapter-10.md#webhook) and confirm the paid amount. Open the project to see its remaining balance.

**You should see** A £1,000 payment on a £2,000 project leaves £1,000 to collect.

**Good to know** Do not enter a real card for practice. Sandbox invoice email is disabled.

[Stripe test payment methods](https://docs.stripe.com/testing)

<a name="send"></a>

## 87. Email a live invoice

1. After successful sandbox tests, connect the correct **Live** account and confirm live mode. Review branding, terms and payment settings in Stripe.
2. Expand an open live invoice. Choose **Send invoice** and confirm the amount and billing address only when ready.

**You should see** Stripe receives the request to email the hosted invoice.

**Good to know** This contacts a real recipient. Confirm the delivery record before repeating a send.

<a name="history"></a>

## 88. Review a client’s payment history

1. Open **Clients**. Read the client’s net payments, outstanding amount and refunds.
2. Select **Payment history** to open their invoice list. Clear the client filter to see everyone again.

![Review a client’s payment history · highlighted control](../../apps/dashboard/public/help/img/history.webp)

**You should see** The list is narrowed to the chosen customer.

**Good to know** Compare the ID and email when two clients have similar names.

<a name="start"></a>

## 89. Start work after a deposit

1. Open **Projects**. Confirm that the deposit shows as paid and no refund is pending.
2. Choose **Start project** when your team is ready to begin.

![Start work after a deposit · highlighted control](../../apps/dashboard/public/help/img/start.webp)

**You should see** The project moves into the started stage.

**Good to know** A pending or refunded deposit needs attention before work begins.

<a name="milestone"></a>

## 90. Bill a milestone and the final balance

1. Open **Create invoice** on a partly billed project. Choose **Milestone** and set the agreed amount, for example £300.
2. For the last invoice, choose **Final**. After the £1,000 deposit and £300 milestone, verify that the final amount is £700.

![Bill a milestone and the final balance · highlighted control](../../apps/dashboard/public/help/img/type.webp)

**You should see** The £2,000 project is fully invoiced once all three invoices are created.

**Good to know** If only the deposit has been paid, £1,000 still needs collecting. The unbilled balance and unpaid balance can differ.

<a name="complete"></a>

## 91. Complete a paid project

1. Check that every relevant invoice is settled and the full agreed price has been collected.
2. Select **Complete project** when delivery is also complete.

![Complete a paid project · highlighted control](../../apps/dashboard/public/help/img/complete.webp)

**You should see** Completion becomes available after settlement. The example shows it disabled while payment is due.

**Good to know** Closing a project leaves the sales decision separate.

<a name="overdue"></a>

## 92. Review overdue invoices

1. Compare **Overdue** with **Outstanding**. Expand the late invoice to check its due date, remaining amount and previous payments.
2. Sync it before deciding whether a reminder is appropriate.

![Review overdue invoices · highlighted control](../../apps/dashboard/public/help/img/overdue.webp)

**You should see** Overdue is part of the outstanding amount. Count it only once.

**Good to know** An older payment may have arrived since the last refresh.

<a name="sync"></a>

## 93. Recover a missing payment update

1. Refresh the dashboard. Expand the original row and choose **Sync**. Check the invoice and webhook delivery in Stripe.
2. For an incomplete creation, inspect the Stripe draft first. Use **Retry invoice** on the original record if offered.

![Recover a missing payment update · highlighted control](../../apps/dashboard/public/help/img/sync.webp)

**You should see** The status reflects the latest confirmed information available from Stripe.

**Good to know** Do not issue a second invoice to fix a timeout. Escalate unresolved differences to the operator.

<a name="void"></a>

## 94. Void an unpaid invoice

1. Expand the open invoice and confirm there are no payments. Check the invoice number and customer.
2. Choose **Void invoice** only if the invoice must be cancelled and confirm the action.

![Void an unpaid invoice · highlighted control](../../apps/dashboard/public/help/img/void.webp)

**You should see** The invoice shows Void and its amount leaves the open balance.

**Good to know** Treat voiding as permanent. Review partial payments and credit notes in Stripe.

<a name="refunds"></a>

## 95. Review or issue a refund

1. Find a paid invoice and verify the charge. For an eligible single-charge payment, choose **Refund in full** only with authorisation.
2. Confirm the amount, then check for a pending or successful refund. Review other cases in Stripe.

![Review or issue a refund · highlighted control](../../apps/dashboard/public/help/img/refunds.webp)

**You should see** A successful refund increases Refunds and reduces net payments.

**Good to know** Practice only in Sandbox. Live refunds move money. Use Stripe for partial refunds or disputes.

<a name="net"></a>

## 96. Reconcile collected revenue

1. Choose the correct mode and compare **Net payments** with the paid invoices less successful refunds.
2. Check outstanding work separately. Compare the invoice history with Stripe before closing the period.

![Reconcile collected revenue · highlighted control](../../apps/dashboard/public/help/img/net.webp)

**You should see** The figure shows net collections before processing fees.

**Good to know** This figure is not a Stripe payout or a full accounting report.

---

[All chapters](README.md) · [Previous](chapter-9.md) · [Next](chapter-11.md)
