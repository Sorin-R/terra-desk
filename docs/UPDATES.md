# Check for updates

**v0.5.0 → v0.6.0 requires an operator.** The release prompt detects newer stable tags. This upgrade includes ten database migrations and a dependency change. The worker blocks installation of those changes. Use the [manual upgrade guide](UPGRADE.md) and verify an encrypted restore before switching.

Choose **Settings → Check for updates** or open **System Health**. The source version can be newer than GitHub’s latest published release. A lower version never offers an install. Open the [interactive guide](https://terraconnect.co.uk/terra-desk/guide/#updates) for screenshots.

## Owner controls

The optional server worker checks the official GitHub repository once every seven days, even when the browser is closed. A manual check resets that interval. The worker wakes locally every 30 seconds to pick up approved requests. GitHub outages retry after six hours. A check sends no messages, credentials or customer records. The first check retrieves the stable release and its commit. Repository requests reveal the caller’s IP address to GitHub.

On a newer release, read the notes. **Remind me later** hides the prompt in the current browser for seven days. **Review** in Settings reopens it. **Install update** asks for explicit confirmation of the displayed version. Save your work before approving a restart. Reload the dashboard after a successful switch. Browser-only installations can opt into weekly checks while Desk is open and use the operator upgrade procedure.

## Set up a managed Linux installation

Use the current source on a dedicated Linux installation with owner sign-in, Git, Python 3.10+, systemd, Docker and the verified backup and monitor services in [Operations](OPERATIONS.md). The web container receives only a status file and a queue, never the Docker socket. Review the service paths and change them to match the installation. Use the operator’s private configuration directory. The following example assumes a root-managed installation at /opt/terra-desk. Install only the example units that match your host.

1. Start with a clean working tree. Keep a verified backup and record the full public commit corresponding to the installed source. Use a separate clone for private business configuration.
2. Create the updates directory and its queue. Set the upstream file to the reviewed 40-character public source commit. On an unmodified public checkout this is the current Git commit. For a private fork record the matching public commit separately.
3. Rebuild the application with the updated live Compose mount. Verify that the host queue owner matches the mapped container user (normally 1000). Configure the two systemd units and start the timer.

~~~sh
cd /opt/terra-desk
dir="$HOME/.config/terra-desk-community/updates"
install -d -m 0755 "$dir"
install -d -m 0700 -o 1000 -g 1000 "$dir/queue"
git rev-parse HEAD > "$dir/upstream"
install -m 0644 scripts/terra-desk-updates.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now terra-desk-updates.timer
systemctl start terra-desk-updates.service
~~~

## Installation and recovery

After confirmation, the worker rechecks the tag, repository, release and SHA. It prepares an isolated worktree with the compatible application changes, keeping deployment settings intact. It rejects conflicting patches, changed dependencies, migrations and infrastructure changes. These require manual review. The installer builds and smoke-tests the image, verifies a fresh encrypted backup and checks pending deliveries before switching. The database stays running. On startup or health failure the previous image and source are restored and checked. Keep another copy of the backup off the server.

If installation stops, inspect the systemd service journal on the server, the working tree, disk space, backup receipt and System Health. Resolve the cause before checking again. After an interrupted deployment, verify the active commit and container images manually. Never replace the live database with an older copy simply to undo application code.
