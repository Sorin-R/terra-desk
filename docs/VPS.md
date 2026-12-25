# Self-hosting Terra Desk

Start with an isolated trial on a Linux server that you control. The trial contains a fictional business, local test mail and an example enquiry. It disables external sending, live connections and paid AI. Publishing the trial over HTTPS keeps these restrictions in place.

The server scripts retain their original Docker project names and configuration paths so existing installations can find their volumes and settings. Keep the identifiers shown below, even if your checkout directory has changed.

## 1. Prepare a clean server

The install command automatically checks Docker, Compose, port 14320, available storage and Docker network allocation. After cloning, run `bash scripts/vps.sh check-install` to check separately. This may pull the pinned Node image, run a temporary container and allocate temporary networks. Keep at least 5 GiB free for Docker. An existing trial can reuse its own port and networks. This is separate from the live preparation preflight.

Use Bash, Git, Docker Engine and a current Docker Compose plugin with support for `!override` and `!reset`. The installing user needs Docker access. Keep using this same account for future commands. Check that TCP port 14320 on loopback and the Docker project name `terra-desk-community-trial` are unused. Use a dedicated server or VM if another copy is already installed.

```sh
docker compose version
docker compose ls -a
ss -ltn 'sport = :14320'
git clone --branch v0.3.1 https://github.com/Sorin-R/terra-desk.git
cd terra-desk
```

If you plan to publish over HTTPS, replace the example with your own DNS hostname **before** starting. Use a bare lower-case hostname without a path or port.

```sh
umask 077
mkdir -p "$HOME/.config/terra-desk-community"
printf '%s\n' 'inbox.example.org' > "$HOME/.config/terra-desk-community/domain"
```

## 2. Try it privately

On the server, run

```sh
bash scripts/vps.sh install
bash scripts/vps.sh status
bash scripts/vps.sh login
```

On your computer, replace the SSH destination below and keep the terminal open.

```sh
ssh -N -L 14320:127.0.0.1:14320 user@your-server
```

Open [the local dashboard](http://127.0.0.1:14320/). Enter the single-use code within five minutes. Repeat the login command for a new one. Confirm that the dashboard displays sample data. Keep the database, test mailbox and loopback ports private.

Use `bash scripts/vps.sh stop` to stop the trial without deleting its volumes. Run `install` to start it again. Keep backups before rebuilding an existing installation.

## 3. Set up the owner and a recovery copy

Run `bash scripts/vps.sh owner` in a private interactive server terminal. Follow the prompts for your login, a unique password of 15 to 256 characters and a time-based authenticator. Keep your recovery information offline. This switches off terminal login codes and revokes existing sessions. Use HTTPS for the browser login.

The backup check requires a published HTTPS trial with an owner. Complete step 4 before running it. Keep a separate host snapshot of your trial data and keys before changing configuration.

## 4. Optional HTTPS access

The example overlay assumes a working Traefik Docker provider with access to the trial network, entry points named `web` and `websecure`, and a certificate resolver named `letsencrypt`. It adds labels to the API container. Supply your own reverse proxy and DNS. Check ports 80 and 443, domain ownership and conflicting routes before proceeding.

```sh
bash scripts/vps.sh publish
```

Check the certificate and HTTP redirect, then sign in with your password and authenticator in a private browser window. To remove the trial routing labels, run `bash scripts/vps.sh unpublish`. Owner login stays enabled.

### Rehearse recovery after publishing

Once signed in over HTTPS, set up a [single-use password recovery code](RECOVERY.md). It is separate from the backup passphrase. To check the trial archive in an isolated PostgreSQL container, run

```sh
bash scripts/vps.sh preflight
bash scripts/vps.sh backup-check
```

The recovery check requires GnuPG and space for a temporary restore. Choose a strong backup passphrase, keep it separately and store a copy of the verified encrypted archive off the server. Back up your private configuration separately. Do not put archives, login details or connection files in Git.

The rehearsal restores a temporary database, checks row counts and database roles, verifies the owner and authenticator, and decrypts stored enquiries. It removes the temporary restore and keeps the encrypted archive. It does not replace your running database. Read the [upgrade guide](UPGRADE.md) before switching versions.

## 5. Plan a live deployment

Terra Desk includes deployment scripts for experienced operators. A fresh trial is ready for evaluation. Production still requires site-specific configuration and a tested migration plan.

- Use a private deployment copy. Review `git grep -n -F -e 'studio.test' -e 'Example Studio' -- apps packages scripts` before provisioning. Adapt the example business, mailbox identity, quote parser, approved senders, reply checks and sales templates together. Inspect escaped domain patterns too. Preserve the sender checks. Use a new migration for existing databases.
- Review [accounts](ACCOUNTS.md), [messaging](META_SETUP.md), [WhatsApp](WHATSAPP_SETUP.md) and [AI settings](INBOX_AGENT.md). Configure only channels that you own. Provide your application's `MESSENGER_APP_ID` for Messenger. Keep provider credentials in private server storage, outside the repository. Check the mounts and file permissions in `compose.live.yaml`.
- The live scripts use `terra-desk-community-live`, port 14321 and `~/.config/terra-desk-community`. Review volume names, database roles, encryption keys and owner provisioning before running them. The `build`, `init` and `stage` operations in `scripts/live.sh` do not transfer the trial owner, data or credentials automatically. Verify the owner in the target database and rehearse a restore first.
- Keep the trial and live routers off the same hostname at the same time. Review `compose.live-https.yaml` before switching. Publishing and starting live services can activate public callbacks, mailbox access and external delivery. Avoid running two readers against the same mailbox. Verify each channel with an authorised test before admitting customer data.
- Plan regular encrypted backups and restore tests. See [optional systemd timers](OPERATIONS.md). Check [security guidance](../SECURITY.md) before exposing the service.

For help with production configuration, [request a professional installation quote](https://terraconnect.co.uk/terra-desk/#installation). You can use the software independently under the [MIT licence](../LICENSE).
