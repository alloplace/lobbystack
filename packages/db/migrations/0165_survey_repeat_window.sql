-- Who a survey's response came from, and whether it repeats another
-- (docs/features/surveys.md).
--
-- A survey sets the days before the same person counts again (repeat_days,
-- migration 0161). A person is a phone number, which is a contact, or a
-- browser, which is the visitor the website chat knows it as. A response
-- already names its contact. This adds its visitor, and, for a response that
-- repeats another of the same person within those days, the one that counts
-- in its place. The results leave a repeat out unless they are asked for it.
--
-- Both columns are new and empty, and nothing reads or writes them until the
-- release that brings them runs, so the release still serving while the
-- deploy finishes ignores them.

SET LOCAL lock_timeout = '5s';

-- The browser a response came from, as the website chat knows it: a chat's visitor, and a browser call's when its page has one.
ALTER TABLE public.survey_responses ADD COLUMN IF NOT EXISTS widget_visitor_id uuid;
-- The response of the same person that counts in this one's place. A response that names none counts.
ALTER TABLE public.survey_responses ADD COLUMN IF NOT EXISTS repeat_of uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'survey_responses_widget_visitor_fk') THEN
    -- A response outlives its visitor, as it outlives its call.
    ALTER TABLE public.survey_responses
      ADD CONSTRAINT survey_responses_widget_visitor_fk FOREIGN KEY (widget_visitor_id)
      REFERENCES public.widget_visitors (id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'survey_responses_repeat_of_fk') THEN
    -- A repeat names a response of its own business. Once that one is removed, the repeat names none, and counts.
    ALTER TABLE public.survey_responses
      ADD CONSTRAINT survey_responses_repeat_of_fk FOREIGN KEY (business_id, repeat_of)
      REFERENCES public.survey_responses (business_id, id) ON DELETE SET NULL (repeat_of);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'survey_responses_repeat_not_itself') THEN
    ALTER TABLE public.survey_responses
      ADD CONSTRAINT survey_responses_repeat_not_itself CHECK (repeat_of IS NULL OR repeat_of <> id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'survey_responses_repeat_not_test') THEN
    -- The team's own tries are kept apart as tests, and are nobody's repeat.
    ALTER TABLE public.survey_responses
      ADD CONSTRAINT survey_responses_repeat_not_test CHECK (repeat_of IS NULL OR NOT is_test);
  END IF;
END
$$;

-- A browser's responses, which the look for a repeat goes through, as it goes through a contact's (survey_responses_contact_idx).
CREATE INDEX IF NOT EXISTS survey_responses_widget_visitor_idx ON public.survey_responses (widget_visitor_id) WHERE widget_visitor_id IS NOT NULL;
-- A response's repeats, which removing it looks through.
CREATE INDEX IF NOT EXISTS survey_responses_repeat_of_idx ON public.survey_responses (repeat_of) WHERE repeat_of IS NOT NULL;

COMMENT ON COLUMN public.survey_responses.widget_visitor_id IS 'The browser the response came from, as the website chat knows it. With the contact, it says who answered, for the days the survey counts a person once.';
COMMENT ON COLUMN public.survey_responses.repeat_of IS 'For a repeat, the response of the same person that counts in its place. Null for a response that counts.';
