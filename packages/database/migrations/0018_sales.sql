-- Dashboard-only state. No queue, reply or dispatch privileges.
CREATE TABLE sales_deals (
 id uuid PRIMARY KEY REFERENCES shadow_enquiries ON DELETE CASCADE,
 revision integer NOT NULL DEFAULT 1,
 payload bytea NOT NULL,
 updated timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sales_contacts (
 id uuid PRIMARY KEY REFERENCES shadow_enquiries ON DELETE CASCADE,
 customer text NOT NULL
);
CREATE INDEX sales_identity ON sales_contacts(customer);
CREATE TABLE sales_requests (
 id uuid PRIMARY KEY,
 enquiry uuid NOT NULL REFERENCES shadow_enquiries ON DELETE CASCADE,
 generated timestamptz NOT NULL DEFAULT now(),
 kind text NOT NULL CHECK(kind IN ('reply','estimate','quote','followup')),
 estimate bytea, tokens int NOT NULL, cost numeric, context_count int NOT NULL
);
CREATE INDEX sales_last_quote ON sales_requests(enquiry,generated DESC) WHERE estimate IS NOT NULL;
GRANT SELECT,INSERT,UPDATE ON sales_deals TO api;
GRANT SELECT,INSERT ON sales_contacts,sales_requests TO api;
