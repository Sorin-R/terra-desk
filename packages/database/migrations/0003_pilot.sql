-- Each change records the exact case authorised for a local controlled reply.
CREATE TABLE pilot_policy(
 version integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 mode text NOT NULL CHECK(mode IN ('off','shadow','controlled')),
 selected uuid REFERENCES lead_reviews(case_id),
 approved_digest text,
 FOREIGN KEY(selected,approved_digest) REFERENCES lead_drafts(case_id,digest),
 actor text NOT NULL, changed timestamptz NOT NULL DEFAULT now(),
 CHECK ((mode='controlled')=(selected IS NOT NULL) AND (selected IS NULL)=(approved_digest IS NULL))
);
INSERT INTO pilot_policy(mode,actor) VALUES('off','Initial setup');
CREATE TABLE pilot_messages(
 message_id text PRIMARY KEY,case_id uuid NOT NULL REFERENCES inbox_events(id),
 fingerprint text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('request','follow-up','bounce','opt-out','manual','triage','conflict')),
 received timestamptz NOT NULL,payload bytea NOT NULL
);
CREATE INDEX pilot_thread ON pilot_messages(case_id,received);
CREATE TABLE pilot_notes(
 id uuid PRIMARY KEY,case_id uuid NOT NULL REFERENCES lead_reviews,
 digest text,action text NOT NULL CHECK(action IN ('checked','corrected','manual','reconciled')),
 note bytea NOT NULL, actor text NOT NULL, recorded timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(case_id,digest) REFERENCES lead_drafts(case_id,digest)
);
CREATE UNIQUE INDEX pilot_grade ON pilot_notes(case_id,digest) WHERE action IN ('checked','corrected');
CREATE UNIQUE INDEX pilot_close ON pilot_notes(case_id,action) WHERE action IN ('manual','reconciled');
ALTER TABLE mail_outbox ADD COLUMN policy_version integer REFERENCES pilot_policy;
CREATE VIEW pilot_status AS
SELECT m.case_id,m.message_id,m.kind='request' AS requested,
 coalesce((SELECT p.kind FROM pilot_messages p WHERE p.case_id=m.case_id AND p.message_id<>m.message_id ORDER BY p.received DESC LIMIT 1),
 (SELECT p.kind FROM pilot_messages p WHERE p.kind='opt-out' LIMIT 1)) AS pause,
 (SELECT recorded FROM pilot_notes n WHERE n.case_id=m.case_id AND n.action='manual') AS manual,
 (SELECT action FROM pilot_notes n WHERE n.case_id=m.case_id AND n.digest=r.revision_hash AND n.action IN ('checked','corrected')) AS grade,
 policy.mode,policy.version,(policy.selected=m.case_id AND policy.approved_digest=r.revision_hash) AS selected
FROM pilot_messages m JOIN lead_reviews r ON m.case_id=r.case_id
CROSS JOIN (SELECT * FROM pilot_policy ORDER BY version DESC LIMIT 1) policy
WHERE m.kind IN ('request','triage');
GRANT SELECT ON pilot_policy TO api,intake,dispatcher;
GRANT INSERT ON pilot_policy TO api;
GRANT SELECT,INSERT ON pilot_messages TO intake;
GRANT SELECT(case_id,message_id,policy_version) ON mail_outbox TO intake;
GRANT SELECT ON pilot_messages TO api;
GRANT SELECT,INSERT ON pilot_notes TO api;
GRANT SELECT ON pilot_status TO api,dispatcher;
GRANT UPDATE(state,accepted) ON mail_outbox TO api;
