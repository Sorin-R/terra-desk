# People, team access and AI controls

This local development guide covers Milestone 1 of v0.6.0. The existing owner can continue to use Desk without adding staff or enabling AI.

## Follow a customer from enquiry to payment

1. Choose the business first. Open **Settings → Open people**, or **Contacts → Customer timelines**.
2. Choose **Add**. Enter Robin Jones, Bay Signs and `team@example.test`. Save the contact.
3. Under **Link records**, choose a conversation. Check the sender and the reference. Its saved quote drafts appear alongside it. The picker includes the 100 most recent conversations and keeps older links on the timeline.
4. With owner or finance access, link the corresponding billing client. Check the sandbox or live label carefully. The timeline includes invoices, payments, outstanding amounts and refunds recorded in Desk. Linking never sends a message or collects money.
5. Add Alex Jones at Bay Signs with the same shared address. Select **Bay Signs** to see both contacts’ activity together. Use the same spelling and capitalisation for a company. This view groups records by company name.
6. Leave the suggestion alone when two people share an address. If the two entries really describe the same person, confirm the merge. The source and its links stay intact. Undo the merge to separate them again. Unlink a mistaken association from its original contact.

## Invite a colleague

Staff accounts require an HTTPS installation in live mode with owner sign-in configured. Trial and preparation installations do not offer enrolment.

Open **People → Team**, enter the colleague’s name and individual work email, choose the role and confirm the business. Deliver the invitation code privately to the verified recipient. Desk does not email it. It expires after 24 hours. Revoke expired or misdirected invitations before issuing a replacement.

The recipient chooses **Staff sign in or join → Use an invitation**, enters the email and code, saves the setup key in an authenticator, then creates a password of at least 15 characters and enters a fresh six-digit code. Future sign-ins require the password and a fresh code. Never share the setup key. Staff sessions last one hour.

An email already enrolled on this installation gains the assigned business immediately. Role changes and revocation invalidate that colleague’s current sessions across businesses. Revoking their final grant removes the login. An owner can then issue a fresh invitation after checking their identity.

| Role | Access within the chosen business |
| --- | --- |
| Owner | Existing dashboard, all timelines, team, AI controls and history |
| Manager | Add contacts, link conversations, view quotes and merge or undo |
| Sales | Add contacts, link conversations and view quotes |
| Service | Read contacts and linked conversation summaries |
| Finance | Read contacts, associate billing clients and view invoice and payment summaries |

Managers, sales and service colleagues can also open the [team inbox](SHARED.md). Managers and sales colleagues can manage opportunities. Service colleagues see assigned and covered conversations in the team inbox. Finance has no team inbox access.

Staff use a restricted People workspace and can open [Today](TODAY.md) for their assigned actions. Only the existing installation owner has access to the full inbox, sending controls, Stripe administration and settings. History shows the latest 100 access decisions, contact changes and policy approvals. Keep staff accounts individual so each change can be attributed.

## Limit AI use

Open **People → AI controls**. Give this business’s agent a name, select the permitted tools and approve a monthly USD limit. For example, allow only inbox classification with a $5 limit. This does not enable a provider or supply credentials. Existing Skills and connection rules still apply. Without a saved policy, the previous Skills behaviour continues.

- Select zero dollars to pause paid calls. Classification, Skills tests, sales drafting, optional Telegram interpretation and voice transcription share the business’s allowance. A new name does not reset spending.
- Desk reserves $0.10 before each request. Less than $0.10 remaining blocks the next request. Successful calls settle at the estimated model cost. Failed calls or missing usage retain the reservation. The accounting month starts at midnight UTC on the first day.
- This limit uses Desk’s rate estimates and cannot control the provider’s final bill or usage outside Desk. Check the provider account separately.
- Inspect **Recent requests** for the tool, source reference, result and estimated spend. **History** records confirmed policies. Customer text cannot grant access to tools or change a budget.

If classification is blocked, review the message manually. Draft a reply yourself if drafting is unavailable. The People workspace works without paid services.

## Local verification

Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`. The browser test in `tests/people.spec.ts` uses simulated API responses and needs a local dashboard preview.

Use `tests/verify-people.mjs` only with a disposable database. Its exported `verifyPeople` accepts a local HTTP adapter returning `{code, cookie, data}`, an owner session cookie and fixture identifiers `{org, message, client}`. Seed a second business, one main-business enquiry and a billing client with a payment. The test creates staff, links records and saves a ten-cent policy. Run `verifyBudget` next with the API’s `runTool` function against the same database. It uses simulated provider callbacks. Discard the fixture afterwards.
