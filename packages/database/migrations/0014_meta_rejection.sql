-- Keep only the provider's numeric rejection code. Never store the raw API response.
ALTER TABLE meta_reply ADD COLUMN rejection_code integer;
GRANT UPDATE(rejection_code) ON meta_reply TO meta;
CREATE OR REPLACE VIEW inbox_delivery AS
 SELECT id,enquiry,state,finished,NULL::integer AS rejection_code FROM pilot_reply WHERE enquiry IS NOT NULL
 UNION ALL SELECT id,enquiry,state,finished,rejection_code FROM meta_reply;
