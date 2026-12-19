-- A chat is delivered by the primary mailbox and uses the quote reply policy.
-- Its encrypted local assessment also identifies the source for inbox reporting.
ALTER TABLE shadow_enquiries ADD COLUMN chat_result bytea
  CHECK (chat_result IS NULL OR (account='email' AND channel IS NOT DISTINCT FROM 'quote'));

-- Runs after agent_inbox. Keep an already queued assessment for optional enrichment.
CREATE FUNCTION website_chat_arrival() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  INSERT INTO public.agent_tasks AS task(id,channel,mode,category,result,finished,revision)
    SELECT NEW.id,'quote','shadow','lead',NEW.chat_result,now(),revision FROM public.agent_config
  ON CONFLICT(id) DO UPDATE SET category='lead', result=EXCLUDED.result, revision=EXCLUDED.revision
    WHERE task.feedback IS NULL AND task.result IS NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION website_chat_arrival() FROM PUBLIC;
CREATE TRIGGER website_chat_inbox AFTER INSERT ON shadow_enquiries
  FOR EACH ROW WHEN (NEW.chat_result IS NOT NULL) EXECUTE FUNCTION website_chat_arrival();
