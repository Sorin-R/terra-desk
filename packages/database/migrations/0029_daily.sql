-- Source rows stay authoritative. Store scheduling and completion separately.
CREATE TABLE daily_items (
 business text REFERENCES businesses ON DELETE CASCADE,
 id text NOT NULL,
 payload bytea, owner_id uuid REFERENCES team_users ON DELETE SET NULL,
 due timestamptz, snooze timestamptz, done boolean NOT NULL DEFAULT false,
 hold text CHECK(hold IN ('promise','dispute')), promise timestamptz,
 version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(business,id)
);
CREATE TABLE private_bots (
 business text PRIMARY KEY REFERENCES businesses ON DELETE CASCADE,
 id uuid UNIQUE NOT NULL, bot_id text UNIQUE NOT NULL, name text NOT NULL,
 token bytea NOT NULL, invitation text, expires timestamptz NOT NULL,
 chat text, paired boolean NOT NULL DEFAULT false,
 cursor_id bigint NOT NULL DEFAULT 0, lease timestamptz, issue boolean NOT NULL DEFAULT false
);
CREATE TABLE daily_proposals (
 business text REFERENCES businesses ON DELETE CASCADE,
 id uuid PRIMARY KEY, bot uuid NOT NULL REFERENCES private_bots(id) ON DELETE CASCADE,
 delivery bigint NOT NULL, payload bytea NOT NULL,
 expires timestamptz NOT NULL DEFAULT now()+interval '24 hours', UNIQUE(bot,delivery)
);
GRANT SELECT,INSERT,UPDATE ON daily_items TO api;
GRANT SELECT,INSERT,UPDATE,DELETE ON daily_proposals,private_bots TO api;
