CREATE TABLE phone_routes (
 business text PRIMARY KEY REFERENCES businesses ON DELETE CASCADE,
 route uuid UNIQUE NOT NULL,
 expires timestamptz NOT NULL,
 payload bytea NOT NULL
);
CREATE TABLE phone_calls (
 business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 id uuid PRIMARY KEY,
 lookup text UNIQUE NOT NULL,
 created timestamptz NOT NULL DEFAULT clock_timestamp(),
 step text NOT NULL,
 payload bytea,
 due timestamptz
);
CREATE INDEX phone_history ON phone_calls(business,created);
GRANT SELECT, INSERT, UPDATE, DELETE ON phone_routes, phone_calls TO api;
