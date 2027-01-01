# Shared inbox and sales pipeline

This guide covers Milestone 3 of v0.6.0 in local development. Choose a business first. As the owner, open **Unified Inbox → Team inbox**. Staff can open **Team inbox** from their [People workspace](PEOPLE.md).

## Hand over a conversation

1. Open **Unassigned**, select a message and expand **Assignment, handover and tags**. Choose a colleague and, if needed, a different person for cover. Add a tag such as `sign` and a private handover. Save the assignment.
2. The assignee and cover can use **Mine**. Open **Internal notes** to add a private comment and mention one colleague. **Mentions** only shows conversations the reader can already access. An assignment also carries over to the corresponding reply or quote action in [Today](TODAY.md).
3. Select **Start reply**. A five-minute reservation warns colleagues and blocks conflicting drafts and owner previews from other sessions. **Release** frees it early. Save a team draft before leaving the conversation. If the reservation expires, start again.
4. The owner chooses **Review draft in Inbox**, checks the recipient and wording, then uses the existing preview and approval process. Only the reply text is copied. A note, assignment or saved draft never sends a customer message.
5. Use **Waiting for customer**, **Awaiting deposit** or **Resolved** when appropriate. These statuses take the conversation out of the active warning list. Reopening retains its deadline.

Owners and managers can assign across the team. Sales colleagues can claim unassigned conversations and hand over their own. Service colleagues see only assigned or covered conversations in this inbox. Managers and sales colleagues can also manage opportunities. Finance has no team inbox access. Only the owner can configure settings, transfer spreadsheets and approve delivery.

## Set working hours, replies and views

In **Configure → Response deadlines**, enable business hours, select working days, enter one opening interval of at least 30 minutes and list holidays as YYYY-MM-DD. Set standard and priority targets and a warning interval in minutes. Choose **Save business settings**.

With weekday hours of 09:00–17:00, a 90-minute target and Monday 21 December 2026 marked as a holiday, a Friday evening enquiry on 18 December is due on Tuesday at 10:30 UK time. A 30-minute warning starts at 10:00. Daylight saving follows Europe/London. The original target stays fixed after handover.

The open team inbox refreshes every ten seconds. Owners and managers can use **At risk** to see due-soon and overdue conversations. Warnings appear in the app only. New calendars apply to open enquiries without a saved deadline.

Under **Saved replies**, try `Hello {{name}}, thank you for asking about {{subject}}.` The available variables are `{{name}}`, `{{company}}` and `{{subject}}`. If one is missing, edit the reply or choose another. Unresolved placeholders block preview. **Shared views** combine status, tag and priority within the current reader’s access.

## Count one purchase across several messages

In **Configure → Opportunity stages and fields**, choose **General**, **Agency** or **Repairs**. Rename the five stages, enter up to eight fields and put an asterisk after each required name. Add lost reasons, one per line. Hide the value or follow-up date if unused. Save the settings. A managed opportunity retains its saved stage label until edited.

1. Open **Team inbox → Deals** or **Manage opportunities** on the sales page. Choose **New opportunity**.
2. For a fictional customer, Robin Finch at North Print, enter “Shop sign”, £120 and the appropriate stage. Under **Linked messages**, choose the form and three emails for this job. Each message can belong to one opportunity. Enter the required details and save.
3. Mark it won. Sales counts one £120 win. The original communications remain separate inbox records. Removing a link can return an individual sales enquiry to the board.
4. Create a second opportunity for “Window lettering” at £75. Select Robin again and leave the first job’s messages in place. After both are won the total is £195. A manual order needs a customer when no messages are linked.

Managed opportunities use the configured required fields and lost reasons. Existing single-message enquiries retain their original editor until linked. Set a follow-up date on an open opportunity to show it in Today. Closing the deal clears that reminder.

## Import or export a spreadsheet

Owners can select **Spreadsheets** for the active business. Use a UTF-8 CSV with a header, at most 250 data rows, 50 columns and 50 KB. For example, save the following as a customer file.

```csv
Name,Email,Company
Robin Finch,robin@example.org,North Print
Rory Vale,rory@example.org,Cloud Studio
```

1. Select **Customers**, choose the file and match the columns. **Preview import** reports invalid and duplicate rows. Choose **Import ready rows** after checking the preview. A changed preview requires another check.
2. Import **Deals** and **Follow-ups** after customers. Each needs one unambiguous customer email. Use different deal titles for repeat purchases. Use YYYY-MM-DD for reminders and YYYY-MM-DD HH:mm UK time for follow-ups. Export a sample to see the current column headings.
3. A repeated customer email, customer and deal title, or identical customer, follow-up text and time is skipped. **Undo import** reverses a whole unchanged batch. Undo dependent imports first. Desk refuses to remove edited or linked records.
4. **Export CSV** downloads active customer profiles, sales opportunities or open follow-up tasks. Opportunity reminders appear in the deals file. Exports protect formula-like values. Keep customer files private. These files omit internal notes and message links, so retain a full database backup for recovery.
