-- A single fixed test, isolated from all enquiry and sample queues.
CREATE TABLE delivery_check(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 id uuid NOT NULL UNIQUE, digest text NOT NULL, preview bytea NOT NULL,
 state text NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','approved','sending','accepted','unknown','rejected')),
 approved timestamptz, actor text, started timestamptz, finished timestamptz, smtp_code integer,
 CHECK(state='ready' OR (actor IS NOT NULL AND approved IS NOT NULL))
);
GRANT SELECT,INSERT,UPDATE(state,actor,approved) ON delivery_check TO api;
GRANT SELECT(id,state,digest,approved),UPDATE(state,started,finished,smtp_code) ON delivery_check TO dispatcher;
