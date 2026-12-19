-- One explicit mailbox link per business. Disconnect invalidates previous publications.
CREATE SCHEMA terra_forms;
GRANT USAGE ON SCHEMA terra_forms TO api,dispatcher;
CREATE TABLE terra_forms.links (
 business text PRIMARY KEY REFERENCES businesses, account text NOT NULL REFERENCES desk_accounts,
 link uuid NOT NULL UNIQUE
);
CREATE TABLE terra_forms.forms (
 id uuid PRIMARY KEY, business text NOT NULL REFERENCES businesses, version int NOT NULL DEFAULT 1,
 draft jsonb NOT NULL, published jsonb, publication int, link uuid, key_hash text, changed timestamptz DEFAULT now()
);
CREATE INDEX form_owner ON terra_forms.forms(business,changed DESC);
CREATE TABLE terra_forms.receipts (
 id uuid PRIMARY KEY REFERENCES shadow_enquiries ON DELETE CASCADE,
 form uuid NOT NULL REFERENCES terra_forms.forms, submission uuid NOT NULL, digest text NOT NULL,
 account text NOT NULL REFERENCES desk_accounts, notification bytea, attachment bytea,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','accepted','attention')),
 created timestamptz NOT NULL DEFAULT now(), started timestamptz,
 UNIQUE(form,submission)
);
CREATE INDEX form_pending ON terra_forms.receipts(created) WHERE state='pending';
GRANT SELECT,INSERT,UPDATE ON terra_forms.forms TO api;
GRANT SELECT,INSERT,DELETE ON terra_forms.links TO api;
GRANT SELECT,INSERT ON terra_forms.receipts TO api;
GRANT SELECT(id,account,state,created,started,notification),UPDATE(state,started,notification) ON terra_forms.receipts TO dispatcher;

-- A direct, authenticated chat integration can belong to any business.
ALTER TABLE shadow_enquiries DROP CONSTRAINT shadow_enquiries_check;
ALTER TABLE shadow_enquiries ADD CONSTRAINT shadow_chat_source CHECK (
 chat_result IS NULL OR ((account='email' OR folder LIKE 'forms/%') AND channel IS NOT DISTINCT FROM 'quote')
);
CREATE FUNCTION terra_forms.receive(form_id uuid,link_id uuid,entry uuid,fp text,deadline timestamptz,
 can_reply boolean,content bytea,chat bytea) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 INSERT INTO public.shadow_enquiries(id,fingerprint,folder,validity,uid,received,due,eligible,payload,channel,account,chat_result)
 SELECT entry,fp,'forms/'||f.id,entry::text,0,now(),deadline,can_reply,content,'quote',a.id,chat
 FROM terra_forms.forms f JOIN terra_forms.links l ON l.business=f.business AND l.link=f.link
 JOIN public.desk_accounts a ON a.business=l.business AND a.id=l.account AND a.active AND a.channel='email'
 WHERE f.id=form_id AND f.published IS NOT NULL AND f.link=link_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Form disconnected'; END IF;
END $$;
REVOKE ALL ON FUNCTION terra_forms.receive(uuid,uuid,uuid,text,timestamptz,boolean,bytea,bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION terra_forms.receive(uuid,uuid,uuid,text,timestamptz,boolean,bytea,bytea) TO api;
