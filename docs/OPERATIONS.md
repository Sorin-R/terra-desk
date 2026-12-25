# Encrypted backups and monitoring for a live Linux installation

These optional systemd units are for the six-service live configuration with an HTTPS owner, running Docker as root on a dedicated Linux host. The default trial is separate. For the trial, follow the [VPS instructions](VPS.md). The example units expect a private checkout in `/opt/terra-desk`. Adjust the working directory, service account, HOME, domain, provider settings and service list for your own deployment. The service must have the same home and Compose settings as your live installation. Store secrets outside Git.

## Before enabling the timers

Install GnuPG, OpenSSL, GNU coreutils, util-linux, Bash, curl and Docker Compose. Check free space on the host and in /dev/shm. The rehearsal uses a disposable PostgreSQL container with a 384 MiB temporary data directory and a 768 MiB memory limit. Size these for your database. The verification step also needs room for the uncompressed encrypted records and keys. If the check fails, investigate before relying on the archive.

As the live operator, provision private directories and a random credential once. Keep a separate secure recovery copy of the credential away from the VPS and backup storage. Never paste it into an issue or support request.

```sh
install -d -m 700 /etc/terra-desk-ops /var/backups/terra-desk
(umask 077; set -C; openssl rand -hex 32 > /etc/terra-desk-ops/passphrase)
```

Stop if any command fails. Never overwrite an existing credential. The live configuration directory must contain regular files and directories only. From the private checkout, check the units and run the first backup manually before enabling the timers.

```sh
bash scripts/live.sh scheduled-backup
bash scripts/live.sh monitor
systemd-analyze verify infra/systemd/terra-desk-*.service infra/systemd/terra-desk-*.timer
install -m 644 infra/systemd/terra-desk-* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now terra-desk-backup.timer terra-desk-monitor.timer
systemctl list-timers 'terra-desk-*'
```

## What gets checked

Open [System Health](SYSTEM_HEALTH.md) from Settings. The live API uses a read-only status directory. See the guide to confirm a verified off-server copy.

The backup runs at 02:30 UTC. The job dumps PostgreSQL and its roles and archives the key volumes and private Desk configuration. It encrypts the archive with GnuPG and restores it into an isolated temporary database with no published ports. It checks record counts, role logins, owner and authenticator data, encrypted enquiries, settings and any guided setup profiles, and verifies the configuration archive. No delivery workers run in the restore. The latest pointer only advances after successful verification. After a successful run, verified directories older than 14 days are removed. Failed runs can leave unverified encrypted files for investigation.

Copy the verified directory named in `/var/backups/terra-desk/latest` to separate storage and check its `verified.sha256` there. Keep the exact source revision and your host or proxy settings separately. This automated rehearsal does not cover loss of an entire server or external providers.

Every five minutes the monitor checks all six services, the HTTPS database health response, available disk space (5 GiB minimum) and backup freshness (under 30 hours) and checksum. Read `/var/backups/terra-desk/status` and the service journal. Alert externally if a timer stops, a service fails, the status file is stale or the host is unreachable. These units do not contact a notification provider.

## Recovery procedure

Use a separate, private recovery machine. Start with the matching checkout, images, verified archive and the correct credential. Check the SHA-256 against your independently recorded copy. Decrypt to a private, sufficiently sized memory-backed workspace with GnuPG using the interactive passphrase prompt. The archive contains a manifest, roles.sql, database.dump, keys.tar and private.tar. Handle the extracted files as secrets.

Follow the order in [the rehearsal](../scripts/vps-recovery.sh). Restore the roles and database to an empty isolated PostgreSQL instance and provision fresh named volumes with the matching key files. Restore private.tar in a separate private directory, preserving permissions. Confirm file ownership, migrations, credentials and decryption before admitting traffic. Revoke inherited sessions and review recovery credentials. Keep public routes, callbacks and delivery workers disabled until the original instance is stopped and authorised tests have passed. Never overwrite the sole surviving installation.
