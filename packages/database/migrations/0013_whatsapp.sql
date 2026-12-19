ALTER TABLE shadow_enquiries DROP CONSTRAINT shadow_enquiries_channel_check,
  ADD CONSTRAINT shadow_enquiries_channel_check CHECK(channel IN ('email','quote','messenger','instagram','whatsapp'));
ALTER TABLE meta_watch DROP CONSTRAINT meta_watch_channel_check,
  ADD CONSTRAINT meta_watch_channel_check CHECK(channel IN ('messenger','instagram','whatsapp'));
