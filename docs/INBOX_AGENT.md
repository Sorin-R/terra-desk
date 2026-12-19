# Inbox agent

## Set up a client

Use a separate VPS, Docker project, database, keys, connections directory and backup set for each client. Keep the dashboard on loopback and access it through a private connection such as an SSH tunnel. Never copy the Example Studio volumes, passwords or provider credentials to a client. Each installation has one owner with access to all its messages and skills. There is no shared client login system.

1. Open **Skills → Catalogue**. Replace the Example Studio starting examples with the client's business name, actual products, keywords and agreed prices. Disable or remove irrelevant products. The initial services and domain are fictional. Prices default to “On request”.
2. In **My skills**, select **Library** to add a preset, **New skill** to write one or **Import file** to read Markdown or text. A SKILL.md file can supply a single-line name and description in its header. Imported instructions start disabled. Review the text, choose channels, enable it and select **Apply changes**, then **Save changes**. The editor accepts up to 2,600 characters per instruction. Active instruction and product text is limited to 10,500 characters per channel. Scripts, tool manifests and external files are never run or fetched.
3. Save the client's own key in **Settings → OpenAI**. New installations have processing disabled. After agreeing the handling of personal data and charges with the owner, enable OpenAI in **Skills → Channels**. Start with Shadow. Save the changes. Each installation has its own encrypted, revision-controlled settings.
4. Try a fictional buyer and a supplier pitch in **Test lab**. It sends the draft configuration and sample for a paid analysis. No live message, example or CRM record is created.
5. Review **Unified Inbox → AI category**, open a message, then select **Confirm or correct**. For a held message expand **AI assessment**. In **Reports** check agreement and sales by channel. Inspect missed leads as well as false positives before deciding whether to enable automatic filing.

## Boundaries

- Existing sender and hybrid filters run first. Discarded arrivals never reach the agent. New retained messages, including those waiting in Needs review, queue separately. The queue uses message IDs. No automatic historical scan runs. A manual **Analyse with OpenAI** action on a retained message requests a paid assessment. Reanalysis replaces an unreviewed assessment.
- **Shadow** shows suggestions and filters. **Automatic** additionally places high-confidence decisions in the virtual **Auto-filed** view. Neither mode moves provider messages, changes read flags, creates CRM records, approves replies or sends anything to a sender. **Off** cancels pending jobs on save. Already transmitted requests cannot be withdrawn. Existing classifications remain available. The test WhatsApp account stays separate from any business phone.
- The API sends up to 3,800 characters from the subject and body or DM, with applicable quote details, to the OpenAI Responses API using [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) and store=false. It masks common email addresses, links, phone numbers and credentials. Masking is imperfect. Names and other sensitive information may remain. Attachments, sender metadata and conversation history are excluded. The business name, active catalogue, relevant skill instructions and optional examples are included. Never put secrets into skills. The provider's data policies still apply.
- Without a key, authorised work waits. Saving the key resumes it. Analysis retries once after a failure. If the second attempt fails the message stays available for manual review and retry. Results, review notes and configuration are encrypted in Postgres. Operational fields including category, modes and timestamps remain queryable. Deleting the retained source removes the associated task and examples.
- A review stores your category, matching offering, note and any deal outcome. Checking the example option lets the agent reuse a masked quote and note for the same channel. It selects up to three eligible examples from the 40 most recent reviews on that channel. It does not train a model. Existing sender rules still live under the individual channel.

## Qualified inbox

The Unified Inbox opens on **Qualified**. Its count includes each active message labelled **Qualified lead** across connected channels. A newer message in the same chat does not remove an earlier qualified enquiry. Your saved category corrections take precedence. Archiving a lead moves it to **Qualified → Archived**. Held messages stay in the channel review queue until admitted. Product enquiries, promotions, uncertain results and mail awaiting analysis stay outside this view.

Select **All messages** to clear the lead filter or select a channel to see its inbox. The Qualified card uses the saved classifications, so it does not duplicate messages or request a second assessment.

## Reading a result

A potential buyer needs both a matched offering and a sales category. The score grants 30 points for each, then up to 15 for requirements, 10 for a stated budget, 10 for timing and 5 for a meeting. The supporting excerpts must appear in the masked message. Ambiguous, ungrounded or suspicious results go to manual review. Scores are indicators and carry no pricing authority.

Reports count retained messages, including individual DMs within a thread. Sales include qualified leads and product enquiries. Demand and win rates reflect owner corrections. Win rate uses won divided by won plus lost. Open and won values use owner-entered GBP amounts. To avoid counting one deal several times, record the outcome on one message per deal. Mean reply time uses messages with recorded manual or accepted replies. Agreement measures reviewed category and product matches before correction. The average score uses original AI scores. Estimated USD usage covers retained successful assessments at standard model rates, excluding samples, retries and superseded results. Check provider billing for the actual charge.

## Verification

Run `npm.cmd run typecheck`, `npm.cmd test` and `npm.cmd run verify:agent` from PowerShell. The agent suite uses an isolated Compose project on ports 14312 and 15434 with disposable encrypted data, synthetic messages and a simulated provider. It tests all five channels, permission boundaries, editing, feedback, reporting, manual reanalysis, cancellation, failures and retention. The regular mail and Meta regression suites remain separate.
