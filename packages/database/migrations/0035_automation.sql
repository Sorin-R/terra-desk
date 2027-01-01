CREATE TABLE automation_settings (
 business text PRIMARY KEY REFERENCES businesses ON DELETE CASCADE,
 revision integer NOT NULL DEFAULT 1, enabled boolean NOT NULL,
 last_check timestamptz, issue boolean NOT NULL DEFAULT false, payload bytea NOT NULL
);
CREATE TABLE automation_runs (
 business text REFERENCES businesses ON DELETE CASCADE, id uuid NOT NULL,
 source text NOT NULL, state text NOT NULL CHECK(state IN ('Waiting','Created','Stopped')),
 created timestamptz NOT NULL DEFAULT now(), payload bytea NOT NULL,
 PRIMARY KEY(business,id), UNIQUE(business,source)
);
CREATE INDEX automation_recent ON automation_runs(business,created DESC);
CREATE TABLE feedback_requests (
 business text REFERENCES businesses ON DELETE CASCADE, id uuid NOT NULL,
 person uuid NOT NULL, job uuid NOT NULL, portal uuid NOT NULL, ticket uuid REFERENCES support_cases(id), payload bytea NOT NULL,
 PRIMARY KEY(business,id), UNIQUE(business,job),
 FOREIGN KEY (business,job) REFERENCES field_jobs, FOREIGN KEY (business,person) REFERENCES people
);
CREATE TABLE feedback_optouts (
 business text, person uuid, PRIMARY KEY(business,person),
 FOREIGN KEY (business,person) REFERENCES people ON DELETE CASCADE
);
GRANT SELECT,INSERT,UPDATE ON automation_settings,automation_runs,feedback_requests TO api;
GRANT SELECT,INSERT ON feedback_optouts TO api;
