# Phase 1I · Businesses and connected accounts

The links below open a local Docker trial. On a VPS, use the same sections on your own HTTPS dashboard. Live connections and delivery require a configured live installation.

## Add an account

1. Open [Settings](http://127.0.0.1:14320/#settings). At the top of Connections, choose **Example Studio** or click **Add business** to create a separate brand.
2. Select **Add account**, choose the provider and enter an identifiable label such as “Studio sales”. Enter the credentials in the dashboard only. Use **Verify and save**.
3. Open the [Unified Inbox](http://127.0.0.1:14320/#hostinger). Choose the active business at the top of the dashboard. All accounts includes only that business. Select an individual account to narrow the list. Choose **All messages** for an initial test. The default Qualified view only shows classified leads. Check **Needs review** on the relevant channel if the message is missing.
4. Open an enquiry and inspect the receiving account. The reply uses this account. A new email also offers a **From** selector. Check the exact sender, recipient and text in the preview. Nothing is sent without manual approval.
5. Use **Update** to replace credentials for the same identity. The account ID and business stay fixed. Updating a paused account reconnects it. **Pause** stops new polling and dispatch for that account. Work already in progress may finish. Mail catches up from the stored cursor after resuming. Events that arrive while a social account is paused are not replayed by the dashboard.

## What each provider needs

| Provider | Details |
| --- | --- |
| Hostinger | Mailbox address and mailbox password. The reader uses the existing Hostinger TLS configuration. |
| Gmail | Account address and a [Google app password](https://support.google.com/accounts/answer/185833) if available. Use an account with IMAP and SMTP access. Google account policy can disable app passwords. |
| Outlook / Microsoft 365 | Microsoft app client ID, delegated refresh token, and client secret for a confidential app. The existing authorisation must include offline access and [IMAP.AccessAsUser.All and SMTP.Send](https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth). The dashboard does not register an Entra app or provide interactive Microsoft sign-in. Enable both protocols for the mailbox. See [Outlook.com server settings](https://support.microsoft.com/en-us/outlook/pop-imap-and-smtp-settings-for-outlook-com). |
| Facebook Page | Numeric Page ID and matching Page access token. |
| Instagram | Professional account ID and matching direct Instagram token. Select Unified Login if using that token type. |
| WhatsApp | Cloud API phone number ID, WhatsApp Business Account ID and a token with access to the phone list and messaging. No phone registration or mobile migration is performed. |

Mail setup signs in to both protocols and records the read-only Inbox position. Only later arrivals enter the reader. Delivery and Sent-copy work are tracked separately. An uncertain receipt must be investigated before retrying.

The existing primary Meta accounts supply the app and callback configuration. Use the same developer app for additional accounts and enable messages on each intended account in Meta. Verification checks access. Confirm end-to-end delivery with a fresh test message. The dashboard does not change subscriptions or publish your app.

## Business settings and privacy

Each business has separate Skills, catalogue, analysis modes, pricing policy, tone and follow-up settings. Open [Skills](http://127.0.0.1:14320/#skills), select the business, add offerings and skills, then review **Channels** before enabling OpenAI. New businesses start with AI off. Adding an account to an existing business applies its current permissions and may incur API charges. Set up OpenAI and other tools separately for each business. The dashboard never falls back to another business’s key. Filtering modes and contact rules belong to the selected business. Automatic drafting and sending are disabled.

Incoming history and replies are scoped to the receiving account. Approved classification examples are shared only within the business. The dashboard stores additional credentials encrypted in Postgres and restricts database access by worker role. Keep the Docker encryption volume with an encrypted backup. Primary credentials continue to use the existing settings files.

The signed-in owner can see all businesses. Keep separate installations for independent clients who should not be able to view one another’s records. Switching businesses reloads the dashboard and clears unsaved drafts, previews and cached results. Each tab remembers its active business for that session. The API checks account and message ownership for the selected business. All workspaces use the same installation, database and owner login.

[Sales](http://127.0.0.1:14320/#sales) filters deals by business and account. **Preferences** edits the active business. [Reports](http://127.0.0.1:14320/#reports) shows retained messages by account, admitted sales opportunities, wins and owner-recorded won revenue. Held messages count towards received volume. One admitted lead or product enquiry counts as one opportunity.

## Local verification

Run the type check and unit tests, then run the disposable Compose suites individually.

```powershell
npm.cmd run typecheck
npm.cmd test
node scripts/verify-agent.mjs
node scripts/verify-meta.mjs
node scripts/verify-sent.mjs
node scripts/verify-sent.mjs --inbox
```

These tests use synthetic accounts, local IMAP and SMTP, simulated Meta callbacks and mocked AI. They do not establish whether any new live account has the required provider permissions.
