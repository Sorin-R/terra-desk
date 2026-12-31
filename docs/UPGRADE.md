# Upgrade Terra Desk from v0.4.0 to v0.5.0

This upgrade requires operator review. Migration 0026 adds Upwork routing and migration 0027 adds billing data. If you run an older version, follow the [previous upgrade guide](https://github.com/Sorin-R/terra-desk/blob/v0.4.0/docs/UPGRADE.md) first. Schedule a maintenance window and prepare a rollback.

## Before you begin

1. Use the same machine and operating-system account. Open the existing checkout. Run `git status --short`, `git rev-parse HEAD` and `docker compose ls -a`. Record the old commit and the exact project name. Keep local changes and private settings safe. If you have customised the code, review and merge the changes in a private copy.
2. Back up the database, roles, all key volumes and any separate configuration, including your connection directory. Keep a verified encrypted copy off the machine and the passphrase separately. For a VPS with an HTTPS trial owner, follow the [backup rehearsal](VPS.md#rehearse-recovery-after-publishing). For local Docker, take a consistent snapshot of the stopped trial volumes with your Docker host's backup tools. Do not delete volumes, use `down -v` or start another project to upgrade.
3. Check you can restore the previous version privately. Keep the old image or build it from the recorded commit. Allow any in-progress deliveries to finish before switching.

## Local trial

These examples use `terra-desk-local-trial`. If your original trial used `terra-desk-community-trial`, keep that exact name after `-p` throughout. Changing it points Docker at a different database.

From the original unmodified checkout, run each command separately. Stop if a command fails.

```sh
git fetch origin tag v0.5.0
git switch --detach v0.5.0
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml up -d --build --wait api worker qualifier dispatcher intake
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml exec -T api node --import tsx apps/api/issue.ts
```

Open [the local dashboard](http://127.0.0.1:14320/), enter the single-use code and verify the existing business, enquiry and sales records. Do not rerun the sample commands. If the inbox appears empty, check the project name and volume mounts before making changes.

## Linux VPS trial

Use the existing checkout, server account, domain configuration and project. For an unmodified trial use the same two Git commands, then run `bash scripts/vps.sh install` and `bash scripts/vps.sh status`. The installer checks for the fixed sample record. Check that your original owner login, authenticator and inbox still work. For an HTTPS owner, set up a [recovery code](RECOVERY.md) in advance and repeat the backup rehearsal.

## Live installations and rollback

Review the live Compose overlay and create the update directory under the operator’s private configuration folder. Follow the [managed update instructions](UPDATES.md) if you want server-side checks. Check [Stripe configuration](STRIPE.md) in Sandbox before using Live mode. Recreate the API to mount the read-only status directory. Run the monitor and check [System Health](SYSTEM_HEALTH.md). Off-server confirmation is optional and needs a receipt from the destination computer.

Keep live and trial projects separate. Review the [live checklist](VPS.md#5-plan-a-live-deployment), rebuild your own production image with your site-specific settings, test it in isolation and replace services only during a maintenance window. Run the migration from the rebuilt image using your original live Compose configuration before switching the API. Confirm [Guided setup](GUIDED_SETUP.md) loads for the intended business and repeat the recovery rehearsal after upgrading. Keep incoming callbacks and outbound delivery under control so two workers cannot process the same messages.

For a live rollback, disconnect newly enabled Stripe accounts before reverting the application. Keep the added tables and reconcile payments against Stripe. Never overwrite recent payments with a stale backup.

If a trial upgrade fails, switch the checkout back to the recorded previous commit and repeat the build with the same project and volumes. Verify the dashboard before reopening access. If data or keys have changed unexpectedly, keep services offline and recover the matching database and keys from your verified snapshot into a separate environment. Revoke restored sessions and replace recovery credentials before allowing sign-in. Never restore over the only surviving copy.
