# Reports and maintenance

Terra Desk v0.6.0 · [All chapters](README.md) · [Previous](chapter-10.md) · [Next](chapter-12.md)

Review the business figures, then check the installation behind them.

Signed-in owner · Some server checks require monitoring

- [Open the messages report](#report)
- [Compare incoming channels](#period)
- [Compare business accounts](#accounts)
- [Check qualification accuracy](#quality)
- [Open System Health](#health)
- [Refresh a health check](#refresh)
- [Investigate a missing channel](#evidence)
- [Check storage before an upgrade](#storage)
- [Verify the encrypted backup](#backup)
- [Check the off-server copy](#copy)
- [Save a recovery code](#code)
- [Reset a forgotten password](#password)
- [Check for updates safely](#updates)

<a name="report"></a>

## 97. Open the messages report

1. Choose **View report** beside Messages received or open **Reports**.
2. Check the business before comparing totals with the inbox.

![Open the messages report · highlighted control](../../apps/dashboard/public/help/img/report.webp)

**You should see** The report breaks down incoming work by source.

**Good to know** The inbox cards show all retained messages. Reports can use a shorter period.

<a name="period"></a>

## 98. Compare incoming channels

1. In **Reports**, select a period above the chart.
2. Compare message counts and shares across the same period.

![Compare incoming channels · highlighted control](../../apps/dashboard/public/help/img/period.webp)

**You should see** The chart and totals change together.

**Good to know** A high volume of messages alone says little about buyer intent.

<a name="accounts"></a>

## 99. Compare business accounts

1. Scroll to **Performance by account**. Compare received messages, opportunities and wins.
2. Check each account label before changing a workflow.

![Compare business accounts · highlighted control](../../apps/dashboard/public/help/img/accounts.webp)

**You should see** The table shows the volume and recorded value for each account.

**Good to know** Use a consistent sales process before comparing results.

<a name="quality"></a>

## 100. Check qualification accuracy

1. Find **Enquiry quality**. Compare sales enquiries, review agreement and counts awaiting review.
2. Open the relevant inbox category and inspect a few mistakes. Refine one skill at a time.

![Check qualification accuracy · highlighted control](../../apps/dashboard/public/help/img/quality.webp)

**You should see** You can compare the assessment with the decisions you reviewed.

**Good to know** A small reviewed sample can give a misleading percentage.

<a name="health"></a>

## 101. Open System Health

1. Choose **Settings**, then **System Health**. Read the application, database, server and HTTPS results.
2. Check the monitor time before relying on the results.

![Open System Health · highlighted control](../../apps/dashboard/public/help/img/health.webp)

**You should see** The screen separates installation-wide checks from business-specific connections.

**Good to know** An unavailable monitor result does not prove the service has failed.

[system health notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/SYSTEM_HEALTH.md)

<a name="refresh"></a>

## 102. Refresh a health check

1. Select **Refresh** and check the time of the latest result.
2. If a service remains unavailable, record the affected component and ask the operator to inspect it.

![Refresh a health check · highlighted control](../../apps/dashboard/public/help/img/refresh.webp)

**You should see** Desk reads the latest health information.

**Good to know** Refresh does not run a backup or send a test message.

<a name="evidence"></a>

## 103. Investigate a missing channel

1. In System Health, find **Connections** for the correct business. Look for a recent successful read or a status such as **Awaiting evidence**.
2. Check the provider settings and send a controlled test from an account you own.

![Investigate a missing channel · highlighted control](../../apps/dashboard/public/help/img/evidence.webp)

**You should see** A new delivery helps confirm the route. Refresh the screen after processing.

**Good to know** Do not reconnect a working account solely because no message has arrived yet.

<a name="storage"></a>

## 104. Check storage before an upgrade

1. Under **Backup and storage**, read **Disk space**.
2. Ask the operator to check Docker capacity, the backup volume and space for a test restore.

![Check storage before an upgrade · highlighted control](../../apps/dashboard/public/help/img/storage.webp)

**You should see** The displayed free space refers to the monitored server volume.

**Good to know** Do not delete Docker volumes or encrypted keys to make room.

<a name="backup"></a>

## 105. Verify the encrypted backup

1. Review **Encrypted backup** and its time. Ask the operator to confirm a recent isolated restore and matching checksum.
2. Keep the database, roles, encryption keys and separate connection configuration together in the recovery plan.

![Verify the encrypted backup · highlighted control](../../apps/dashboard/public/help/img/backup.webp)

**You should see** A verified result indicates a successful monitored check at the displayed time.

**Good to know** The optional timer and restore jobs must be configured by your operator.

[operations notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/OPERATIONS.md)

<a name="copy"></a>

## 106. Check the off-server copy

1. Compare **Off-server copy** with the newest verified backup. Confirm that the receiving machine has acknowledged the archive.
2. Keep the passphrase separately. Rehearse restoration in isolation before changing the live installation.

![Check the off-server copy · highlighted control](../../apps/dashboard/public/help/img/copy.webp)

**You should see** Confirmed means the copy client reported the latest archive.

**Good to know** A backup stored only on the same server cannot cover loss of that server.

[operations notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/OPERATIONS.md)

<a name="code"></a>

## 107. Save a recovery code

1. While signed in on HTTPS, choose **Account**, then **Password recovery**. Enter the owner email, password and a fresh authenticator code.
2. Select **Generate code**. Save the full recovery code securely away from the authenticator and choose **Done**.

![Save a recovery code · highlighted control](../../apps/dashboard/public/help/img/code.webp)

**You should see** Desk displays the code once. Only the latest recovery code works.

**Good to know** Never share it with support. Generating a new one replaces the previous code.

[recovery notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/RECOVERY.md)

<a name="password"></a>

## 108. Reset a forgotten password

1. On your own HTTPS sign-in screen, choose **Forgot password?**. Enter the owner email, saved recovery code and a new password of 15 to 256 characters twice.
2. Enter a fresh authenticator code and choose **Change password**. Sign in with the next code and follow [Save a recovery code](chapter-11.md#code) again.

![Reset a forgotten password · highlighted control](../../apps/dashboard/public/help/img/password.webp)

**You should see** The old sessions and recovery code are invalidated. You keep the same authenticator.

**Good to know** Without a recovery code or authenticator, use the operator recovery procedure in the recovery guide.

[recovery notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/RECOVERY.md)

<a name="updates"></a>

## 109. Check for updates safely

1. Open **Settings** and select **Check for updates**. On a managed server, Desk checks GitHub weekly even when closed. Other installations can enable weekly checks in the browser.
2. Read the release notes. Choose **Remind me later** for a week or **Install update** on a managed server. Save your work and confirm the version before restarting.

![Check for updates safely · highlighted control](../../apps/dashboard/public/help/img/updates.webp)

**You should see** A newer stable release prompts for approval. The server checks the release again and verifies a fresh backup before switching versions.

**Good to know** An older build may show Check GitHub for updates. Changes to dependencies, infrastructure or database schema need operator review. A failed health check triggers rollback.

[updates notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/UPDATES.md)

---

[All chapters](README.md) · [Previous](chapter-10.md) · [Next](chapter-12.md)
