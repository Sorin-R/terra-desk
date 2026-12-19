-- One durable qualification task per case, including Phase 1A records.
CREATE TABLE lead_reviews (
 case_id uuid PRIMARY KEY REFERENCES cases,
 state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','ready','held','failed','rejected','approved')),
 created timestamptz NOT NULL DEFAULT now(), available timestamptz NOT NULL DEFAULT now(),
 attempt integer NOT NULL DEFAULT 0, active_run uuid, error text,
 scope bytea, revision integer NOT NULL DEFAULT 0, revision_hash text,
 CHECK ((revision=0)=(revision_hash IS NULL))
);
CREATE INDEX review_claim ON lead_reviews(state,available);
CREATE FUNCTION create_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
 INSERT INTO public.lead_reviews(case_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER intake_review AFTER INSERT ON cases FOR EACH ROW EXECUTE FUNCTION create_review();
INSERT INTO lead_reviews(case_id) SELECT id FROM cases ON CONFLICT DO NOTHING;

CREATE TABLE usage_events(
 id uuid PRIMARY KEY,case_id uuid REFERENCES cases NOT NULL,
 started timestamptz NOT NULL DEFAULT now(), finished timestamptz, provider text NOT NULL,model text NOT NULL,
 prompt text NOT NULL, catalogue text NOT NULL, schema_version text NOT NULL,
 status text NOT NULL DEFAULT 'running', input_tokens integer,output_tokens integer,
 cache_read integer,cache_write integer, cost_usd numeric(16,8),reserved_usd numeric(16,8) NOT NULL
);
CREATE INDEX usage_time ON usage_events(started);
CREATE TABLE lead_drafts(
 case_id uuid REFERENCES lead_reviews,revision integer NOT NULL,digest text NOT NULL UNIQUE,
 created timestamptz NOT NULL DEFAULT now(), actor text NOT NULL, payload bytea NOT NULL,
 PRIMARY KEY(case_id,revision), UNIQUE(case_id,digest)
);
CREATE TABLE review_actions(
 request_id uuid PRIMARY KEY, case_id uuid NOT NULL REFERENCES lead_reviews,
 action text NOT NULL CHECK(action IN ('approve','reject','crm','edit')),
 digest text NOT NULL, actor text NOT NULL, reason bytea, request_hash text NOT NULL,
 decided timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(case_id,digest) REFERENCES lead_drafts(case_id,digest)
);
CREATE TABLE crm_contacts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), identity_key text NOT NULL UNIQUE,
 profile bytea NOT NULL,created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE opportunities(
 case_id uuid PRIMARY KEY REFERENCES lead_reviews,contact_id uuid NOT NULL REFERENCES crm_contacts,
 request_id uuid UNIQUE NOT NULL REFERENCES review_actions,stage text NOT NULL DEFAULT 'New',
 next_task text NOT NULL, follow_up timestamptz NOT NULL,created timestamptz DEFAULT now()
);
CREATE TABLE mail_outbox(
 case_id uuid PRIMARY KEY REFERENCES lead_reviews,request_id uuid UNIQUE NOT NULL REFERENCES review_actions,
 digest text NOT NULL,FOREIGN KEY(case_id,digest) REFERENCES lead_drafts(case_id,digest),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','accepted','unknown','blocked')),
 expires timestamptz NOT NULL, started timestamptz,accepted timestamptz, message_id text NOT NULL UNIQUE
);
GRANT USAGE ON SCHEMA public TO qualifier,dispatcher;
GRANT SELECT,INSERT,UPDATE ON heartbeats TO qualifier,dispatcher;
GRANT SELECT ON inbox_events TO qualifier;
GRANT SELECT(case_id) ON review_actions TO qualifier;
GRANT SELECT ON lead_reviews,lead_drafts TO qualifier,dispatcher,api;
GRANT UPDATE ON lead_reviews TO qualifier;
GRANT UPDATE(state,revision,revision_hash) ON lead_reviews TO api;
GRANT INSERT ON lead_drafts TO qualifier,api;
GRANT INSERT,SELECT,UPDATE ON usage_events TO qualifier;
GRANT SELECT ON usage_events TO api;
GRANT SELECT,INSERT ON review_actions,opportunities,crm_contacts,mail_outbox TO api;
GRANT SELECT ON mail_outbox,review_actions TO dispatcher;
GRANT UPDATE(state,started,accepted) ON mail_outbox TO dispatcher;
