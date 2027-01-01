CREATE TABLE shared_settings (
 business text PRIMARY KEY REFERENCES businesses ON DELETE CASCADE,
 revision integer NOT NULL, payload bytea NOT NULL
);
CREATE TABLE shared_threads (
 business text REFERENCES businesses ON DELETE CASCADE,
 message uuid REFERENCES shadow_enquiries ON DELETE CASCADE,
 revision integer NOT NULL DEFAULT 0, due timestamptz NOT NULL, warning timestamptz NOT NULL,
 payload bytea, writer text, session_id uuid, lease timestamptz,
 PRIMARY KEY (business,message)
);
CREATE TABLE shared_notes (
 business text NOT NULL, message uuid NOT NULL, id uuid PRIMARY KEY,
 actor text NOT NULL, payload bytea NOT NULL, recorded timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(business,message) REFERENCES shared_threads ON DELETE CASCADE
);
CREATE INDEX shared_note_thread ON shared_notes(business,message,recorded);
CREATE TABLE purchases (
 business text REFERENCES businesses ON DELETE CASCADE, id uuid, person uuid,
 revision integer NOT NULL DEFAULT 1, payload bytea NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(business,id), FOREIGN KEY(business,person) REFERENCES people
);
CREATE TABLE purchase_messages (
 business text, message uuid REFERENCES shadow_enquiries ON DELETE CASCADE, purchase uuid NOT NULL,
 PRIMARY KEY (business,message), FOREIGN KEY(business,purchase) REFERENCES purchases ON DELETE CASCADE
);
CREATE TABLE shared_imports (
 business text REFERENCES businesses ON DELETE CASCADE, id uuid, kind text NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), receipt bytea NOT NULL, PRIMARY KEY(business,id)
);
GRANT SELECT,INSERT,UPDATE ON shared_settings,shared_threads TO api;
GRANT SELECT,INSERT ON shared_notes TO api;
GRANT SELECT,INSERT,UPDATE,DELETE ON purchases,purchase_messages,shared_imports TO api;
GRANT DELETE ON people,daily_items TO api;
