ALTER TABLE sessions
  ADD COLUMN authenticated_at timestamptz,
  ADD COLUMN remembered boolean NOT NULL DEFAULT false;

-- Sessions issued before this migration always lasted exactly one hour.
UPDATE sessions SET authenticated_at = expires - interval '1 hour';
ALTER TABLE sessions
  ALTER COLUMN authenticated_at SET DEFAULT now(),
  ALTER COLUMN authenticated_at SET NOT NULL;
