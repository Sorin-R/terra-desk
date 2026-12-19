-- One reply per selected enquiry. A new outbound message uses its own stable draft ID.
ALTER TABLE pilot_reply DROP COLUMN singleton, ALTER COLUMN enquiry DROP NOT NULL;
CREATE INDEX dashboard_mail_queue ON pilot_reply(approved) WHERE state='approved';
CREATE INDEX dashboard_mail_history ON pilot_reply(approved DESC) WHERE enquiry IS NULL;
