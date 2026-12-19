-- One workspace per Docker project. Only the local owner API can read or change agent data.
CREATE TABLE agent_config(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 consent boolean NOT NULL DEFAULT false, revision int NOT NULL DEFAULT 0, payload bytea
);
INSERT INTO agent_config DEFAULT VALUES;
CREATE TABLE agent_modes(
 channel text PRIMARY KEY REFERENCES inbox_filter(channel),
 enabled_since timestamptz NOT NULL DEFAULT now(),
 mode text NOT NULL DEFAULT 'shadow' CHECK(mode IN ('off','shadow','automatic'))
);
INSERT INTO agent_modes(channel) SELECT channel FROM inbox_filter;
CREATE TABLE agent_tasks(
 id uuid PRIMARY KEY, channel text NOT NULL REFERENCES agent_modes,
 mode text NOT NULL CHECK(mode IN ('shadow','automatic')),
 queued timestamptz NOT NULL DEFAULT now(),
 available timestamptz NOT NULL DEFAULT now(), attempt int NOT NULL DEFAULT 0,
 lease uuid, finished timestamptz, revision int, version int NOT NULL DEFAULT 0,
 category text, sorted boolean NOT NULL DEFAULT false, result bytea,
 feedback bytea, updated timestamptz, issue text
);
CREATE INDEX agent_queue ON agent_tasks(available,queued) WHERE finished IS NULL;
CREATE INDEX agent_category ON agent_tasks(category);
CREATE INDEX agent_corrections ON agent_tasks(updated DESC) WHERE feedback IS NOT NULL;
GRANT SELECT,UPDATE ON agent_config,agent_modes TO api;
GRANT SELECT,INSERT,UPDATE,DELETE ON agent_tasks TO api;

-- Ingestion only queues a reference. The model never runs inside a delivery transaction.
CREATE FUNCTION agent_arrival() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 INSERT INTO public.agent_tasks(id,channel,mode)
 SELECT NEW.id,channel,mode FROM public.agent_modes
 WHERE channel=coalesce(NEW.channel,'email') AND NEW.captured>=enabled_since AND mode<>'off' AND (SELECT consent FROM public.agent_config)
 ON CONFLICT (id) DO NOTHING;
 RETURN NEW;
END $$;
-- A pending row may be promoted with the same ID in the same transaction.
CREATE FUNCTION agent_forget() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 DELETE FROM public.agent_tasks WHERE id=OLD.id
 AND NOT EXISTS(SELECT FROM public.shadow_enquiries WHERE id=OLD.id)
 AND NOT EXISTS(SELECT FROM public.filter_pending WHERE id=OLD.id);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION agent_arrival(),agent_forget() FROM PUBLIC;
CREATE TRIGGER agent_inbox AFTER INSERT ON shadow_enquiries FOR EACH ROW EXECUTE FUNCTION agent_arrival();
CREATE TRIGGER agent_review AFTER INSERT ON filter_pending FOR EACH ROW EXECUTE FUNCTION agent_arrival();
CREATE CONSTRAINT TRIGGER forget_inbox AFTER DELETE ON shadow_enquiries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION agent_forget();
CREATE CONSTRAINT TRIGGER forget_review AFTER DELETE ON filter_pending DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION agent_forget();
