-- A cap on the replies to texts the whole deployment sends in a day
-- (docs/roadmap/sms-ai-replies.md, phase 2): AI_TEXT_REPLIES_PER_DAY, 2,000
-- unless set, every business together, read by the worker's reply job
-- beside each conversation's and each business's caps.
--
-- text_reply_runs has forced row-level security on the business, so the
-- reply job, which works as one business, can't count another's runs. This
-- function counts them for it, and returns only the number: the answered
-- runs since the time it's given. Only the worker may run it.
--
-- The index serves that count, which every reply job runs. text_reply_runs is
-- new with 0186 and holds rows only where both switches are on, so the index
-- builds at once, and the release before ignores both.

SET LOCAL lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS text_reply_runs_answered_created_idx ON public.text_reply_runs (created_at) WHERE outcome = 'answered';

CREATE OR REPLACE FUNCTION app.text_replies_answered_since(p_since timestamptz)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT count(*)::integer FROM public.text_reply_runs WHERE outcome = 'answered' AND created_at > p_since
$$;

REVOKE ALL ON FUNCTION app.text_replies_answered_since(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.text_replies_answered_since(timestamptz) TO lobbystack_worker;

COMMENT ON FUNCTION app.text_replies_answered_since(timestamptz) IS 'The replies to texts every business''s receptionists sent since the given time, for the deployment''s daily cap. Only the worker runs it.';
