# Security

Report security concerns privately to [Terra Connect](mailto:hello@terraconnect.co.uk). Include the affected commit, platform and a minimal reproduction using fictional data. Do not attach production dumps, connection files, access codes, keys, chat logs or customer data.

Keep Docker volumes and credentials private. Use HTTPS and the owner login with TOTP for remote access. Do not expose the local code-based sign-in directly to the internet. Check that your proxy replaces untrusted forwarding headers. Limit operator access and protect recovery material separately from the server.

If you suspect a credential was exposed, revoke it at the provider, replace it locally and review access and delivery logs. A fresh database alone does not revoke credentials.
