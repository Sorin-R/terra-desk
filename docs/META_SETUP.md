# Messenger and Instagram · Phase 1E

The links below open a local Docker trial. On a VPS, use the same sections on your own HTTPS dashboard. Live connections and delivery require a configured live installation.

The local desk accepts incoming direct messages for one Facebook Page and one Instagram professional account in the same Meta developer app. Each sender gets one conversation per account and channel. The latest message appears in the inbox with up to 20 earlier messages, including replies accepted through the dashboard. Media is flagged for manual checking. Comments, group conversations and historic imports are outside this phase.

## Instagram with Unified Login

For a professional account using **API setup with Unified login**, keep the existing Messenger Page and token in place.

1. Open your Meta app → Use cases → Manage messaging & content on Instagram → Customize → API setup with Unified login. Under **Generate access tokens**, use **Add account**. Accept the tester invitation in Instagram on the web under **Settings → Website permissions → Apps and websites → Tester Invites**. Return to Meta to generate the test token. See [Meta’s setup instructions](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started).
2. Verify access for `instagram_basic` and `instagram_manage_messages`. Open [Connections](http://127.0.0.1:14320/#settings) → Instagram. Select **Unified Login**. Paste the new token locally and choose **Check Instagram**. Leave the account ID empty for a single assigned account. For multiple accounts, provide the intended professional account ID. Confirm the username and ID, then choose **Save to .env**. The receiver reloads the saved account. This checks identity only.
3. In the Instagram use case, open **Configure webhooks**. Use the same current HTTPS receiver URL and verify token as Messenger. Select **messages** for the Instagram object. Leave the Page callback unchanged. Each professional account also needs its own app subscription for **messages** using the assigned Instagram account ID and the Unified Login token. See [Meta’s webhook instructions](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup).
4. Test from a separate eligible Instagram account. In [Unified Inbox](http://127.0.0.1:14320/#hostinger), select **Instagram**. Confirm the incoming text and approve a single reply if appropriate. A verified callback alone does not prove DM delivery.

## Connect your developer app

In a private Windows PowerShell window, open your Terra Desk checkout. Replace the example path with the folder you cloned and confirm it contains the intended project.

```powershell
Set-Location -LiteralPath "$HOME\projects\terra-desk"
```

Open [Settings → Connections](http://127.0.0.1:14320/#settings). Choose **Messenger** and use **Paste** for the app secret and Page access token from steps 1 and 2. Check that both character counts appear. Choose **Check Page** and confirm the Page name and ID before clicking **Save to .env**. For **Instagram**, select the login method in step 3. Use the same app secret and leave it blank if marked saved. Check the returned account and save. Linked Facebook Page mode checks only the local format. The receiver reloads without restarting the callback. Continue with step 5 for webhook subscriptions. Step 4 covers the older terminal setup.

1. Open [Meta for Developers](https://developers.facebook.com/apps/) and select the Example Studio app. Check the app ID before continuing. Use the same app for both products. Keep the app secret and access tokens out of screenshots, chats and source control.
2. Find the app secret under **App settings → Basic**. In **Messenger → API Setup** or the equivalent Messenger use case, connect the Facebook Page. Obtain its numeric **Page ID** and a **Page access token**. Messenger needs `pages_messaging`. Check the [Page webhook instructions](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages) for Page installation and subscriptions.
3. Look under the Instagram product or use case to determine the login method. Use the numeric professional account ID, separate from the Facebook Page ID and Instagram handle.
   - **Unified Login** uses the assigned professional account and its own token. Follow the steps above.
   - **Facebook Login** uses an Instagram professional account linked to the Page. The helper reuses the Page token. Check `instagram_basic`, `instagram_manage_messages` and `pages_manage_metadata` in the [linked-account instructions](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/webhooks).
   - **Instagram Login** uses a separate Instagram user access token with `instagram_business_basic` and `instagram_business_manage_messages`. See [Instagram messaging](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api/). If the login method is unclear, skip Instagram for now by leaving its ID blank. Run setup again with the full set when ready.
4. For a first setup without the dashboard, for Facebook only, run `node --import tsx scripts/meta-setup.ts --messenger`. For both channels use the first command below. Enter the App Secret first. Enter the Page ID if you know it, or press Enter at that prompt to send your Page access token to Meta for a read-only lookup. Once you paste the Page token, confirm the returned Page name and ID with YES. If the lookup fails, retry the token or type ID to supply the Page ID manually. The helper repeats invalid fields. Replacing an existing configuration replaces all accounts. Each answer stays hidden as you type or paste. Press Enter after each value. The helper validates the format, saves the configuration and restarts the receiver. Use the second command to show the verification token locally. This token is separate from the app secret and API tokens.

```powershell
node --import tsx scripts/meta-setup.ts
node --import tsx scripts/meta-setup.ts --verify
```

5. In the app's webhook settings, enter the current HTTPS callback URL ending in `/webhooks/meta` and paste the local verification token into **Verify token**. Choose **Verify and save**. Subscribe to **messages** on the **Page** and **Instagram** objects you use and enable the subscription for the connected assets. Use the same callback and verification token for both. If a callback already handles another integration, check its dependencies before replacing it. Verification tests the URL and token only. Each channel needs its own incoming event to demonstrate delivery.
6. Test from a permitted second account. Send one new direct message to each business account and open [Unified Inbox](http://127.0.0.1:14320/#hostinger). Choose **Messenger** or **Instagram**. The dashboard refreshes every ten seconds. A test from a business account to itself will be ignored. App roles, access levels and Meta review may limit delivery before public launch.
7. Check the conversation and account ID. Edit the local draft, click **Preview reply**, review the exact recipient and text, then approve and click **Send** only when ready. The desk restricts replies to 1,000 characters and 24 hours after the latest incoming message. A new message invalidates an older preview. No automated replies or retries run. If delivery is uncertain, inspect the native conversation first.

## If Check Page fails

When the public app ID is supplied to Docker Compose as `MESSENGER_APP_ID`, the dashboard checks the token directly with [Meta's token debugger](https://developers.facebook.com/docs/graph-api/reference/debug_token/). The server authenticates to Meta with the app ID and secret and checks token validity, the issuing app, the Page ID and the pages_messaging grant. A token limited to messaging can pass without reading the Page profile. Compare the verified ID with the number under the intended Page in **Messenger API Settings → Generate access tokens** before saving. Entering the optional Page ID requires an exact match. The dashboard displays the verified ID even when Meta does not provide the Page name. A successful check does not confirm webhook delivery.

Keep the app secret and Page access token in the private dashboard settings only. The project .env holds public settings. If you change the public app ID, recreate the API with `docker compose up -d --no-deps --wait api`. Installations without this ID use the older Page lookup, which may require pages_read_engagement. The token debugger shows the actual token grants. A permission marked Ready for testing in the developer app may still be absent on a specific token.

- **Rejected or expired token (190 or 102)** — Generate a fresh Page access token in the Messenger API Settings of the same app. Copy only the token for the intended Facebook Page.
- **App secret and token mismatch** — Copy the app secret from App settings → Basic in the app that generated the Page token. The webhook verification token is a separate value.
- **Personal profile** — Choose the Facebook Page in the token generator. A Facebook user token cannot confirm the business Page.
- **Access denied** — Check which Page is connected in Messenger API Settings and whether your Facebook account has access to it.
- **Timeout or temporary limit** — Retry later. Keep the existing credentials until you know they need replacing.

Share only the displayed [Meta error code](https://developers.facebook.com/docs/graph-api/guides/error-handling) for troubleshooting. Keep tokens and app secrets private.

## Local services and temporary HTTPS

The Windows helper stores credentials as restricted plaintext under `%LOCALAPPDATA%\TerraDeskCommunity\EnquiryDesk\Meta`, outside OneDrive. The receiver mounts that directory read-only. Run setup again to rotate access tokens. The configuration does not prove a token is valid. **Setup required** means no account is configured. **Receiver offline** means Docker has lost the service heartbeat. **Check permissions** means the provider rejected authorisation. The inbox stores encrypted message content with the same local retention as Hostinger.

On a new installation, prepare the restricted directory and verification token once. Starting the stack requires Docker Desktop and the existing Hostinger settings.

```powershell
node --import tsx scripts/meta-setup.ts --prepare
docker compose --profile hostinger --profile pilot-reply --profile meta up --build -d --wait
```

The public callback uses a [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/setup/quick-tunnels/) for testing. Cloudflare handles HTTPS traffic to the receiver. The dashboard and PostgreSQL are excluded. The temporary hostname can change after a tunnel restart. Keep Docker and the computer running. Use a stable HTTPS hostname and a managed tunnel or reverse proxy before production.

Find the current callback URL with the following command. If the tunnel is stopped, start it first with `docker compose --profile meta --profile meta-callback up -d --no-deps meta-callback`.

```powershell
docker compose --profile meta --profile meta-callback logs meta-callback | Select-String 'https://[a-z0-9-]+\.trycloudflare\.com'
```

Append `/webhooks/meta` to the newest hostname and verify the updated URL with Meta. To close public access while keeping the local dashboard available, run `docker compose --profile meta --profile meta-callback stop meta-callback`.

## Verification

Run `npm.cmd test` and `node scripts/verify-meta.mjs`. The latter creates an isolated Compose project with synthetic callbacks, an internal transport and a disposable database. It cannot send messages to Meta. The live receiver checks the raw request signature and account identity, deduplicates events, and keeps social responses in a separate queue from SMTP. The test checks the browser approval flow, altered payloads and stale conversations. No real account credentials are required.
