-- A single external test reply. There is no automatic retry or reset.
CREATE TABLE pilot_reply (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 id uuid UNIQUE NOT NULL,
 enquiry uuid UNIQUE NOT NULL REFERENCES shadow_enquiries ON DELETE CASCADE,
 actor text NOT NULL DEFAULT 'Local owner',
 payload bytea NOT NULL, digest text NOT NULL,
 approved timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL DEFAULT 'approved' CHECK (state IN ('approved','sending','accepted','unknown','rejected','expired')),
 started timestamptz, finished timestamptz, smtp_code integer
);
GRANT SELECT ON pilot_reply TO api,dispatcher;
GRANT INSERT(id,enquiry,payload,digest) ON pilot_reply TO api;
GRANT UPDATE(state,started,finished,smtp_code) ON pilot_reply TO dispatcher;
