-- Only future accepted messages create entries. Leave historical receipts untouched.
CREATE TABLE sent_copies (
 id uuid PRIMARY KEY,
 reply_id uuid UNIQUE REFERENCES pilot_reply(id) ON DELETE CASCADE,
 check_id uuid UNIQUE REFERENCES delivery_check(id) ON DELETE CASCADE,
 CHECK (num_nonnulls(reply_id,check_id)=1 AND id=coalesce(reply_id,check_id)),
 sent_at timestamptz NOT NULL,
 mime bytea,
 state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','retry','saved','attention')),
 attempts integer NOT NULL DEFAULT 0,
 verify_only boolean NOT NULL DEFAULT false,
 next_attempt timestamptz NOT NULL DEFAULT now(),
 saved_at timestamptz,
 CHECK ((state='saved')=(saved_at IS NOT NULL) AND (state='saved')=(mime IS NULL))
);
GRANT SELECT(id,state,saved_at) ON sent_copies TO api;
GRANT SELECT,INSERT,UPDATE(state,attempts,verify_only,next_attempt,saved_at,mime) ON sent_copies TO dispatcher;
