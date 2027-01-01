# Automation and repeat work

Open **Settings → Open automation** or visit **#automation** as the business owner. Each business has separate settings, activity and feedback. New installations have no active rules or schedules.

## Start with a template

Choose **Templates** and preview Agency, Trades, Appointments or Support. **Add template** makes the checklist available under **Jobs → New job**. The label, suggested skill and reminder are starting points. A skill is guidance for the person doing the work. Adding a template grants no AI access and makes no changes to staff permissions, existing checklists or custom fields.

Choose **Set up rule** to customise and preview the suggestion or **Plan repeat work** to create a schedule. **Undo template** removes the starter options. Previously saved rules, schedules and jobs stay in place. Disable or cancel these separately.

## Set up a rule

1. Choose one of four triggers. One rule can be active per trigger in each business.
2. Enter a task title and an optional case-insensitive text filter. Set a delay from 0 to 2,160 hours.
3. Choose **Preview rule**. Up to five current examples illustrate the filter and due time. Enabling the rule only covers new events.
4. Choose **Enable rule**. The API checks every minute while running. **Check now** runs the same check immediately. Tasks appear in **Today** and start with the owner.

| Trigger | Source and stopping conditions |
| --- | --- |
| Reply received | Eligible inbox messages with a Re, AW or SV subject prefix followed by a colon. Excludes quote forms. Answering, archiving or closing the conversation stops the task. |
| Quote idle | Starts at approval of the current quote version. Expiry, replacement, withdrawal or a decision stops it. Any later message or payment using the same email stops follow-up conservatively, even if the customer has several quotes. |
| Payment received | Uses locally recorded, fully paid live-mode invoices. A refund, pending refund, dispute, missing connection or unconfirmed balance stops outstanding work. Sandbox invoices are excluded. |
| Job completed | Starts at closure. Reopening or cancellation of the associated visit stops outstanding work. |

Use **Activity** to check the latest 150 runs and stop a pending or open task. Disabling a rule stops its unfinished tasks. Completed and stopped events stay recorded to prevent duplicates. Routine checks never send emails, charge a card or call a payment provider.

## Schedule repeat work

Choose **Repeat work**, enter a title, choose a checklist and select a monthly, quarterly, six-monthly or annual interval. Repeat jobs create an internal job for the owner. Contract reviews and renewal reminders create tasks in Today. Check availability and agree the work separately with the client.

Dates use 09:00 UK time. A 31 January start moves to the last day of February and returns to 31 March. An optional end date is inclusive. After downtime, only the latest due occurrence is created. Pausing skips missed dates and stops outstanding reminders. Cancellation is permanent. Existing jobs remain available for review.

## Ask for feedback

1. Close a job linked to an accepted quote or booking. In **Support → Client portals**, share at least one milestone from that job with its matching contact.
2. Choose **Automation → Feedback → Request feedback**. The invitation appears privately in that portal. No email is sent.
3. Customers can rate the work from 1 to 5, leave a comment and request help. A request for help, a score of 1 or 2 or recognised complaint wording opens an owner ticket. Check comments manually too, as wording varies.
4. Resolve the issue in **Support**. Outstanding feedback complaints hold further invitations. A reopened issue restores the hold. **Invite to review** is available for every score after resolution. Reviews remain private.
5. Customers can stop invitations from the portal. The preference applies across jobs for that contact. Expired access, unshared milestones and a changed contact can also hide an invitation.

If the last automatic check failed, review the business records, use **Check now** and inspect **Activity**. Check that the API is running and that the database migration has completed. A retry uses the same event identifiers.
