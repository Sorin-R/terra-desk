-- Keep the encrypted email and its original assessment together, even on admission.
ALTER TABLE shadow_enquiries ADD COLUMN is_upwork boolean NOT NULL DEFAULT false
  CHECK (NOT is_upwork OR (account='email' AND channel IS NOT DISTINCT FROM 'email'));
ALTER TABLE filter_pending ADD COLUMN is_upwork boolean NOT NULL DEFAULT false
  CHECK (NOT is_upwork OR (account='email' AND channel='email'));
CREATE INDEX inbox_upwork ON shadow_enquiries(received DESC,id DESC) WHERE is_upwork;
CREATE INDEX pending_upwork ON filter_pending(received DESC,id DESC) WHERE is_upwork;
GRANT UPDATE(is_upwork) ON shadow_enquiries,filter_pending TO api;

CREATE OR REPLACE FUNCTION filter_admit(candidate uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,pg_temp AS $$
 WITH chosen AS (DELETE FROM public.filter_pending WHERE id=candidate AND expires>now() RETURNING *),
 accepted AS (
 INSERT INTO public.shadow_enquiries(id,fingerprint,folder,validity,uid,received,due,captured,eligible,payload,channel,has_draft,conversation,account,is_upwork)
 SELECT id,fingerprint,folder,validity,uid,received,due,captured,eligible,payload,channel,has_draft,conversation,account,is_upwork FROM chosen
 ON CONFLICT DO NOTHING RETURNING id)
 SELECT EXISTS(SELECT 1 FROM accepted)
$$;
