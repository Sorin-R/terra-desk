# Upgrade Terra Desk from v0.5.0 to v0.6.0

Use a maintenance window. The weekly checker can detect v0.6.0 once published, but its installation worker refuses database and dependency changes. Start from v0.5.0. For older installations follow the [previous upgrade guide](https://github.com/Sorin-R/terra-desk/blob/v0.5.0/docs/UPGRADE.md) first.

Migrations 0028–0037 add people, daily work, the shared inbox, social posts, quotes, visits, support, automation, commerce and the telephone pilot. Keep integrations paused until you have checked the data. Do not enrol a replacement owner or change the authenticator.

## Before you begin

1. Use the same machine and operating-system account. Open the existing checkout. Run `git status --short`, `git rev-parse HEAD` and `docker compose ls -a`. Record the old commit and the exact project name. Keep local changes and private settings safe. If you have customised the code, review and merge the changes in a private copy.
2. Back up the database, roles, all key volumes and any separate configuration, including your connection directory. Keep a verified encrypted copy off the machine and the passphrase separately. For a VPS with an HTTPS trial owner, follow the [backup rehearsal](VPS.md#rehearse-recovery-after-publishing). For local Docker, take a consistent snapshot of the stopped trial volumes with your Docker host's backup tools. Do not delete volumes, use `down -v` or start another project to upgrade.
3. Check you can restore the previous version privately. Keep the old image or build it from the recorded commit. Allow any in-progress deliveries to finish before switching.

## Local trial

These examples use `terra-desk-local-trial`. If your original trial used `terra-desk-community-trial`, keep that exact name after `-p` throughout. Changing it points Docker at a different database.

After the tag is published, from the original unmodified checkout, run each command separately. Stop if a command fails.

```sh
git fetch origin tag v0.6.0
git switch --detach v0.6.0
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml up -d --build --wait api worker qualifier dispatcher intake
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml exec -T api node --import tsx apps/api/issue.ts
```

Open [the local dashboard](http://127.0.0.1:14320/), enter the single-use code and verify the existing business, enquiry and sales records. Do not rerun the sample commands. If the inbox appears empty, check the project name and volume mounts before making changes.

## Linux VPS trial

Use the existing checkout, server account, domain configuration and project. For an unmodified trial use the same two Git commands, then run `bash scripts/vps.sh install` and `bash scripts/vps.sh status`. The installer checks for the fixed sample record. Check that your original owner login, authenticator and inbox still work. For an HTTPS owner, set up a [recovery code](RECOVERY.md) in advance and repeat the backup rehearsal.

## Live installations and rollback

Review the live Compose overlay and create the update directory under the operator’s private configuration folder. Follow the [managed update instructions](UPDATES.md) if you want server-side checks. Check [Stripe configuration](STRIPE.md) in Sandbox before using Live mode. Recreate the API to mount the read-only status directory. Run the monitor and check [System Health](SYSTEM_HEALTH.md). Off-server confirmation is optional and needs a receipt from the destination computer.

Keep live and trial projects separate. Review the [live checklist](VPS.md#5-plan-a-live-deployment), rebuild your own production image with your site-specific settings, test it in isolation and replace services only during a maintenance window. Run the migration from the rebuilt image using your original live Compose configuration before switching the API. Confirm [Guided setup](GUIDED_SETUP.md) loads for the intended business and repeat the recovery rehearsal after upgrading. Keep incoming callbacks and outbound delivery under control so two workers cannot process the same messages.

## Acceptance and rollback

1. Confirm the original owner password and authenticator work. Check each business, an existing enquiry, contact details, the setup card and an earlier invoice. Compare dated payments, refunds and event counts against the pre-upgrade snapshot. Check the migration log for completion through 0037.
2. Verify a signed-out browser cannot open the dashboard data. Check each staff role with a separate session. Test a fictional support request, private notes and a restricted portal. Confirm no extra jobs or repeated sends appear. Leave provider tokens, telephone testing and new automations disabled until reviewed.
3. Take another encrypted backup and rehearse recovery separately. Enable one integration at a time and confirm its queue and event IDs before resuming normal processing.
4. If migration fails, keep traffic paused. Preserve the failed database and logs. Restore the pre-upgrade database, roles, matching keys and private settings to a separate environment and run the recorded v0.5.0 image against that copy. Do not run old code against migrated tables or overwrite the only copy.
5. If writes have resumed, reconcile intervening invoices, refunds, messages, consent changes, queued actions and provider events before switching back. Stop both sets of workers during reconciliation. Revoke restored sessions and rotate recovery credentials before reopening access. Verify sign-in, data and a single active worker set.
