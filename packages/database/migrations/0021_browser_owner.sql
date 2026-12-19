-- NULL preserves the existing access-code and optional TOTP login.
ALTER TABLE owner_mfa ADD COLUMN browser_login bytea;
