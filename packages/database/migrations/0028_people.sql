-- Existing sessions are owner-only. Keep staff tokens out of that table, even on rollback.
CREATE TABLE team_users (
 id uuid PRIMARY KEY, identity_key text UNIQUE NOT NULL, profile bytea NOT NULL,
 login bytea, secret bytea NOT NULL, counter bigint NOT NULL DEFAULT -1,
 invite text UNIQUE, expires timestamptz
);
CREATE TABLE team_grants (
 member uuid REFERENCES team_users ON DELETE CASCADE,
 business text REFERENCES businesses ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('manager','sales','service','finance')),
 PRIMARY KEY(member,business)
);
CREATE TABLE team_sessions (
 id uuid PRIMARY KEY, member uuid NOT NULL REFERENCES team_users ON DELETE CASCADE,
 expires timestamptz NOT NULL
);
CREATE INDEX team_session_member ON team_sessions(member);
CREATE TABLE desk_history (
 id bigserial PRIMARY KEY, business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 actor text NOT NULL, event text NOT NULL, subject text NOT NULL, recorded timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX history_business ON desk_history(business,id DESC);
CREATE TABLE people (
 business text REFERENCES businesses ON DELETE CASCADE, id uuid, profile bytea NOT NULL,
 joined_to uuid, created timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(business,id),
 FOREIGN KEY(business,joined_to) REFERENCES people(business,id), CHECK(joined_to<>id)
);
CREATE TABLE people_links (
 business text, person uuid NOT NULL, source text NOT NULL CHECK(source IN ('message','client')),
 reference uuid NOT NULL, PRIMARY KEY(business,source,reference),
 FOREIGN KEY(business,person) REFERENCES people(business,id) ON DELETE CASCADE
);
CREATE TABLE agent_policy (
 business text PRIMARY KEY REFERENCES businesses ON DELETE CASCADE,
 agent text NOT NULL, tools text[] NOT NULL, cap integer NOT NULL CHECK(cap BETWEEN 0 AND 1000000)
);
CREATE TABLE agent_usage (
 id uuid PRIMARY KEY, business text NOT NULL REFERENCES businesses ON DELETE CASCADE,
 agent text NOT NULL, tool text NOT NULL, source text NOT NULL, recorded timestamptz NOT NULL,
 state text NOT NULL, micro_usd bigint NOT NULL CHECK(micro_usd>=0)
);
CREATE INDEX usage_period ON agent_usage(business,recorded);
GRANT SELECT,INSERT,UPDATE,DELETE ON team_users,team_grants,team_sessions,people_links TO api;
GRANT SELECT,INSERT,UPDATE ON people,agent_policy,agent_usage TO api;
GRANT SELECT,INSERT ON desk_history TO api;
GRANT USAGE ON SEQUENCE desk_history_id_seq TO api;
