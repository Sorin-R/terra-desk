# System Health

Open **Settings → System Health** after signing in, or use `/#health` on your own Desk address. Anyone with owner access can see installation-wide status. Email and WhatsApp refer to the selected business. The page refreshes once a minute while open. **Refresh** reads the latest observations immediately. It never starts backup jobs or sends test messages.

## Reading the checks

- **Application and database** show a successful signed-in request and database query. A failed refresh hides earlier readings and offers a retry. If the whole server is unavailable, rely on your independent monitor.
- **Email collection** uses recent mailbox checks. A reader that stops reporting for more than two minutes is overdue. Check the mailbox settings and reader before assuming a quiet inbox is empty.
- **WhatsApp** distinguishes a verified callback, recorded activity, missing configuration and errors. Recorded activity is historical. Confirm outbound delivery using an authorised test account. A healthy service alone cannot prove provider delivery.
- **Backup and storage** shows the latest verified encrypted archive and free space on the backup volume. An archive fails the check at 30 hours, on an invalid checksum or on missing verification. The monitor warns at 5 GiB free or less.
- **Off-server copy** needs a separate receipt for that same archive. Unconfirmed can mean the copy is pending or the destination has no receipt integration. Confirmation records a successful check at a point in time. Periodically restore from the destination too.
- **Software updates** uses the existing opt-in GitHub check. Leave automatic checking off to avoid scheduled browser requests. Checking never installs a release.

Trial and preparation workspaces keep their channels paused. Server-only fields say **Not reported** until a monitored live deployment supplies them. A missing report, an unreadable file or a snapshot 15 minutes old or more never gives a green server result.

## Connect a live monitor

Follow the [operations guide](OPERATIONS.md). Update the live scripts and Compose overlay together. Recreate the API with its existing data and credentials to add the read-only status directory. Run `bash scripts/live.sh monitor` as the operator and check the timer. The monitor replaces a small status file atomically. Only time, disk space and fixed service fault names go to that file. Keep the Docker socket, archive directory and passphrase out of the API container.

The remote copy client can confirm an archive after downloading it, verifying its expected SHA-256 digest and storing the copy durably. From the destination machine, pipe the locally computed digest to the operator command over your trusted SSH connection. Use your own archive filename, host and checkout. The example assumes a Linux copy client.

```sh
set -o pipefail
sha256sum -- "/path/to/verified-copy.tar.gpg" | cut -d' ' -f1 | ssh your-operator@your-server 'cd /opt/terra-desk && bash scripts/live.sh confirm-copy'
```

The operator command checks the digest against the current verified archive. It refuses a mismatch and records only the matching backup identity in the private backup directory. The next monitoring cycle picks up the receipt. Never generate the acknowledgement from the server's own archive. No address, account ID, message, file path or checksum is included in the dashboard response.
