# Client portals and support

Terra Desk v0.6.0 development guide · Milestone 7

## First case

Open **Unified Inbox → Support tickets** or **Settings → Customer support → Open support**. The owner can set up client access, approve knowledge and connect the customer Telegram bot. Service colleagues and managers open **Support tickets** in their workspace to handle assigned cases. Finance and sales accounts have no support access.

Try a fictional customer called Robin Finch. Create a contact with an email address in People. Give Robin a portal with only a booking and one approved project file. Use a separate browser session to open the link, enter the code and choose **Request a change** on the booking. Ask to move the visit to Friday. This starts a case for a colleague to review. The appointment stays at its existing time until someone reschedules it.

## Share a private portal

1. In **Client portals**, choose the contact. Review each record and select only what that customer needs. An empty selection allows support requests alone.
2. Set access for 1–90 days and choose **Issue link and code**. Check the recipient and count before confirming. Copy both details immediately. Send the link privately and give the code through a separate trusted channel. Anyone who obtains both can access the portal.
3. The customer can view current shared records, download selected files, follow a hosted payment link, ask for changes and reopen a case. They should use **Lock portal** on a shared device. The view also locks 15 minutes after the last successful portal data load. Downloads remain on the device.
4. **Replace link and code** updates the selection and invalidates the previous credentials. Existing tickets remain with the same customer. **Revoke access** blocks new requests and downloads. Previously displayed information cannot be recalled. Changing the contact name or email invalidates access and separates the new identity from the previous ticket history.

Desk matches an unambiguous name and email within the business. Only current accepted or unexpired approved quotes, booked or cancelled appointments, eligible job tasks, active job files and connected live invoice records can be selected. Test billing is excluded. Job tasks and files require a matching quote or appointment. Confirm task wording and file contents before sharing. Changing a task label or revising a quote requires a fresh selection. File expiry still applies. Portal views omit job access instructions, internal case history, private bot details and the original approval and booking links.

## Handle a ticket

- **Needs reply** shows cases waiting for a person. Assign an owner or an enrolled service colleague or manager. Search by name, case reference, issue category or subject.
- Priorities allow 4 elapsed hours for Urgent, 24 for Normal and 72 for Low. The deadline starts when a case opens or reopens. Changing priority recalculates it from that point. Additional messages on an open case do not extend it. These are tracking targets. They do not send reminders or promise a response time to customers.
- **Internal note** and **Resolve** are staff-only. Use **Reply → Preview reply → Approve and send** to communicate before recording a resolution. A portal reply appears in the customer's portal on refresh. Telegram sending requires owner approval. Verify an unconfirmed delivery in Telegram before considering a second send.
- A follow-up on a resolved issue restores its history, preserves its priority and starts a new deadline. Start a separate case for a different problem. Support messages never create sales opportunities.

## Give the support assistant a source

Under **Knowledge**, choose **Add a passage**. Enter one question and one exact answer from an FAQ, manual section or policy. Give it a useful title, audience and UK expiry date. Review the text and approve the correct audience. To replace outdated guidance, retire the original and approve a revised passage.

For example, use *How do I reschedule my appointment?* with *Open your original booking link, choose a new time and confirm the change.* Select Customers if this text is safe to share.

Open the case and expand **Support assistant**. **Find answer** uses local matching. **Check with AI** requires business consent, the draft tool, a configured provider and sufficient budget. It sends a masked customer question and one candidate passage for a relevance check. The AI can confirm or decline that passage. Desk uses the approved wording with a source reference. Staff guidance stays local. If there is no single current match, review the case manually. A customer message never invokes a paid agent or sends an automatic reply.

Edits after preview require another preview. Editing a sourced draft turns it into a manual reply. Check all manual wording for customer suitability and sensitive information.

## Customer Telegram

Use **Unified Inbox → Telegram → Connect a customer bot** on an owner-secured HTTPS installation. Create a dedicated bot with BotFather. Keep its token private. The bot must be separate from the assistant in Today and have no existing webhook or other polling client. Desk uses [Telegram Bot API long polling](https://core.telegram.org/bots/api#getupdates) and checks the bot identity in both connection paths.

- Only private messages from the sender's own chat are accepted. The customer bot treats commands such as `/today` as text. It cannot run staff tools, disclose a portal or authenticate a customer by display name.
- New messages continue the most recently updated issue for that chat. Use `/new` followed by the subject for another issue, or reply to a specific Telegram message to continue that thread. Desk classifies the issue locally and leaves it with staff.
- Supported attachments are photos, JPEG or PNG documents up to 1,000,000 bytes and plain text up to 64 KB, subject to file checks. Desk stores a reference and retrieves files on request. Downloads depend on [Telegram file availability](https://core.telegram.org/bots/api#getfile). Treat all customer files as untrusted. Format checks do not scan for malware.
- Use **Refresh** to check for new messages. Disconnecting stops polling and disables sending or downloading through that connection. Previously recorded cases remain in Desk. Reconnecting creates a new connection and keeps its conversations separate.

## Verification

Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`. Browser coverage is in `tests/support.spec.ts`. The independent `tests/verify-support.mjs` adapter expects a disposable two-business instance with fictional clients, records, staff and simulated providers. Do not use it with customer data. Before release, repeat the HTTPS portal, bot pairing, real attachment, model and payment-link checks on dedicated test accounts.
