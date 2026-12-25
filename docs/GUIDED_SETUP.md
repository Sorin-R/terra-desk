# Guided setup in Terra Desk

Open **Settings → Guided setup** on the signed-in dashboard. You can also open `/#setup` on your own Desk installation. A workspace without a finished checklist has a shortcut on Overview.

## Try it with a fictional enquiry

In the Docker trial, choose **Start guided setup**. Try a fictional contact card for a pottery studio. Go to **Sales**, open Alex Morgan’s opportunity and save a follow-up date. Return to **Settings → Guided setup** and check the date, then find the sample in **Unified Inbox**. On **Test enquiry**, confirm both checks and choose **Check server health** followed by **Finish practice**.

The trial contact card and checks belong to the current browser tab. Signing out clears them. If your browser blocks storage, keep the guide open. The sample records live in the separate trial database. The preparation stage is read-only. Neither mode enables live accounts through the guide.

## Set up an owner workspace

Start with a working owner sign-in. A live deployment needs its own [server and provider configuration](VPS.md#5-plan-a-live-deployment). One installation owner can switch between businesses. Save your work before changing business, leaving the guide or opening another workspace.

1. **Business.** Select or add the business. Check the business name before saving. It is shared with Skills. The optional contact email and phone stay in Desk. The optional logo appears on the Account button. Use a JPG, PNG or WebP up to 1 MB and 16 megapixels. Desk stores a small square of pixels, discarding original file metadata. **Clear card** clears the contact details and logo when you save. Your sender, signature and sign-in details stay the same.
2. **Channels.** Connect only accounts you control. Verification can begin collection. For primary connections and Meta callbacks use Settings. Choose **Refresh channels** after making changes. A primary mailbox needs a successful read. A configured channel still needs a real delivery check. See [Business accounts](ACCOUNTS.md).
3. **Website form.** For a website, use an active email account and open Forms. Select the matching business and connect its mailbox. Import your original project JSON, keep the URL and one-time key in the server installer and follow the [Terra Forms connection guide](https://terraconnect.co.uk/blog/connect-terra-forms-to-terra-desk/). Refresh the form status and check delivery. If you do not use a website form, tick that option.
4. **Sales.** Set the default reminder to a whole number from 0 to 90 days. Zero leaves the date unset. Existing follow-up dates stay as they were. Save before opening [Sales](SALES.md).
5. **Recovery.** Keep a [single-use recovery code](RECOVERY.md) separate from your authenticator. Confirm the latest isolated restore and off-server copy with your operator. See [Backups and monitoring](OPERATIONS.md). This confirmation does not schedule a server job.
6. **Test enquiry.** Send one enquiry from an account you control, with a unique reference. Check the receiving business, contact and reply address, then approve a reply only to your own test account. Confirm receipt there. Choose **Check server health** and then **Finish setup**. The health check tests the API and database. You confirm end-to-end delivery yourself.

## Saving and troubleshooting

**Next**, **Back**, the numbered steps and **Save progress** save the current step in an owner workspace. The contact card and checklist are encrypted in the database with the business’s own record context. Keep the matching key volumes with the [encrypted backup](OPERATIONS.md). Do not store passwords, tokens or recovery codes in the card.

- **Another tab has changed setup.** Read the current edits before choosing **Reload saved version**. That discards unsaved changes in this tab. Reapply what you still need.
- **A save was not confirmed.** Check connectivity, retry and reload the saved version if a conflict appears. If your session expired, sign in again.
- **Finish setup is unavailable.** Use the review buttons to find missing checks. Refresh the channel or form after connecting it, check recovery and delivery, and repeat the health check.
- **No profile in the trial.** Practice is separate from your live business. Use fictional information in the trial and configure live settings independently.
