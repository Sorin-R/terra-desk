CREATE TABLE inbox_filter (
  channel text PRIMARY KEY CHECK(channel IN ('email','quote','messenger','instagram','whatsapp')),
  revision integer NOT NULL DEFAULT 0,
  automatic boolean NOT NULL DEFAULT true
);
INSERT INTO inbox_filter(channel) VALUES ('email'),('quote'),('messenger'),('instagram'),('whatsapp');
CREATE TABLE filter_contacts (
  channel text NOT NULL REFERENCES inbox_filter,
  id uuid PRIMARY KEY,
  identities text[] NOT NULL CHECK(cardinality(identities)>0),
  decision text NOT NULL CHECK(decision IN ('approve','exclude')),
  payload bytea NOT NULL
);
CREATE INDEX filter_contacts_lookup ON filter_contacts USING gin(identities);

-- Only keyed fingerprints are needed to recognise retries after a review decision.
CREATE TABLE filter_seen (
  fingerprint text PRIMARY KEY,
  expires timestamptz NOT NULL DEFAULT now()+interval '30 days'
);
CREATE INDEX filter_seen_expiry ON filter_seen(expires);
CREATE TABLE filter_pending (
  id uuid PRIMARY KEY,
  fingerprint text UNIQUE NOT NULL,
  conversation text,
  channel text NOT NULL REFERENCES inbox_filter,
  reason text NOT NULL,
  folder text NOT NULL,
  validity text NOT NULL,
  uid bigint NOT NULL,
  identities text[] NOT NULL,
  received timestamptz NOT NULL,
  due timestamptz NOT NULL,
  captured timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires timestamptz NOT NULL DEFAULT now()+interval '7 days',
  eligible boolean NOT NULL,
  has_draft boolean NOT NULL,
  payload bytea NOT NULL
);
CREATE INDEX filter_pending_expiry ON filter_pending(expires);
CREATE INDEX filter_pending_conversation ON filter_pending(conversation,received);
GRANT SELECT ON inbox_filter TO api,meta,shadow;
GRANT SELECT ON filter_contacts TO api;
GRANT SELECT(id,channel,identities,decision) ON filter_contacts TO meta,shadow;
GRANT UPDATE ON inbox_filter TO api;
GRANT INSERT,UPDATE,DELETE ON filter_contacts TO api;
GRANT UPDATE(identities) ON filter_contacts TO meta;
GRANT SELECT,INSERT,DELETE ON filter_seen TO meta,shadow;
GRANT INSERT,DELETE ON filter_pending TO meta,shadow;
GRANT SELECT(expires,received,conversation,captured,fingerprint) ON filter_pending TO meta,shadow;
GRANT SELECT,DELETE ON filter_pending TO api;
GRANT SELECT(fingerprint) ON shadow_enquiries TO meta;

-- The dashboard can only promote an existing, unexpired review row.
CREATE FUNCTION filter_admit(candidate uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,pg_temp AS $$
  WITH chosen AS (
    DELETE FROM public.filter_pending WHERE id=candidate AND expires>now() RETURNING *
  ), accepted AS (
    INSERT INTO public.shadow_enquiries(id,fingerprint,folder,validity,uid,received,due,captured,eligible,payload,channel,has_draft,conversation)
    SELECT id,fingerprint,folder,validity,uid,received,due,captured,eligible,payload,channel,has_draft,conversation FROM chosen
    ON CONFLICT DO NOTHING RETURNING id
  ) SELECT EXISTS(SELECT 1 FROM accepted)
$$;
REVOKE ALL ON FUNCTION filter_admit(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION filter_admit(uuid) TO api;
