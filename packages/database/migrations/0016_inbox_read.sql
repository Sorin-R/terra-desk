-- Dashboard read status is shared by the local workspace. Never touch provider read receipts.
ALTER TABLE shadow_enquiries ADD COLUMN read_at timestamptz;
GRANT UPDATE(read_at) ON shadow_enquiries TO api;

-- Before this release we only have evidence of explicit actions, not message opens.
UPDATE shadow_enquiries e SET read_at=now()
 WHERE e.archived OR e.priority
    OR EXISTS (SELECT 1 FROM shadow_reviews r WHERE r.enquiry=e.id)
    OR EXISTS (SELECT 1 FROM inbox_delivery d WHERE d.enquiry=e.id);
