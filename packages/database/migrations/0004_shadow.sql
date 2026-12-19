-- Real mail never enters cases, pg-boss capture, the sample CRM or the mail outbox.
CREATE TABLE shadow_watch(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 status text NOT NULL, scope text NOT NULL, folder text NOT NULL,
 checked timestamptz NOT NULL DEFAULT now(), last_ok timestamptz
);
CREATE TABLE shadow_positions(
 folder text NOT NULL, scope text NOT NULL, validity text NOT NULL,
 baseline bigint NOT NULL, through_uid bigint NOT NULL,
 started timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(folder,scope)
);
CREATE TABLE shadow_enquiries(
 id uuid PRIMARY KEY, fingerprint text UNIQUE NOT NULL,
 folder text NOT NULL, validity text NOT NULL, uid bigint NOT NULL,
 received timestamptz NOT NULL, due timestamptz NOT NULL, captured timestamptz DEFAULT now(),
 eligible boolean NOT NULL, payload bytea NOT NULL,
 UNIQUE(folder,validity,uid)
);
CREATE TABLE shadow_reviews(
 id uuid PRIMARY KEY, enquiry uuid NOT NULL REFERENCES shadow_enquiries ON DELETE CASCADE,
 action text NOT NULL CHECK(action IN ('checked','corrected','manual')),
 actor text NOT NULL DEFAULT 'Local owner', recorded timestamptz NOT NULL DEFAULT now(), payload bytea NOT NULL
);
CREATE UNIQUE INDEX shadow_manual ON shadow_reviews(enquiry) WHERE action='manual';
GRANT USAGE ON SCHEMA public TO shadow;
GRANT SELECT,INSERT,UPDATE ON shadow_watch,shadow_positions TO shadow;
GRANT SELECT,INSERT,DELETE ON shadow_enquiries TO shadow;
GRANT SELECT ON shadow_watch,shadow_positions,shadow_enquiries TO api;
GRANT SELECT,INSERT ON shadow_reviews TO api;
