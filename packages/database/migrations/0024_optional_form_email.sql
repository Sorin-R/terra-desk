-- An email-only submission has an idempotency receipt but no inbox entry.
-- Preserve the cascade when an existing Desk enquiry is removed.
ALTER TABLE terra_forms.receipts ADD COLUMN enquiry uuid REFERENCES shadow_enquiries ON DELETE CASCADE;
UPDATE terra_forms.receipts SET enquiry=id;
ALTER TABLE terra_forms.receipts
  DROP CONSTRAINT receipts_id_fkey,
  DROP CONSTRAINT receipts_state_check,
  ADD CONSTRAINT receipts_state_check CHECK (state IN ('pending','sending','accepted','attention','desk_only')),
  ADD CONSTRAINT receipt_destination CHECK (
    (enquiry IS NULL OR enquiry=id) AND
    (enquiry IS NOT NULL OR attachment IS NULL) AND
    (state <> 'desk_only' OR (enquiry IS NOT NULL AND notification IS NULL))
  );
CREATE UNIQUE INDEX form_enquiry ON terra_forms.receipts(enquiry) WHERE enquiry IS NOT NULL;
