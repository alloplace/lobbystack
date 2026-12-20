-- The reply job marks a text's run before the receptionist's model runs
-- (docs/roadmap/sms-ai-replies.md, "Review on 2026-12-20"): outcome
-- 'writing', with model_used. The run's outcome replaces the mark when the
-- job saves what came of it. So:
--
--   * a job that stops while the model writes, as when the worker restarts,
--     never runs the model and its tools a second time: the next try finds
--     the mark, records the reply as failed and hands the conversation to the
--     team, which checks what the receptionist may have done;
--   * the caps on a conversation's and a business's replies count every
--     reply the model wrote, sent or not, so texting while it writes can't
--     run the model without end (OWASP LLM10, unbounded consumption). The
--     deployment's daily cap still counts the replies sent, as it guards the
--     texting bill.
--
-- It also gives the runs the indexes the review asked for: a conversation's
-- runs (the caps, the loop guard, and the cascade when a conversation is
-- deleted), the counted runs of a business, and a receptionist's runs (set
-- to null when it is deleted).
--
-- text_reply_runs is new with 0186 and holds rows only where both switches
-- are on, so the column, the check and the indexes build at once. The
-- release before reads a marked run as decided, so while the deploy finishes
-- its jobs leave such a text alone.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.text_reply_runs ADD COLUMN IF NOT EXISTS model_used boolean NOT NULL DEFAULT false;

ALTER TABLE public.text_reply_runs DROP CONSTRAINT IF EXISTS text_reply_runs_outcome_check;
ALTER TABLE public.text_reply_runs ADD CONSTRAINT text_reply_runs_outcome_check CHECK (outcome IN ('writing', 'answered', 'quiet', 'passed_to_team', 'failed'));

CREATE INDEX IF NOT EXISTS text_reply_runs_conversation_idx ON public.text_reply_runs (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS text_reply_runs_business_counted_idx ON public.text_reply_runs (business_id, created_at) WHERE outcome = 'answered' OR model_used;
CREATE INDEX IF NOT EXISTS text_reply_runs_receptionist_idx ON public.text_reply_runs (receptionist_id) WHERE receptionist_id IS NOT NULL;

COMMENT ON COLUMN public.text_reply_runs.outcome IS 'writing while the receptionist''s model runs, then answered, quiet, passed_to_team or failed.';
COMMENT ON COLUMN public.text_reply_runs.model_used IS 'Whether the receptionist''s model ran for the text, whether or not a reply went out. The conversation''s and the business''s caps count these runs with the answered ones.';
