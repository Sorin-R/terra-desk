# Today and the private Telegram assistant

Local development guide for Milestone 2 of Terra Desk v0.6.0.

## Start your day

Choose the business and open **Today**. The first view includes earlier unfinished work. **Upcoming** shows later dates. **Snoozed** holds items until their return time. The **Quotes** and **Invoices** filters cover every unsnoozed due date. All times are UK local time, including British Summer Time. Choose another time if a clock change skips or repeats an hour.

- Use **New action** to record a promised call, appointment, follow-up or private note. For example, choose Robin at Bay Signs, enter “Confirm the installation date” and select tomorrow at 10.00. Notes appear under **Notes**.
- Open **Schedule** to assign work, change the action deadline or snooze it. Changing this date leaves the source invoice or sales deadline intact. Choose **Resume** to bring a snoozed item back early.
- Eligible unanswered inbox enquiries appear automatically. An active sale marked **Quoted** appears as a quote follow-up with its reminder date. Choose **Plan follow-up** to create a separate reminder. Link messages to customers in [People](PEOPLE.md) first to preselect the right contact.
- **Complete** clears one action. It does not reply to the customer, mark a deal as won or change an invoice. Stripe balances close through payment status updates. Notes can be archived.

The owner sees all work for the current business. Staff see only work assigned to them and can snooze, resume or complete it. Only finance staff can be assigned invoice reviews. Quote follow-ups can go to managers or sales staff. Notes stay with the owner. Check an action’s wording before assigning it. Staff can read the assigned description.

## Pair one private owner chat

The Telegram connection is optional. It requires an HTTPS installation in live mode. Use a dedicated bot for each business. Keep this staff assistant separate from customer support bots.

1. In Telegram, create a bot with **BotFather**. Do not reuse a bot with an active webhook or another polling service.
2. In Desk, check the selected business. In **Today → Private Telegram**, enter the bot token and choose **Connect Telegram**. Keep the token and pairing link private.
3. Open the link, check the bot username and press **Start** in your private Telegram chat. Enter the eight-digit code in Desk and choose **Confirm pairing** within ten minutes. Only the signed-in owner can finish pairing.
4. Send `/today`, `/quotes` or `/overdue`. The assistant returns counts and a sign-in link for this business. It excludes sandbox invoices. The overdue count includes payment holds. The link grants no access by itself.
5. Select **Revoke access** to disconnect and discard pending suggestions. If a link expires or is lost, revoke and reconnect. Rotate a compromised bot token in BotFather as well.

The bot uses outbound long polling. Groups, forwarded messages, other senders and messages more than ten minutes old are ignored. If a connection drops after a command has been claimed, check Today before trying again. Confirmed work survives disconnection.

## Dictate a follow-up

Standard text commands work without paid AI. To enable voice, configure the business’s OpenAI connection and Skills consent. Open **People → AI controls**, enable **Transcribe Telegram voice with OpenAI**, review the other tool selections and approve a monthly budget. **Interpret private Telegram requests with AI** is a separate option for wording that Desk cannot recognise locally.

1. Ask “Which quotes need follow-up?” Open the Desk link to review the quote list.
2. Say “Remind me to call Robin tomorrow at 10 am” or type `/remind Robin tomorrow at 10 am`. For a private note, try `/note Robin prefers morning calls`.
3. Open **Today**. Choose the customer, particularly if several names match. Correct the proposed text, type and UK date and time. A suggested time is only a starting point. Check it before saving.
4. Choose **Confirm in Desk** once. Alternatively, choose **Cancel** to discard the suggestion. Unconfirmed suggestions expire after 24 hours. A note stays private. A confirmed reminder appears in the appropriate date view.

Voice notes must be Ogg audio, at most 60 seconds and 2 MB. Telegram receives what you send to its bot. Voice uses OpenAI transcription and unrecognised wording can go to OpenAI for intent classification when enabled. Desk sends no customer directory to the classifier. Desk processes audio in memory and stores the pending text encrypted. Voice calls retain the full $0.10 Desk budget reservation. Additional AI interpretation uses its own reservation. These limits use Desk estimates. If voice or AI fails, type an explicit command or use **New action**.

## Review an overdue invoice

Open **Today → Invoices**. Check the sandbox or live label and remaining balance. **Schedule and payment holds** lets the owner mark a dispute or record a promise to pay. A dispute stays on hold until cleared. A promise pauses reminders until its agreed time.

Choose **Review reminder → Check Stripe and approve draft**. Desk checks the current invoice and charge information. A changed balance, payment, void, dispute, refund or failed refresh stops the draft. Review the new status in **Invoices**. The draft is for manual use only. This workflow cannot send an email, issue a refund or collect payment.

## Verification

The local checks use fictional customers, a loopback database, simulated Telegram and OpenAI responses and a read-only Stripe fixture. The browser test exercises ambiguous names and corrected text. The API test helper in `tests/verify-today.mjs` requires a disposable workspace seeded with a quoted enquiry, a linked Robin contact, an overdue sandbox invoice and a separate business with a service user. Never run this fixture against a working installation.

Before release, verify a dedicated test bot, real voice clip and Stripe sandbox in an isolated installation with the owner’s approval. Confirm no customer delivery occurs.
