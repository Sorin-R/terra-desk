CREATE TABLE businesses (
 id text PRIMARY KEY, name text NOT NULL, revision int NOT NULL DEFAULT 0,
 payload bytea, consent boolean NOT NULL DEFAULT false, modes jsonb NOT NULL DEFAULT '{}', enabled_since timestamptz NOT NULL DEFAULT now()
);
INSERT INTO businesses(id,name) VALUES('main','Example Studio');
CREATE TABLE desk_accounts (
 id text PRIMARY KEY, business text NOT NULL REFERENCES businesses, channel text NOT NULL,
 provider text NOT NULL, label text NOT NULL, address text NOT NULL,
 active boolean NOT NULL DEFAULT true, status text, checked timestamptz,
 UNIQUE(channel,address)
);
INSERT INTO desk_accounts(id,business,channel,provider,label,address) VALUES
 ('email','main','email','hostinger','hello@studio.test','hello@studio.test'),
 ('messenger','main','messenger','messenger','Primary Facebook Page',''),
 ('instagram','main','instagram','instagram','Primary Instagram',''),
 ('whatsapp','main','whatsapp','whatsapp','Primary WhatsApp','');
CREATE TABLE account_keys (
 account text PRIMARY KEY REFERENCES desk_accounts, mail boolean NOT NULL, payload bytea NOT NULL
);
ALTER TABLE account_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON account_keys TO api USING(true) WITH CHECK(true);
CREATE POLICY mail_access ON account_keys FOR SELECT TO shadow,dispatcher USING(mail);
CREATE POLICY meta_access ON account_keys FOR SELECT TO meta USING(NOT mail);
GRANT SELECT, INSERT, UPDATE ON businesses,account_keys TO api;
GRANT SELECT,INSERT,UPDATE(active,label,status,checked) ON desk_accounts TO api;
GRANT SELECT ON desk_accounts, account_keys TO shadow,meta,dispatcher;
GRANT UPDATE(status,checked) ON desk_accounts TO shadow,meta;
ALTER TABLE shadow_enquiries ADD COLUMN account text NOT NULL DEFAULT 'email' REFERENCES desk_accounts;
ALTER TABLE filter_pending ADD COLUMN account text NOT NULL DEFAULT 'email' REFERENCES desk_accounts;
ALTER TABLE sent_copies ADD COLUMN account text NOT NULL DEFAULT 'email' REFERENCES desk_accounts;
UPDATE shadow_enquiries SET account=channel WHERE channel IN ('messenger','instagram','whatsapp');
UPDATE filter_pending SET account=channel WHERE channel IN ('messenger','instagram','whatsapp');
CREATE INDEX inbox_account ON shadow_enquiries(account,received);
CREATE INDEX pending_account ON filter_pending(account,received);
GRANT INSERT(account) ON shadow_enquiries TO meta;
GRANT SELECT(account) ON shadow_enquiries TO meta;
GRANT INSERT(account),SELECT(account) ON sent_copies TO dispatcher;
CREATE OR REPLACE FUNCTION filter_admit(candidate uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,pg_temp AS $$
 WITH chosen AS (DELETE FROM public.filter_pending WHERE id=candidate AND expires>now() RETURNING *),
 accepted AS (
 INSERT INTO public.shadow_enquiries(id,fingerprint,folder,validity,uid,received,due,captured,eligible,payload,channel,has_draft,conversation,account)
 SELECT id,fingerprint,folder,validity,uid,received,due,captured,eligible,payload,channel,has_draft,conversation,account FROM chosen
 ON CONFLICT DO NOTHING RETURNING id)
 SELECT EXISTS(SELECT 1 FROM accepted)
$$;
CREATE OR REPLACE FUNCTION agent_arrival() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE org text; c text:=coalesce(NEW.channel,'email');
BEGIN
 SELECT business INTO org FROM public.desk_accounts WHERE id=NEW.account;
 IF org='main' THEN
 INSERT INTO public.agent_tasks(id,channel,mode)
 SELECT NEW.id,channel,mode FROM public.agent_modes WHERE channel=c AND NEW.captured>=enabled_since
 AND mode<>'off' AND (SELECT consent FROM public.agent_config) ON CONFLICT DO NOTHING;
 ELSE
 INSERT INTO public.agent_tasks(id,channel,mode)
 SELECT NEW.id,c,modes->>c FROM public.businesses WHERE id=org AND consent AND NEW.captured>=enabled_since AND modes->>c IN ('shadow','automatic')
 ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
-- Readers from the previous version can still be online during the migration.
CREATE FUNCTION route_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE expected text:=CASE WHEN NEW.channel IN ('messenger','instagram','whatsapp') THEN NEW.channel ELSE 'email' END;
BEGIN
 IF NEW.account='email' THEN NEW.account:=expected; END IF;
 IF NOT EXISTS(SELECT FROM public.desk_accounts WHERE id=NEW.account AND channel=expected) THEN
 RAISE EXCEPTION 'Channel does not match the receiving account';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION route_owner() FROM PUBLIC;
CREATE TRIGGER assign_inbox BEFORE INSERT ON shadow_enquiries FOR EACH ROW EXECUTE FUNCTION route_owner();
CREATE TRIGGER assign_pending BEFORE INSERT ON filter_pending FOR EACH ROW EXECUTE FUNCTION route_owner();
