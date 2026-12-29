-- Only the signed-in Desk API needs access. The secret and customer-facing data are sealed.
CREATE TABLE billing_profiles (
 id uuid PRIMARY KEY,
 business text NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
 mode text NOT NULL CHECK (mode IN ('sandbox','live')),
 account text NOT NULL,
 credentials bytea,
 checked timestamptz,
 last_event timestamptz,
 UNIQUE (business,mode),
 UNIQUE (mode,account)
);
CREATE TABLE billing_records (
 profile uuid NOT NULL REFERENCES billing_profiles(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('client','project','invoice')),
 payload bytea NOT NULL,
 external_id text,
 checked timestamptz,
 created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(profile,id),
 UNIQUE(profile,external_id)
);
CREATE INDEX billing_refresh ON billing_records(profile,checked) WHERE kind='invoice';
CREATE TABLE billing_events (
 profile uuid NOT NULL REFERENCES billing_profiles(id) ON DELETE CASCADE,
 event text NOT NULL,
 reference text NOT NULL,
 received timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(profile,event)
);
GRANT SELECT, INSERT, UPDATE ON billing_profiles,billing_records TO api;
GRANT SELECT, INSERT, DELETE ON billing_events TO api;
