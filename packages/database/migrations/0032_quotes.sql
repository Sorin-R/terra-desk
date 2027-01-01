CREATE TABLE quote_versions (
 business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 status text NOT NULL CHECK(status IN ('Draft','Approved','Superseded','Withdrawn','Accepted','Declined')),
 current_version boolean NOT NULL DEFAULT true, created timestamptz NOT NULL DEFAULT now(),
 approved timestamptz, decided timestamptz, expires timestamptz NOT NULL,
 source_id uuid, token_hash text UNIQUE, payload bytea NOT NULL,
 PRIMARY KEY(business,id,version)
);
CREATE UNIQUE INDEX current_quote ON quote_versions(business,id) WHERE current_version;
CREATE UNIQUE INDEX active_quote_source ON quote_versions(business,source_id) WHERE current_version AND status IN ('Approved','Accepted');
CREATE INDEX quote_created ON quote_versions(business,created DESC);
GRANT SELECT,INSERT,UPDATE ON quote_versions TO api;
