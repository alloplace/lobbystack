-- The answers of a survey's response, and what a website chat's response
-- needs (docs/features/surveys.md).
--
-- An answer is one question's place in one response: whether it was answered,
-- declined or left unclear, the value in its question's type, and the
-- respondent's own words when they were kept. A website chat saves each answer
-- as the visitor gives it, so a chat left halfway keeps what was said; a
-- call's answers are read from its transcript afterwards, by a later step.
--
-- A response also names the QR sign that brought its respondent, and a chat
-- has one response to a survey, as a call has.
--
-- The table and the column are new, and nothing writes to them until a
-- receptionist that runs a survey answers a website chat, so the release still
-- serving while the deploy finishes ignores them.

SET LOCAL lock_timeout = '5s';

-- What an answer points at: a response of its own business.
CREATE UNIQUE INDEX IF NOT EXISTS survey_responses_business_id_unique ON public.survey_responses (business_id, id);

-- The QR link whose sign the respondent scanned, when the conversation came from one.
ALTER TABLE public.survey_responses ADD COLUMN IF NOT EXISTS entry_link_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'survey_responses_entry_link_fk') THEN
    -- QR links are paused, never deleted, so a response keeps its sign.
    ALTER TABLE public.survey_responses
      ADD CONSTRAINT survey_responses_entry_link_fk FOREIGN KEY (business_id, entry_link_id)
      REFERENCES public.entry_links (business_id, id);
  END IF;
END
$$;
-- A sign's responses, newest first.
CREATE INDEX IF NOT EXISTS survey_responses_entry_link_idx ON public.survey_responses (business_id, entry_link_id, started_at DESC) WHERE entry_link_id IS NOT NULL;
-- A website chat is one response to a survey at most, so each message finds the response its answers go to.
-- A chat whose receptionist is given another survey starts a response to that one.
CREATE UNIQUE INDEX IF NOT EXISTS survey_responses_chat_unique ON public.survey_responses (conversation_id, survey_id) WHERE channel = 'web_chat' AND conversation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.survey_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  response_id uuid NOT NULL,
  -- The question, by its key in the version the response was asked.
  question_key varchar(40) NOT NULL CHECK (question_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  -- answered: a value that fits the question's type. unclear: the respondent said something that doesn't.
  -- declined: they chose not to answer. not_asked: the conversation ended first, or the question didn't apply.
  status varchar(16) NOT NULL CHECK (status IN ('answered', 'unclear', 'declined', 'not_asked')),
  -- The value in its question's type: text, a number, true or false, a choice's key, several choices' keys, or a date as text.
  value jsonb,
  -- The respondent's own words for it, when they were kept.
  quote text CHECK (quote IS NULL OR char_length(quote) BETWEEN 1 AND 500),
  -- voice: said on a call. keypad: pressed on the phone. chat: typed in a website chat. edit: corrected by the team.
  source varchar(16) NOT NULL CHECK (source IN ('voice', 'keypad', 'chat', 'edit')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- An answer goes with its response, which is one of the same business.
  CONSTRAINT survey_answers_response_fk FOREIGN KEY (business_id, response_id)
    REFERENCES public.survey_responses (business_id, id) ON DELETE CASCADE,
  -- Only an answered question has a value, and it is never JSON's null or an object.
  CONSTRAINT survey_answers_value_when_answered CHECK ((status = 'answered') = (value IS NOT NULL)),
  CONSTRAINT survey_answers_value_type CHECK (value IS NULL OR jsonb_typeof(value) IN ('string', 'number', 'boolean', 'array')),
  -- The longest answer is 2,000 characters of text, which no encoding makes longer than this.
  CONSTRAINT survey_answers_value_size CHECK (value IS NULL OR octet_length(value::text) <= 24000)
);
-- One answer for a question in a response: a new one replaces it.
CREATE UNIQUE INDEX IF NOT EXISTS survey_answers_response_question_unique ON public.survey_answers (response_id, question_key);
-- What deleting a response looks through, with its business.
CREATE INDEX IF NOT EXISTS survey_answers_business_response_idx ON public.survey_answers (business_id, response_id);

ALTER TABLE public.survey_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_answers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS survey_answers_tenant_isolation ON public.survey_answers;
CREATE POLICY survey_answers_tenant_isolation ON public.survey_answers
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- A chat saves its answers as the worker, which also reads a call's answers into the table afterwards. The dashboard reads answers and, later, corrects them.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.survey_answers TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.survey_answers TO lobbystack_readonly;

COMMENT ON TABLE public.survey_answers IS 'One question''s place in one survey response: whether it was answered, its value in the question''s type, and the respondent''s own words when kept.';
COMMENT ON COLUMN public.survey_answers.question_key IS 'The question''s key in the survey version the response was asked.';
COMMENT ON COLUMN public.survey_answers.value IS 'Text, a number, true or false, a choice''s key, several choices'' keys, or a date as YYYY-MM-DD. NULL unless the status is answered.';
COMMENT ON COLUMN public.survey_answers.source IS 'voice, keypad, chat, or edit when the team corrected it.';
COMMENT ON COLUMN public.survey_responses.entry_link_id IS 'The QR link whose sign brought the respondent, when the conversation came from one.';
