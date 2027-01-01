# Social Inbox and campaign rules

This v0.6.0 development feature is for the installation owner. The local verification uses fictional data and simulated providers. Keep production credentials out of development and screenshots.

## Watch a post

1. Choose the business and open **Settings → Social media rules**. Open **Connect or renew a post**. Record the account label, account ID and the post, media or video ID. Connect each post you want to monitor.
2. Supply a token authorised for the selected account. Start with reading only. Enable reply options only after checking that the provider has granted the corresponding permissions. A successful read establishes access to the post. The switches record the owner's allowed actions. The provider makes the final decision on each write.
3. Choose **Connect and sync** and check the last sync time. A failed sync hides reply actions. Check account ownership, permissions, quotas and token expiry. Renew by reconnecting the same account and post. **Disconnect** removes the saved token and stops further reads. Retained comments stay visible.
4. Open **Unified Inbox → Social Inbox**. Filter by network, account and conversation type. Expand a public comment to see the post, thread, reason and evidence. The private message filter includes existing Messenger, Instagram and WhatsApp conversations. Use their original channel for regular private conversations.

| Source | Connection | Reply options |
| --- | --- | --- |
| Facebook Page post | Page ID, Page post ID and Page access token | Public comment or eligible private reply |
| Instagram professional media | Professional account ID, media ID and the linked Facebook Page token | Public reply or eligible private reply |
| YouTube video | Channel ID, video ID and an OAuth access token for the channel | Public reply to the top-level thread |
| WhatsApp | Existing messaging connection | Messaging only |

Provider references include [Facebook Page feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/), [Instagram comment management](https://developers.facebook.com/docs/business-sdk/common-scenarios/instagram-management), [YouTube threads](https://developers.google.com/youtube/data/reference/rest/v3/commentThreads/list) and [YouTube replies](https://developers.google.com/youtube/data/reference/rest/v3/comments/insert).

Connections and sending require an owner-protected installation in live mode. Tokens are stored encrypted. Automatic renewal is not included. Desk schedules a refresh about 15 minutes after a successful sync, with a 30-minute retry after failure. The existing signed Meta webhook can bring the next read forward for Page feed or Instagram comment changes. A notification cannot supply trusted comment text. The read checks the account and post again. Use **Sync now** when needed. A sync stops with an error beyond 80 requests or 3,000 items in a paginated list. Removed provider comments do not automatically erase retained records.

## Test a campaign before activation

1. Under **Qualification and alerts**, opt in to AI checks if the business permits them. Masked comment, parent and post text go to the configured AI provider with the enabled catalogue, skills and matching rules. Facebook uses Messenger skills, Instagram uses Instagram skills and YouTube uses email skills. The channel must be enabled. Business AI consent, classification permission and monthly budget still apply.
2. Set the minimum confidence. The default is 85%. Use **Add rule**, select the network and enter a word or phrase, service and intent. Leave both IDs blank for a business-wide rule on that network. An account rule takes precedence over the business rule and a post rule takes precedence over both.
3. Try two fictional Facebook posts. Set a **Sales** rule for WEBSITE on a post offering a quote. Set **Resource** for the same keyword on a free checklist post. Select each source and enter “WEBSITE please”. The local simulator includes inactive rules. It does not call AI or create records.
4. Mark the intended rules **Active** and choose **Save social rules**. Rules apply to new and edited comments. Use **Reassess** on an older comment to run a new check. AI may incur provider charges.

Matching ignores case and checks whole words and phrases. A sales keyword alone cannot send a reply. A negative statement suppresses the sales trigger. An unsupported or conflicting decision goes to **Review**. An unqualified “DM me” can prompt a clarifying question in **Follow-up** and an action in Today. Support issues stay outside the sales count. Missing consent, an exhausted budget or an unavailable model keeps comments available for owner review. Select **Owner decision**, give a reason and save to override the route.

## One purchase, several conversations

A qualified comment creates a provisional opportunity with its source reference. Use **Sales → Manage opportunities** to select the customer, fill the required fields and update the stage. To use an existing purchase instead, link it from the comment before editing the provisional record. Verify the buyer and intent first. Several comments may refer to one purchase. The social queue counts comments while the main Qualified total counts distinct social purchases.

A later private follow-up is offered only when the network, account and provider sender ID match. Confirm the same buying intent before linking. An identical display name is insufficient. IDs can differ between public and private surfaces, in which case the conversations remain separate. Edits trigger reassessment. Unconfirmed placeholder sales can be removed after a correction. Edited sales and confirmed links remain intact.

## Approve a reply

Choose **Public reply** or **Private message** where available. Check the sending account, destination and exact text in **Preview reply**. Only **Approve and send** requests delivery. The approval expires within two minutes and is bound to the session, comment revision, source, sync, visibility and text. Desk allows one attempt per reply type per comment. If delivery is uncertain, check the original platform before responding there. Private comment replies require a known author and a comment under seven days old. Other provider limits may apply.

Optional alerts use the paired [private Telegram assistant](TODAY.md). They contain a link to the selected business and omit customer text. Customer Telegram messaging is separate. No keyword rule sends an automatic public reply or private customer message.

## Provider checks for an isolated test account

A successful sync proves only the tested read. Record the app, token type, authorised business, post and permitted actions without copying credentials. Check the permissions for the exact API version and login method, including app review and access level where required.

- For Facebook Page comments, verify the Page token, Page tasks, read grants and `pages_manage_engagement` for reply actions. Check the separate messaging rules and eligibility window for private replies. [Meta comment permissions](https://developers.facebook.com/docs/graph-api/reference/object/comments/) · [Private replies](https://developers.facebook.com/docs/messenger-platform/discovery/private-replies/).
- For a linked professional Instagram account using Facebook Login, check `instagram_basic`, `instagram_manage_comments` and the relevant linked Page grants. Check author identifiers before linking a comment to a private conversation. [Instagram comment reference](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-comment/).
- For YouTube, check the authorised channel owns the selected video. A reply needs the appropriate OAuth write scope such as `youtube.force-ssl`. Confirm that comments are enabled. [YouTube replies](https://developers.google.com/youtube/data/reference/rest/v3/comments/insert).
- Keep WhatsApp on the existing messaging route. Leave other networks out of the connected-account count until an adapter and its permissions have been verified.

## Before release

Verify the granted scopes, token renewal, webhook subscriptions, owner identity, app review status, quotas and reply eligibility on dedicated provider test accounts. Check a real edited comment and a separate approved test reply for each enabled action. Repeat the full Docker Compose checks. External accounts and production remain outside the local milestone test.
