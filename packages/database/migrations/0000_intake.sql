CREATE TABLE inbox_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace text NOT NULL DEFAULT 'terra' CHECK(workspace='terra'),
 source text NOT NULL CHECK(source IN ('form','imap')),
 source_key text NOT NULL, digest text NOT NULL,
 received timestamptz NOT NULL DEFAULT now(), payload bytea NOT NULL,
 UNIQUE(workspace,source,source_key)
);
CREATE TABLE cases(
 id uuid PRIMARY KEY REFERENCES inbox_events(id),
 due timestamptz NOT NULL, warning timestamptz NOT NULL,
 owner text NOT NULL DEFAULT 'Local owner', status text NOT NULL DEFAULT 'pending',
 created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE mailbox_cursors(folder text PRIMARY KEY, validity text NOT NULL, uid bigint NOT NULL);
CREATE TABLE heartbeats(service text PRIMARY KEY, checked timestamptz NOT NULL);
CREATE TABLE nonces(id text PRIMARY KEY, created timestamptz DEFAULT now());
CREATE TABLE access_codes(digest text PRIMARY KEY, expires timestamptz NOT NULL);
CREATE TABLE sessions(id uuid PRIMARY KEY, expires timestamptz NOT NULL);
CREATE TABLE owner_mfa(id boolean PRIMARY KEY CHECK(id), secret bytea NOT NULL, last_counter bigint NOT NULL);
REVOKE ALL ON SCHEMA public FROM public;
GRANT USAGE ON SCHEMA public TO api, intake, worker;
GRANT SELECT, INSERT ON inbox_events TO api, intake;
GRANT SELECT(id,received) ON inbox_events TO worker;
GRANT SELECT,INSERT ON cases TO worker;
GRANT SELECT ON cases,heartbeats TO api;
GRANT SELECT,INSERT,UPDATE ON mailbox_cursors TO intake;
GRANT SELECT,INSERT,UPDATE ON heartbeats TO intake,worker;
GRANT SELECT,INSERT,DELETE ON access_codes,sessions,nonces TO api;
GRANT SELECT,INSERT,UPDATE ON owner_mfa TO api;
