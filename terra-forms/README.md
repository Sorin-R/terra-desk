# Terra Desk form connections

Use [Terra Forms](https://forms.terraconnect.co.uk/) to design and install forms. The authenticated Desk page at `/forms/` manages receivers. It never sends account data or private keys to the generator.

## New website

1. Select the business in Desk and open Forms. Connect its active mailbox.
2. Choose Desk delivery in the standalone generator and export the project JSON.
3. Choose that JSON under **Connect a new project** in Desk. Each import creates a new private receiver, even if the project ID matches an existing form.
4. Save the URL and one-time key in the server installation wizard. Keep the key out of browser code. For dual delivery the installed package sends the email copy.
5. Test with a unique address and verify the recipient in Desk before replying. If the set of fields changes, create and test a new receiver before switching over and revoking the old key.

## Existing installations

The new API reads existing published contracts directly. Business links, URL, origin checks, publication version, access checks, notification preferences and submission IDs remain unchanged. No database rewrite or additional form server is required. The two compatibility scripts are still served at their original paths.

**Receiver JSON** exports the receiving fields and appearance. It does not include private keys, submissions, advanced installation settings or custom website field mappings. Keep the original project. For an existing connected site, avoid adding a second submission handler.

## Rollout

Back up code, credentials and database, then restore a copy on a private test network. Exercise both public and authenticated requests, retries, reply routing and notifications in isolation. Switch the API only after these pass. Keep the prior API image and its legacy renderer available for rollback. Roll back the API and renderer together without replacing a live database that may have received new enquiries.
