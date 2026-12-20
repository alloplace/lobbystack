-- Finds the run of a reply the receptionist sent (docs/roadmap/sms-ai-replies.md):
-- when Twilio counts a reply's segments, or a reply never leaves, its usage
-- row settles through the text it answered, which text_reply_runs names. Only
-- runs that saved a reply have one, so the index leaves out the rest.
--
-- text_reply_runs is new with 0186 and holds rows only where both switches are
-- on, so the index builds at once and the release before ignores it.

SET LOCAL lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS text_reply_runs_reply_message_idx ON public.text_reply_runs (reply_message_id) WHERE reply_message_id IS NOT NULL;
