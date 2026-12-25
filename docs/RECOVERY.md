# Recover your Terra Desk password

This option is available to the installation owner on the HTTPS email-and-password sign-in page. Set it up while you can still sign in. It keeps your existing authenticator. No email provider is required.

## Save a recovery code

1. Sign in and open **Account → Password recovery**.
2. Enter the owner email address and current password. Wait for a fresh six-digit code in your authenticator app if you just signed in.
3. Enter the authenticator code and choose **Generate code**.
4. Save the entire recovery code in a secure place separate from the authenticator, then select **Done**. Terra Desk displays the code once. Anyone who helps you administer your server should never need to see this code.

Only the latest code works. Generate another if a code was exposed or you did not finish saving it. Generating a code leaves your password, authenticator and existing sessions unchanged.

## Reset a forgotten password

1. Open your own HTTPS sign-in page and choose **Forgot password?**.
2. Enter your owner email address, the saved recovery code and a new, unique password of 15 to 256 characters. Confirm the new password.
3. Enter a fresh six-digit authenticator code and choose **Change password**.
4. Sign in again with the new password and the next code from the same authenticator. Open **Account → Password recovery** and save another recovery code.

A successful reset invalidates the saved code, active sessions and terminal access codes. It does not sign you in automatically. Requests are rate limited. If a code fails, check the owner email address and your device clock, then wait for the next authenticator code before trying again.

## If you cannot use the recovery form

- **Local or tunnel access** uses temporary access codes. Follow the [installation instructions](../README.md) for your setup.
- **Read-only VPS preparation** pauses recovery. Ask the server administrator to complete preparation or resume the trial.
- **Lost authenticator, owner email or recovery code** requires help from the server administrator if you cannot sign in. An administrator can use the matching server-side owner reset procedure in a private terminal. The VPS trial uses `bash scripts/vps.sh reset-owner`. The live deployment scripts use `bash scripts/live.sh reset-owner`. These procedures replace the owner login and authenticator and revoke the previous sessions. Confirm the target installation before proceeding.

## Backups

The encrypted owner record contains a digest of the saved code. The original recovery code cannot be retrieved from the dashboard. Restoring an older backup restores the credentials from that point in time and may make an old code valid again. After a restore, secure the owner account before allowing public access, revoke old sessions and generate a fresh recovery code. See the [VPS guide](VPS.md) for recovery checks.
