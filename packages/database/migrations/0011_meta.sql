ALTER TABLE shadow_enquiries DROP CONSTRAINT shadow_enquiries_channel_check,
 ADD CONSTRAINT shadow_enquiries_channel_check CHECK(channel IN ('email','quote','messenger','instagram')),
 ADD COLUMN conversation text;
CREATE INDEX inbox_thread ON shadow_enquiries(conversation,received DESC,captured DESC) WHERE conversation IS NOT NULL;
CREATE TABLE meta_watch(
 channel text PRIMARY KEY CHECK(channel IN ('messenger','instagram')),
 account_hash text, checked timestamptz NOT NULL DEFAULT now(),
 verified timestamptz, received timestamptz, issue text
);
CREATE TABLE meta_reply(
 id uuid PRIMARY KEY, enquiry uuid UNIQUE NOT NULL REFERENCES shadow_enquiries ON DELETE CASCADE,
 payload bytea NOT NULL, digest text NOT NULL, approved timestamptz NOT NULL DEFAULT now(),
 started timestamptz, finished timestamptz,
 state text NOT NULL DEFAULT 'approved' CHECK(state IN ('approved','sending','accepted','unknown','rejected','expired'))
);
CREATE VIEW inbox_delivery AS
 SELECT id,enquiry,state,finished FROM pilot_reply WHERE enquiry IS NOT NULL
 UNION ALL SELECT id,enquiry,state,finished FROM meta_reply;
GRANT USAGE ON SCHEMA public TO meta;
GRANT INSERT ON shadow_enquiries TO meta;
GRANT SELECT(id,conversation,received,captured,archived) ON shadow_enquiries TO meta;
GRANT SELECT,UPDATE,INSERT ON meta_watch TO meta;
GRANT SELECT ON meta_reply TO meta;
GRANT UPDATE(state,started,finished) ON meta_reply TO meta;
GRANT SELECT ON meta_watch,inbox_delivery TO api;
GRANT INSERT(id,enquiry,payload,digest) ON meta_reply TO api;
