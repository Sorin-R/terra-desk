# Sales assistant · Phase 1H

The links below open a local Docker trial. On a VPS, use the same sections on your own HTTPS dashboard. Live connections and delivery require a configured live installation.

## Daily use

1. Open [Sales](http://127.0.0.1:14320/#sales). The pipeline collects admitted messages classified as Qualified lead or Product enquiry. Unreviewed AI suggestions can appear while the inbox is in Shadow. This local view never admits held messages or changes provider folders. Correct a classification in the inbox to add or remove a card.
2. Select **Sales assistant** below a card’s stage to open the drafting tools at the top of the page. Select the customer’s name to read the original enquiry and AI assessment first. Under **Edit opportunity & follow-up**, enter a GBP opportunity value, a date or private notes and choose **Save opportunity**. The same tools are available on sales enquiries in the Unified Inbox.
3. Choose **Reply**, **Estimate**, **Quotation** or **Follow-up**. Review the history setting and choose the draft button. This requests one paid OpenAI generation. The agent uses your business name, enabled skills for the channel and the matched offering. OpenAI receives masked text. Personal details can remain. Private deal notes are excluded.
4. Check the text, scope and figures. For an estimate or quotation, explicitly confirm the scope and price. **Use in local draft** replaces the editable reply. Review every detail, preview the exact message, confirm its recipient and click Send yourself. Generating or inserting text never sends it. When the original channel cannot reply, the text is available to copy. A copy is not a sent message. Observe the channel's existing reply limits.
5. Drag between stages or use the stage list, which also works on mobile. The first recorded reply defaults a new opportunity to In conversation until you explicitly save a stage. Sending a quotation does not automatically mark a deal as won. Select Won or Lost after checking the actual outcome.

## Prices and records

Only an exact GBP price such as £450 or GBP 450.50 pre-fills an estimate. With owner-confirmed prices you can enter a unit price and quantity. Multiplication uses pennies. The app builds the price block. The customer's budget never determines a price. No taxes, discounts, contractual terms or currency conversions are calculated. Review both the AI scope and the final edited text. The latest generated estimate or quote is saved locally as a draft. **Set as deal value** records the total for reporting. It does not count as approval to send.

Sales uses one opportunity per classified message, including archived enquiries. Customers groups these opportunities by matching email address across ordinary email and valid quote forms, or by social account and sender. Separate channels are not linked by display name. A shared email address can represent multiple people. Disable memory when the address is shared. If several enquiries refer to one purchase, record its value and win once. Revenue is the sum of owner-recorded won values, not a payment reconciliation.

Sales uses the same outcome and value as the inbox review. Stage edits do not create AI feedback or change the category. The dashboard rejects stale versions. Notes, values and generated quote text are encrypted in Docker. A local keyed customer index supports history. Deleting the source removes its associated records. Reports show the current retained opportunities, closed win rate and estimated cost of completed draft generations.

## Installation preferences

Open **Sales → Preferences**. Each installation has separate settings. Drafting is on demand and requires saved OpenAI permission, an enabled channel and a key. Memory includes up to four earlier exchanges with the same contact. The default is a warm tone, owner-confirmed pricing and a dashboard reminder after three calendar days, using UK dates. Choose fixed catalogue prices only to restrict quotes to one unit at its listed price, or turn estimates and quotations off entirely. Approval always stays manual.

Reminders are visible under **Follow-ups** and on Overview when due. Use **+1 day** to defer or **Done** to clear a date. Closing a deal clears the reminder. Zero days disables automatic dates. Changing the default recalculates unsaved dates only. There are no automatic follow-up emails or DMs.

## Local tests

Run `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run verify:agent`, `node scripts/verify-sent.mjs --inbox`, `npm.cmd run verify:sent` and `node scripts/verify-meta.mjs`. Run Compose suites individually. They use temporary databases and simulated providers. No live drafts or customer sends are required.
