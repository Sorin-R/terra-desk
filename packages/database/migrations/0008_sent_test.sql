-- One immutable receipt per fixed test. The original retains its ID and approval.
ALTER TABLE delivery_check DROP COLUMN singleton,
  ADD COLUMN purpose text NOT NULL DEFAULT 'dashboard' CHECK (purpose IN ('dashboard','sent-copy')),
  ADD PRIMARY KEY (purpose),
  ADD UNIQUE (digest);
GRANT SELECT(purpose) ON delivery_check TO dispatcher;
