# Appointments, job cards and voice reports

Terra Desk v0.6.0 development guide · Milestone 6

## Book the first visit

As the owner, open **Jobs → Schedule → New invitation**. Try a fictional pump inspection from 09:00 to 16:00 with a 60-minute duration, 15 minutes either side and the Europe/London time zone. Pick the owner or an enrolled service colleague or manager. Check the customer details before creating the link.

- Offer one daily window over up to 21 consecutive days. Every day in that range is included, even weekends. Desk applies the buffers to each reserved visit, so two adjacent visits with 15 minutes on each side need a 30-minute gap.
- Use **Copy private link** and share the full address privately. Anyone holding the link can manage that invitation. No separate login or identity check is required. The page omits internal notes, email addresses and site files.
- The customer can change time zone, choose a day and confirm a time. Desk checks availability again before reserving. A colleague cannot be booked in two Desk businesses at once. The same link lets the customer reschedule, stop emails or cancel before the visit starts.
- **Waiting** lists customers who chose to wait. Review this list when a slot opens. Contact the customer privately to invite them to reopen their link. A waiting entry reserves no time and does not automatically take a cancelled slot.

### Optional Google Calendar pilot

Desk works with its own bookings alone. For a connected calendar, prepare an authorised Google OAuth client and refresh token with the narrow `https://www.googleapis.com/auth/calendar.freebusy` scope. Follow [Google's server authorisation guide](https://developers.google.com/identity/protocols/oauth2/web-server) and [Freebusy reference](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query). Keep secrets out of tickets, chat and source control.

On an owner-secured HTTPS installation, choose **Jobs → Google Calendar**. Select the person and enter the calendar ID, client ID, secret and refresh token. **Test and connect** checks access before saving the encrypted credentials. Configure each business separately. Desk reads busy intervals when loading times and on booking. If Google cannot confirm availability, try refreshing or reconnecting. Cancellation remains available during an outage.

This pilot does not write Google events. Keep other calendars in sync manually. New external events can overlap previously confirmed visits. Disconnecting removes the saved connection and resumes Desk-only availability. Revoke access at Google separately.

### Confirmations, reminders and deposits

Select an active email account as sender when creating the invitation to authorise appointment emails. Leave **Email off** to keep everything manual. Customers must opt in. A booking or reschedule queues a confirmation and, if more than 24 hours away, one reminder 24 hours before the visit. Cancellation and opt-out clear pending notices. If delivery is unconfirmed, check the sender before contacting the customer. Desk avoids automatic retries after an uncertain send.

For a booked visit, select **Request a deposit**. Choose an Invoices customer with the same name and email, check the mode and enter the job total and deposit in GBP. Approve once. The same booking link shows the hosted Stripe invoice when ready. Check **Invoices** if processing stalls. A reschedule keeps the original invoice. Cancellation stops reminders and hides the payment link in Desk. **Review the original invoice separately** to void it or refund a payment where appropriate.

## Assign work and collect evidence

1. Open **Jobs → Job cards → Sites & equipment**. Register a site, such as Rose Court, and add one asset per line, such as Pump 04.
2. A newly accepted quote creates one owner job with the agreed scope, a reusable checklist and a suggested due date seven days later. Sandbox deposit quotes are excluded. Convert older accepted quotes from Job cards, or choose **New job** for other work.
3. Edit the card. Assign the checklist to one person, choose a booking for that person if relevant, select a site and equipment, and confirm the due date. A linked booking displays its current time or cancellation status on refresh. Check the job due date separately. Replacing checklist text resets its ticks.
4. Assigned service staff and managers use **Jobs** in their workspace. They can record maintenance, complete tasks, add proof and review a report. Reassignment transfers access to existing job records. The owner sees the site history across jobs. Colleagues see history for their own assignments.
5. Add a JPG, PNG or WebP photo up to 10 MB, or a plain UTF-8 text file up to 64 KB. Photos become PNG previews up to 560 pixels on the longest side. Keep originals elsewhere if full resolution matters. Set an access period of 1–365 days and tick **Completion proof** where appropriate. Expiry blocks new downloads. Remove files to delete the stored copy. Existing downloads and backups have separate lifetimes.
6. An owner can close a job once a site, all tasks, an unexpired proof file and a reviewed report are present. Desk lists outstanding items. Closing a job never charges the customer.

## Speak or type a visit report

Try this example in **Visit notes**.

> Checked pump pressure. Used 2 washers. Action: arrange a follow-up inspection.

**Draft locally** groups notes without a provider. The example records two washers and leaves price blank. **Group with AI** sends masked notes for classification. Each item references the original note. Check the words and values against what happened, especially when one sentence covers multiple materials.

**Enable audio for this job** is optional. **Read summary** uses a local English browser voice and speaks the visible counts only. If none is available, the written summary still works. **Dictate notes** requires microphone permission and a secure context. Use **Discard recording** before transcription to abandon it. Stopping sends at most one minute of audio to the configured transcription provider. Obtain permission first. Desk does not store raw recordings. Provider retention and charges depend on the account.

Business AI consent, the relevant tool and sufficient budget are required for provider operations. Transcription requires an explicitly enabled transcription tool. If unavailable, type the notes and draft locally.

Review the draft, correct the notes and regenerate as needed. **Mark reviewed** is internal. The owner must preview and approve each customer copy before copying it for manual delivery. Remove private details first. Desk sends no customer report automatically. **Delete report and transcript** removes the Desk report and its saved source text. Maintenance notes and attachments remain separate.

## Verification

Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`. Browser coverage lives in `tests/visits.spec.ts`. The separate `tests/verify-visits.mjs` adapter requires a disposable API and database with two businesses, enrolled staff, a fake mailbox and simulated Google, Stripe and speech services. Never point it at a working installation. Verify real provider permissions, HTTPS, reminder delivery, Stripe Sandbox and a consented microphone session before release.
