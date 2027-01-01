CREATE TABLE client_portals (
 business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 id uuid PRIMARY KEY, person uuid NOT NULL, lookup text UNIQUE, pass text,
 expires timestamptz NOT NULL, version integer NOT NULL DEFAULT 1, payload bytea NOT NULL,
 FOREIGN KEY(business,person) REFERENCES people(business,id), UNIQUE(business,person)
);
CREATE TABLE support_sources (
 business text NOT NULL REFERENCES businesses ON DELETE CASCADE, id uuid PRIMARY KEY,
 approved boolean NOT NULL DEFAULT false, expires timestamptz NOT NULL, payload bytea NOT NULL
);
CREATE INDEX support_library ON support_sources(business,approved,expires);
CREATE TABLE support_cases (
 business text NOT NULL REFERENCES businesses ON DELETE CASCADE, id uuid PRIMARY KEY,
 thread text NOT NULL, version integer NOT NULL DEFAULT 1, updated timestamptz NOT NULL DEFAULT now(),
 payload bytea NOT NULL
);
CREATE INDEX support_thread ON support_cases(business,thread,updated DESC);
CREATE TABLE customer_bots (
 business text PRIMARY KEY REFERENCES businesses ON DELETE CASCADE,
 id uuid UNIQUE NOT NULL, bot_id text UNIQUE NOT NULL, name text NOT NULL, token bytea NOT NULL,
 cursor_id bigint NOT NULL DEFAULT 0, lease timestamptz, issue boolean NOT NULL DEFAULT false
);
-- A bot identity cannot be both a staff assistant and a customer inbox.
-- Both registration paths also lock on this identity before inserting.
CREATE TABLE support_receipts (
 business text NOT NULL REFERENCES businesses ON DELETE CASCADE, origin text NOT NULL,
 event text NOT NULL, ticket uuid NOT NULL REFERENCES support_cases ON DELETE CASCADE,
 PRIMARY KEY(business,origin,event)
);
GRANT SELECT,INSERT,UPDATE ON client_portals,support_sources,support_cases TO api;
GRANT SELECT,INSERT ON support_receipts TO api;
GRANT SELECT,INSERT,UPDATE,DELETE ON customer_bots TO api;
