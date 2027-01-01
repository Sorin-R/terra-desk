# Terra Desk

**A self-hosted inbox for small teams that turn enquiries into quotes.**

Review messages from your website, email and social channels in one place. Keep separate business workspaces, follow a lead through your sales pipeline and decide which replies to send. Terra Desk is free under the MIT licence. You run it on your own infrastructure.

[**Terra Desk overview**](https://terraconnect.co.uk/terra-desk/) · [Documentation](https://terraconnect.co.uk/terra-desk/docs/) · [Try it locally](#try-it-locally) · [Request professional installation](https://terraconnect.co.uk/terra-desk/#installation) · [Licence](LICENSE)

**[Open the interactive Terra Desk guide](https://terraconnect.co.uk/terra-desk/guide/)** · [Read on GitHub](docs/handbook/README.md) · [Install step by step](docs/handbook/chapter-1.md) · [Download the illustrated guide (ZIP)](docs/How-to-use-Terra-Desk-v0.6.0.zip)

Explore 123 topics with 103 screenshots. Extract the ZIP and open `index.html` for offline search and zoom, or open **Settings → Help centre** in Desk. The hosted guide follows the public release. For this checkout use the [included chapters](docs/handbook/README.md).

### What's new in v0.6.0

| Workflow | Guides |
| --- | --- |
| Handle a new enquiry | [People, roles and AI controls](docs/PEOPLE.md) · [Today and private Telegram](docs/TODAY.md) · [Shared inbox and deals](docs/SHARED.md) · [Social comments](docs/SOCIAL.md) |
| Quote, deliver and support | [Quotes and performance](docs/QUOTES.md) · [Bookings and jobs](docs/VISITS.md) · [Portal, support and customer Telegram](docs/SUPPORT.md) |
| Run the business | [Automation and templates](docs/AUTOMATION.md) · [Bookkeeping, languages, events and Shopify](docs/COMMERCE.md) · [Telephone pilot](docs/RECEPTIONIST.md) |

See the [release notes and limitations](docs/releases/v0.6.0.md). The telephone pilot is disabled by default. Keep test services and production accounts separate.

![Terra Desk running locally with a fictional enquiry](docs/dashboard.png)

## What you can do

| Area | Features |
| --- | --- |
| [Guided setup](docs/GUIDED_SETUP.md) | Save a business profile, check connections and reminders, and verify recovery and a test enquiry. |
| [System Health](docs/SYSTEM_HEALTH.md) | Check signed-in service status, business channels, backups, available disk space and updates. |
| Unified Inbox | Filter by source, unread status or qualification. Review uncertain messages separately. |
| Sales | Track opportunities, prepare replies and quotes, and schedule follow-ups. |
| [Invoices and payments](docs/STRIPE.md) | Connect Stripe on HTTPS to invoice accepted projects and track deposits, payments and refunds. |
| Business accounts | Group connected inboxes by business. One owner manages the installation. |
| Website enquiries | Receive forms and chat quotes through a private receiver. Build the website form separately with [Terra Forms](https://terraconnect.co.uk/terra-forms/). |
| Optional AI | Configure skills and product information. Review classification suggestions and manually request drafts. |

Use **Appearance** to choose a light or dark dashboard, wallpaper and glass tint. Adjust **Glass transparency** from 0% (solid) to 100% (clear), then select **Save**. Higher contrast overrides transparency. Your choices stay in your browser.

There is no Terra Desk subscription. Hosting, mailboxes and external providers can cost money. The default trial uses fictional data and disables live connections, external sending and paid AI.

**Already installed?** Upgrading from v0.5.0 requires a [manual migration and verified backup](docs/UPGRADE.md). **Settings → Check for updates** can identify the release. The [managed updater](docs/UPDATES.md) cannot migrate the database. Set up [password recovery](docs/RECOVERY.md) first.

## Try it locally

These commands target the published v0.6.0 tag. If it is unavailable, stop and use the instructions bundled with your current stable release. Use Bash (Git Bash on Windows). Install Git, Docker Engine or Docker Desktop, and a recent Docker Compose v2 or later with support for `!override` and `!reset`. Start in an empty working directory. Check that port `14320` is free and that `docker compose ls -a` shows no project called `terra-desk-local-trial`. Run each line in order and stop on any error. The two sample commands are for first setup only.

```sh
git clone https://github.com/Sorin-R/terra-desk.git
cd terra-desk
git checkout --detach v0.6.0
bash scripts/install.sh start
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml run --rm --no-deps -T sample-inbox
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml exec -T api node --import tsx scripts/trial-sample.ts
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml exec -T api node --import tsx apps/api/issue.ts
```

Open [Terra Desk on this computer](http://127.0.0.1:14320/). Paste the single-use code from the last command into the sign-in screen within five minutes. To get a fresh code, repeat only the last command. Keep codes private. For a VPS, follow the [SSH and owner login instructions](docs/VPS.md).

**Check without installing.** Run `bash scripts/install.sh check` after changing directory. The check uses a temporary pinned container and up to two temporary networks. It checks for an existing project, a free port, Compose support and at least 5 GiB of Docker storage. If the network pool is full, ask your Docker administrator for two available subnets. Keep existing networks and volumes.

Choose **Settings → Guided setup** to [practise with the fictional enquiry](docs/GUIDED_SETUP.md). Use fictional details. The trial contact card stays in this tab and is cleared on sign-out.

To stop the trial and keep its data, run

```sh
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml stop
```

To resume, run the following command and issue a new login code.

```sh
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml up -d --build --wait api worker qualifier dispatcher intake
```

 Open the sample pottery enquiry in **Unified Inbox**, then select Alex Morgan in **Sales → Pipeline** to save a follow-up.

**Existing local trials** keep their data under the original Compose project name. If you previously used `terra-desk-community-trial`, keep that value after `-p` in every command for that trial. Switching project names starts a separate database.

## Connect your business

Start with the [VPS guide](docs/VPS.md) and the [going live checklist](https://terraconnect.co.uk/terra-desk/docs/#live).

The trial and live configurations use separate databases. Terra Desk includes the connector source, deployment overlays and example settings. A live installation requires your own account credentials, a domain with HTTPS, an administrator with two-factor authentication and your own business configuration.

- [Businesses and mailboxes](docs/ACCOUNTS.md)
- [Messenger and Instagram](docs/META_SETUP.md)
- [WhatsApp Business](docs/WHATSAPP_SETUP.md)
- [Agent skills and message classification](docs/INBOX_AGENT.md)
- [Sales workflow](docs/SALES.md)
- [Terra Forms receiver](terra-forms/README.md)

**Want help installing Terra Desk?** Terra Connect offers optional paid setup on your VPS, including inbox configuration and delivery testing. [Request a quote](https://terraconnect.co.uk/terra-desk/#installation). Please keep passwords, API keys and customer messages out of your request.

## Privacy and security

Use a separate installation for each independent customer. Business selection within a single owner account is an organisational feature. Treat the server, Docker access, access codes and backups as privileged. Keep the database, test mail services and admin ports off the public internet.

External AI is optional. When enabled, providers may receive message content. Masking common contact details cannot remove every personal detail. Review your privacy obligations and obtain appropriate permission before enabling it. Store secrets outside the checkout. Follow [the security guide](SECURITY.md) to report a concern privately.

## Development

Use Node.js 24, npm, Docker Compose and Chrome on Windows or Playwright Chromium on Linux. Start with a clean checkout and no provider credentials. The verification scripts create temporary Docker projects with local test services.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run verify
npm run verify:agent
npm run verify:sent
node scripts/verify-sent.mjs --inbox
node scripts/verify-meta.mjs
```

Run integration suites sequentially because some reuse the same loopback ports. Use fictional fixtures for tests. Contributions are welcome through issues and pull requests. Include reproduction steps and test results without private data.

## Licence

Copyright © 2026 Terra Connect Ltd. [MIT](LICENSE) covers the original Terra Desk code. [Third-party software](THIRD_PARTY.md) retains its own licences and terms.
