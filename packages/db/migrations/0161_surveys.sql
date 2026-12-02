-- Surveys a receptionist runs on a call or in a chat (docs/features/surveys.md).
--
-- A survey holds its name, whether it runs, and the draft its owner is
-- editing. Publishing freezes the draft as a version. Conversations run a
-- version, never the draft, so a response always knows the exact questions it
-- answered, and editing a survey that is running changes nothing until it is
-- published again. A placement says which receptionist runs a survey; a
-- receptionist runs one at most.
--
-- All three tables are new, and nothing reads them until a business creates a
-- survey, so the release still serving while the deploy finishes ignores them.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.surveys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL CHECK (char_length(btrim(name)) > 0),
  -- survey: asks for opinions. form: collects details on the same engine, built later.
  kind varchar(16) NOT NULL DEFAULT 'survey' CHECK (kind IN ('survey', 'form')),
  status varchar(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  -- The definition being edited, in the shape of packages/shared/src/surveys/definition.ts.
  draft jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Goes up with every saved edit, so two people editing can't overwrite each other unseen.
  draft_revision integer NOT NULL DEFAULT 1 CHECK (draft_revision > 0),
  -- The version conversations run; NULL until the survey is first published.
  current_version_id uuid,
  -- Days before the same phone or browser counts as a new respondent again.
  repeat_days integer NOT NULL DEFAULT 30 CHECK (repeat_days BETWEEN 0 AND 365),
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Only a published survey can run or be paused.
  CONSTRAINT surveys_running_has_version CHECK (status NOT IN ('active', 'paused') OR current_version_id IS NOT NULL),
  CONSTRAINT surveys_archived_has_date CHECK ((status = 'archived') = (archived_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS surveys_business_id_unique ON public.surveys (business_id, id);
CREATE INDEX IF NOT EXISTS surveys_business_created_idx ON public.surveys (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.survey_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  survey_id uuid NOT NULL,
  -- 1 for the first publication, then 2, 3 and so on.
  version integer NOT NULL CHECK (version > 0),
  -- The definition as published. Never changed afterwards.
  definition jsonb NOT NULL,
  published_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT survey_versions_survey_fk FOREIGN KEY (business_id, survey_id)
    REFERENCES public.surveys (business_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS survey_versions_survey_version_unique ON public.survey_versions (survey_id, version);
-- What a survey's current version and, later, a response point at: a version of that same survey.
CREATE UNIQUE INDEX IF NOT EXISTS survey_versions_business_survey_id_unique ON public.survey_versions (business_id, survey_id, id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'surveys_current_version_fk') THEN
    ALTER TABLE public.surveys
      ADD CONSTRAINT surveys_current_version_fk FOREIGN KEY (business_id, id, current_version_id)
      REFERENCES public.survey_versions (business_id, survey_id, id);
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.survey_placements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  survey_id uuid NOT NULL,
  receptionist_id uuid NOT NULL,
  -- conversation: the receptionist's conversations are the survey.
  -- end_of_call: the survey is offered when a caller is done, built later.
  mode varchar(16) NOT NULL DEFAULT 'conversation' CHECK (mode IN ('conversation', 'end_of_call')),
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT survey_placements_survey_fk FOREIGN KEY (business_id, survey_id)
    REFERENCES public.surveys (business_id, id) ON DELETE CASCADE,
  CONSTRAINT survey_placements_receptionist_fk FOREIGN KEY (business_id, receptionist_id)
    REFERENCES public.receptionist_profiles (business_id, id) ON DELETE CASCADE
);
-- A receptionist runs one survey at most.
CREATE UNIQUE INDEX IF NOT EXISTS survey_placements_receptionist_unique ON public.survey_placements (business_id, receptionist_id);
CREATE INDEX IF NOT EXISTS survey_placements_survey_idx ON public.survey_placements (business_id, survey_id);

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['surveys', 'survey_versions', 'survey_placements'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', name || '_tenant_isolation', name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I
         USING (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))
         WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))',
      name || '_tenant_isolation', name);
    -- The dashboard manages surveys as the app. The worker reads them into the business's snapshot, and manages them for the v1 API, which runs as the worker.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO lobbystack_app, lobbystack_worker', name);
    EXECUTE format('GRANT SELECT ON public.%I TO lobbystack_readonly', name);
  END LOOP;
END
$$;

COMMENT ON TABLE public.surveys IS 'Surveys a receptionist runs on a call or in a chat: the name, whether it runs, and the draft being edited. Conversations run its current version.';
COMMENT ON COLUMN public.surveys.draft IS 'The definition being edited: opening, questions and closings. Publishing copies it into survey_versions.';
COMMENT ON COLUMN public.surveys.draft_revision IS 'Goes up with every saved edit of the draft; an edit names the revision it changes.';
COMMENT ON COLUMN public.surveys.current_version_id IS 'The version new conversations run; NULL until the survey is first published.';
COMMENT ON COLUMN public.surveys.repeat_days IS 'Days before the same phone or browser counts as a new respondent again; 0 counts every response.';
COMMENT ON TABLE public.survey_versions IS 'Each publication of a survey: its definition, frozen. A response names the version it answered.';
COMMENT ON TABLE public.survey_placements IS 'Which receptionist runs which survey. A receptionist runs one survey at most.';
COMMENT ON COLUMN public.survey_placements.mode IS 'conversation: the receptionist''s conversations are the survey. end_of_call: offered when a caller is done.';
