-- Routing and owner labels only. Contact information stays inside the encrypted payload.
ALTER TABLE shadow_enquiries
  ADD COLUMN channel text CHECK (channel IN ('email','quote')),
  ADD COLUMN has_draft boolean NOT NULL DEFAULT false,
  ADD COLUMN priority boolean NOT NULL DEFAULT false,
  ADD COLUMN archived boolean NOT NULL DEFAULT false;
GRANT UPDATE(channel,has_draft) ON shadow_enquiries TO shadow;
GRANT UPDATE(priority,archived) ON shadow_enquiries TO api;
CREATE INDEX inbox_receipt ON shadow_enquiries (archived,received DESC,captured DESC,id DESC);
CREATE INDEX inbox_reviews ON shadow_reviews (enquiry,recorded DESC);
