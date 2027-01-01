CREATE TABLE visit_calendars (
 business text REFERENCES businesses ON DELETE CASCADE, person text NOT NULL,
 payload bytea NOT NULL, PRIMARY KEY(business,person)
);
CREATE TABLE visits (
 id uuid PRIMARY KEY, business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 person text NOT NULL, token_hash text UNIQUE NOT NULL,
 version integer NOT NULL DEFAULT 1, state text NOT NULL DEFAULT 'Invited' CHECK(state IN ('Invited','Booked','Waiting','Cancelled')),
 begins timestamptz, held_from timestamptz, held_until timestamptz, payload bytea NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), CHECK(state<>'Booked' OR (begins IS NOT NULL AND held_from<=begins AND held_until>begins))
);
CREATE INDEX held_visits ON visits(person,held_until) WHERE state='Booked';
CREATE INDEX business_visits ON visits(business,created DESC);
CREATE TABLE visit_notices (
 visit uuid REFERENCES visits ON DELETE CASCADE, kind text CHECK(kind IN ('Confirmation','Reminder')),
 due timestamptz NOT NULL, PRIMARY KEY(visit,kind)
);
CREATE INDEX due_visit_notices ON visit_notices(due);
CREATE TABLE job_sites (
 business text REFERENCES businesses ON DELETE CASCADE, id uuid, payload bytea NOT NULL, version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(business,id)
);
CREATE TABLE field_jobs (
 business text REFERENCES businesses ON DELETE CASCADE, id uuid, origin uuid, site uuid,
 member text NOT NULL DEFAULT 'owner', payload bytea NOT NULL, version integer NOT NULL DEFAULT 1,
 created timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(business,id), UNIQUE(business,origin),
 FOREIGN KEY(business,site) REFERENCES job_sites
);
CREATE TABLE job_files (
 business text, job uuid, id uuid, expires timestamptz NOT NULL, info bytea NOT NULL, payload bytea NOT NULL,
 PRIMARY KEY(business,id), FOREIGN KEY(business,job) REFERENCES field_jobs ON DELETE CASCADE
);
CREATE INDEX job_evidence ON job_files(business,job);
GRANT SELECT,INSERT,UPDATE,DELETE ON visit_calendars,visit_notices,job_files TO api;
GRANT SELECT,INSERT,UPDATE ON visits,job_sites,field_jobs TO api;
