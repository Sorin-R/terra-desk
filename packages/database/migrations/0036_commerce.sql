CREATE TABLE commerce_store(
 business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 kind text NOT NULL, id text NOT NULL, payload bytea NOT NULL,
 PRIMARY KEY(business,kind,id)
);
CREATE TABLE integrations(
 business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 id uuid PRIMARY KEY, lookup text UNIQUE, payload bytea NOT NULL,
 scopes text[] NOT NULL, revoked boolean NOT NULL DEFAULT false,
 UNIQUE(business,id)
);
CREATE TABLE integration_events(
 business text NOT NULL, subscription uuid NOT NULL,
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject text NOT NULL,
 topic text NOT NULL, created timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'Queued', attempts integer NOT NULL DEFAULT 0,
 lease timestamptz, receipt uuid, replayed boolean NOT NULL DEFAULT false,
 payload bytea, FOREIGN KEY(business,subscription) REFERENCES integrations(business,id) ON DELETE CASCADE
);
CREATE INDEX subscription_queue ON integration_events(subscription,state,created);
CREATE INDEX integration_business ON integrations(business) WHERE NOT revoked;
GRANT SELECT,INSERT,UPDATE,DELETE ON commerce_store,integration_events TO api;
GRANT SELECT,INSERT,UPDATE ON integrations TO api;

-- Trigger only stores an internal identifier. Payloads are scoped and sealed at delivery.
CREATE FUNCTION queue_integration_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_ARGV[0]='task' AND NEW.id::text NOT LIKE 'task:%' THEN RETURN NEW; END IF;
 INSERT INTO integration_events(business,subscription,subject,topic)
 SELECT NEW.business,id,NEW.id::text,TG_ARGV[0]||CASE WHEN TG_OP='INSERT' THEN '.created' ELSE '.updated' END
 FROM integrations WHERE business=NEW.business AND NOT revoked AND TG_ARGV[0]=ANY(scopes);
 RETURN NEW;
END $$;
CREATE TRIGGER integration_customer AFTER INSERT OR UPDATE ON people
 FOR EACH ROW EXECUTE FUNCTION queue_integration_event('customer');
CREATE TRIGGER integration_task AFTER INSERT OR UPDATE ON daily_items
 FOR EACH ROW EXECUTE FUNCTION queue_integration_event('task');
