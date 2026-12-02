-- One conversation's response to a survey (docs/features/surveys.md).
--
-- A row starts with the conversation, and names the version whose questions
-- that conversation was given: a survey can be published again while a call is
-- under way, and the answers read from the call afterwards must be read
-- against the questions the caller heard. The answers themselves get a table
-- of their own with the step that reads them; until then a row says only that
-- the conversation ran the survey.
--
-- The table is new, and nothing writes to it until a receptionist that runs a
-- survey takes a call, so the release still serving while the deploy finishes
-- ignores it.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.survey_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  survey_id uuid NOT NULL,
  -- The version the conversation was given, which is one of that survey's.
  survey_version_id uuid NOT NULL,
  -- The receptionist that ran it. Kept here because the call's own record doesn't outlive its retention.
  receptionist_id uuid,
  -- voice: a phone call. web_voice: a call from a browser. web_chat: a website chat, built later.
  channel varchar(16) NOT NULL CHECK (channel IN ('voice', 'web_voice', 'web_chat')),
  -- The conversation it came from. A response outlives the call and its transcript, which are removed sooner.
  call_id uuid REFERENCES public.calls(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  -- The person, when the conversation knows one. Their responses go with them.
  contact_id uuid REFERENCES public.contacts(id) ON DELETE CASCADE,
  -- A call from the dashboard's own test button: the team trying its survey, kept apart from the answers of the people it is for.
  is_test boolean NOT NULL DEFAULT false,
  -- The language the answers were given in, once they have been read.
  language varchar(16),
  -- started: the conversation began, and its answers haven't been read yet.
  -- partial: it ended before the last question. completed: every question that applied came up.
  -- declined: the person didn't want to take part.
  status varchar(16) NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'partial', 'completed', 'declined')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT survey_responses_version_fk FOREIGN KEY (business_id, survey_id, survey_version_id)
    REFERENCES public.survey_versions (business_id, survey_id, id),
  CONSTRAINT survey_responses_receptionist_fk FOREIGN KEY (business_id, receptionist_id)
    REFERENCES public.receptionist_profiles (business_id, id),
  CONSTRAINT survey_responses_ended_after_start CHECK (ended_at IS NULL OR ended_at >= started_at)
);
-- A call is one response at most, so a repeated start changes nothing.
CREATE UNIQUE INDEX IF NOT EXISTS survey_responses_call_unique ON public.survey_responses (call_id) WHERE call_id IS NOT NULL;
-- A survey's responses, newest first, and what the check of a deleted version looks through.
CREATE INDEX IF NOT EXISTS survey_responses_survey_started_idx ON public.survey_responses (business_id, survey_id, started_at DESC);
-- What deleting a conversation or a contact looks through.
CREATE INDEX IF NOT EXISTS survey_responses_conversation_idx ON public.survey_responses (conversation_id) WHERE conversation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS survey_responses_contact_idx ON public.survey_responses (contact_id) WHERE contact_id IS NOT NULL;

ALTER TABLE public.survey_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_responses FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS survey_responses_tenant_isolation ON public.survey_responses;
CREATE POLICY survey_responses_tenant_isolation ON public.survey_responses
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- A call starts its response as the worker, which also reads the answers into it afterwards. The dashboard reads responses and, later, corrects them.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.survey_responses TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.survey_responses TO lobbystack_readonly;

COMMENT ON TABLE public.survey_responses IS 'One conversation''s response to a survey: the version it was given, where it came from and how far it got. Its answers are read from the conversation afterwards.';
COMMENT ON COLUMN public.survey_responses.survey_version_id IS 'The version whose questions the conversation was given, which may no longer be the survey''s current one.';
COMMENT ON COLUMN public.survey_responses.is_test IS 'True for a call from the dashboard''s test button, so results can leave the team''s own tries out.';
COMMENT ON COLUMN public.survey_responses.status IS 'started until the conversation''s answers are read; then partial, completed or declined.';
