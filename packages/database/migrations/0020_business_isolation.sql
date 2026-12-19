-- Keep the original channel table as the primary policy and FK target.
CREATE TABLE business_filter (
 business text NOT NULL REFERENCES businesses,
 channel text NOT NULL REFERENCES inbox_filter,
 revision integer NOT NULL DEFAULT 0,
 automatic boolean NOT NULL DEFAULT true,
 PRIMARY KEY(business,channel)
);
INSERT INTO business_filter(business,channel)
 SELECT b.id,f.channel FROM businesses b CROSS JOIN inbox_filter f WHERE b.id<>'main';
GRANT SELECT ON business_filter TO api,shadow,meta;
GRANT INSERT,UPDATE ON business_filter TO api;
ALTER TABLE filter_contacts ADD COLUMN business text NOT NULL DEFAULT 'main' REFERENCES businesses;
GRANT SELECT(business) ON filter_contacts TO shadow,meta;
GRANT SELECT(account) ON filter_pending TO meta;
ALTER TABLE pilot_reply ADD COLUMN compose_account text REFERENCES desk_accounts;
GRANT INSERT(compose_account) ON pilot_reply TO api;
-- Older sent messages carry the confirmed account in sent_copies. For any
-- remaining historical drafts the API checks the encrypted account before display.
UPDATE pilot_reply p SET compose_account=s.account FROM sent_copies s WHERE s.id=p.id AND p.enquiry IS NULL;
CREATE INDEX pilot_compose_history ON pilot_reply(compose_account,approved DESC) WHERE enquiry IS NULL;
CREATE INDEX accounts_by_business ON desk_accounts(business);
