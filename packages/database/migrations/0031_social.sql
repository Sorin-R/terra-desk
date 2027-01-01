CREATE TABLE social_policy (
 business text PRIMARY KEY REFERENCES businesses ON DELETE CASCADE, revision int NOT NULL, payload bytea NOT NULL
);
CREATE TABLE social_posts (
 id uuid PRIMARY KEY, business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 network text NOT NULL, account text NOT NULL, post text NOT NULL, payload bytea NOT NULL, token bytea,
 checked timestamptz, failed boolean NOT NULL DEFAULT false, lease uuid, due timestamptz NOT NULL DEFAULT now(),
 UNIQUE(network,account,post), UNIQUE(business,id)
);
CREATE TABLE social_wake (
 network text, account text, requested timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(network,account)
);
CREATE TABLE social_entries (
 id uuid PRIMARY KEY, business text NOT NULL, source uuid NOT NULL, remote text NOT NULL,
 recorded timestamptz NOT NULL, revision int NOT NULL, signature text NOT NULL, payload bytea NOT NULL,
 qualified boolean NOT NULL, purchase uuid, provisional boolean NOT NULL DEFAULT false,
 alerted boolean NOT NULL DEFAULT false, alert_issue boolean NOT NULL DEFAULT false,
 FOREIGN KEY(business,source) REFERENCES social_posts(business,id) ON DELETE CASCADE,
 FOREIGN KEY(business,purchase) REFERENCES purchases(business,id), UNIQUE(source,remote)
);
CREATE INDEX social_business ON social_entries(business,recorded DESC);
CREATE TABLE social_outbox (
 entry uuid REFERENCES social_entries ON DELETE CASCADE, mode text, state text NOT NULL,
 payload bytea NOT NULL, PRIMARY KEY(entry,mode)
);
GRANT SELECT,INSERT,UPDATE ON social_policy,social_posts,social_entries,social_outbox TO api;
GRANT SELECT,DELETE ON social_wake TO api;
GRANT SELECT(network,account), INSERT, UPDATE(requested) ON social_wake TO meta;
