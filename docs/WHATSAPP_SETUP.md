# WhatsApp Business · Phase 1F

The links below open a local Docker trial. On a VPS, use the same sections on your own HTTPS dashboard. Live connections and delivery require a configured live installation.

## Keep the mobile number active

Example Studio currently uses the WhatsApp Business app on a phone. Leave the account registered there. Avoid any flow that asks you to delete the mobile account, remove the number or migrate it away from the app.

[Meta's Coexistence requirements](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users) cover connecting an existing app number through Embedded Signup. The onboarding integration must be operated by a Tech Provider or Solution Partner. Check whether your existing Meta business has that capability or use an eligible provider. Keep the mobile app updated. Before signing up or paying a provider, confirm support for the existing number, app access, direct Cloud API credentials and signed webhooks for your app. A provider that proxies requests or controls the only callback may require a separate adapter. Avoid sharing any app secret or verification token with a provider. Review the provider's data handling and costs before proceeding.

This dashboard implements the Cloud API receiver and reply workflow. It does not perform Embedded Signup or migrate numbers. The pilot handles new, individual inbound messages and approved dashboard text replies. It does not import old chats, synchronise messages sent from the phone, download attachments or track read receipts. Check the phone before responding to avoid duplicate replies. Use **Record manual reply** for a response already made there.

## Test filtering before connecting an existing number

Use the Meta test number first. Open [Unified Inbox](http://127.0.0.1:14320/#hostinger) and select **WhatsApp**. From an unlisted test contact, try “Can I get a quote for a website?” and then “Hello”. Expect the first message in the inbox and the second in **Needs review**. Decide the newer message before replying. The original reply deadline still applies.

Review [the filter rules](../README.md#hybrid-filtering) before switching numbers. Clear matches for personal or promotional messages are dropped locally on WhatsApp. Switch off **Hybrid filtering** to review all unlisted contacts. Number rules need the international country code. When Meta only supplies a business-scoped sender ID, use the message controls to set a rule. Check the contact lists before switching accounts.

## Connect an eligible Cloud API number

1. Keep the local Docker services and the existing HTTPS callback tunnel running. Use the [Meta setup guide](META_SETUP.md) to find the current tunnel hostname and local verification token. Do not change Messenger or Instagram subscriptions.
2. In [Settings](http://127.0.0.1:14320/#settings) choose **WhatsApp**. Enter the WhatsApp Business Account ID, Phone number ID, WhatsApp access token and the app secret for the app receiving WhatsApp webhooks. Use a token with messaging permission for that number. Keep all secrets in the masked form. Select **Check format**, review the number ID ending and choose **Save to .env**. The local check does not contact Meta. The receiver reloads the private WhatsApp settings without restarting the dashboard.
3. In the WhatsApp app's webhook configuration use the current HTTPS hostname followed by `/webhooks/whatsapp`. Enter the local verification token privately. Verify and subscribe to **messages** for the WhatsApp Business Account. Confirm the app is subscribed to the intended business account. Leave `/webhooks/meta` unchanged. Verification alone confirms the challenge exchange only.
4. From a different permitted number, send one new plain text message to the business. Check both the phone and [Unified Inbox → WhatsApp](http://127.0.0.1:14320/#hostinger). Confirm the sender and text. To test outgoing delivery, edit the draft, preview it and approve exactly one reply. Confirm receipt on the other device. An accepted response records API acceptance only. Check uncertain deliveries before sending anything else.
5. Each conversation shows the latest inbound message with up to 20 earlier entries. The desk groups conversations by [business-scoped ID](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids) when available. For delivery it uses the sender number from the signed message when supplied, otherwise the business-scoped ID. The preview shows the chosen destination. Rejections show the numeric Meta error code when available. Rejected replies are never retried automatically. Unsupported media and opt-outs need manual review. The desk limits text replies to 1,000 characters and the [24-hour customer service window](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages). Newer messages invalidate older previews. There are no campaigns, outbound templates or automatic replies.

## Local verification

Run the following from the project root with Docker Desktop running.

```powershell
npm.cmd run typecheck
npm.cmd test
node scripts/verify-meta.mjs
```

The browser suite uses a disposable Docker project, synthetic credentials, signed fixture events and an isolated transport that checks the destination and [reply payload](https://www.postman.com/meta/whatsapp-business-platform/request/73yi2uj/send-reply-to-text-message). It also tests Messenger and Instagram. It sends no WhatsApp messages to real numbers.
