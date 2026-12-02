-- A survey's cohorts, and the responses in each (docs/features/surveys.md).
--
-- A cohort is a group of a survey's responses that a rule defines: up to five
-- conditions on answers, such as "0 to 6 on the recommend question". A survey
-- is published again and again, so a rule keeps the type each question it
-- names had when it was saved, and reads only answers to a question of that
-- type. Each change of the rule raises its revision, and applied_revision is
-- the one whose rule the survey's earlier responses were last sorted by, so a
-- page can tell a cohort that is still being counted from one that is empty.
--
-- A membership is one response's place in one cohort, with the comparison
-- that put it there. It is written once a response is over, and again for
-- every response when the cohort's rule changes.
--
-- Both tables are new, and nothing writes to them until a team adds a cohort,
-- so the release still serving while the deploy finishes ignores them.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.survey_cohorts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  survey_id uuid NOT NULL,
  -- rule: conditions on answers decide who belongs. A cohort a model fills is kept for a later step.
  kind varchar(16) NOT NULL DEFAULT 'rule' CHECK (kind IN ('rule')),
  name varchar(60) NOT NULL CHECK (char_length(btrim(name)) >= 1),
  description varchar(200) NOT NULL DEFAULT '',
  -- How the conditions are joined, "all" or "any", the conditions themselves, and the type each question they
  -- name had when the rule was saved: a condition is read only against an answer to a question of that type.
  rule jsonb NOT NULL,
  -- none: nobody is told. team: the team is told of each response that joins, as its members chose to hear of alerts.
  alert varchar(16) NOT NULL DEFAULT 'none' CHECK (alert IN ('none', 'team')),
  revision integer NOT NULL DEFAULT 1,
  applied_revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- A cohort goes with its survey, which is one of the same business.
  CONSTRAINT survey_cohorts_survey_fk FOREIGN KEY (business_id, survey_id)
    REFERENCES public.surveys (business_id, id) ON DELETE CASCADE,
  -- A rule of five conditions is a few hundred characters.
  CONSTRAINT survey_cohorts_rule_shape CHECK (jsonb_typeof(rule) = 'object' AND octet_length(rule::text) <= 8000),
  CONSTRAINT survey_cohorts_revisions CHECK (revision >= 1 AND applied_revision >= 0 AND applied_revision <= revision)
);
-- What a membership points at: a cohort of its own business.
CREATE UNIQUE INDEX IF NOT EXISTS survey_cohorts_business_id_unique ON public.survey_cohorts (business_id, id);
-- A survey's cohorts, in the order they were added.
CREATE INDEX IF NOT EXISTS survey_cohorts_survey_idx ON public.survey_cohorts (business_id, survey_id, created_at);
-- Two cohorts of a survey can't share a name, whatever the capitals.
CREATE UNIQUE INDEX IF NOT EXISTS survey_cohorts_name_unique ON public.survey_cohorts (survey_id, lower(name));

ALTER TABLE public.survey_cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_cohorts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS survey_cohorts_tenant_isolation ON public.survey_cohorts;
CREATE POLICY survey_cohorts_tenant_isolation ON public.survey_cohorts
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- The dashboard adds and changes cohorts. The worker reads them to sort each response, and records how far a changed rule has been applied.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.survey_cohorts TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.survey_cohorts TO lobbystack_readonly;

CREATE TABLE IF NOT EXISTS public.survey_response_cohorts (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  response_id uuid NOT NULL,
  cohort_id uuid NOT NULL,
  -- The comparison that put the response in the cohort, such as "recommend ≤ 6".
  reason varchar(500) NOT NULL CHECK (char_length(reason) >= 1),
  -- The cohort's revision whose rule placed it.
  revision integer NOT NULL CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- A response is in a cohort once.
  PRIMARY KEY (response_id, cohort_id),
  -- A membership goes with its response and with its cohort, both of the same business.
  CONSTRAINT survey_response_cohorts_response_fk FOREIGN KEY (business_id, response_id)
    REFERENCES public.survey_responses (business_id, id) ON DELETE CASCADE,
  CONSTRAINT survey_response_cohorts_cohort_fk FOREIGN KEY (business_id, cohort_id)
    REFERENCES public.survey_cohorts (business_id, id) ON DELETE CASCADE
);
-- A cohort's responses, which the results count and narrow to.
CREATE INDEX IF NOT EXISTS survey_response_cohorts_cohort_idx ON public.survey_response_cohorts (business_id, cohort_id, response_id);
-- What deleting a response looks through, with its business.
CREATE INDEX IF NOT EXISTS survey_response_cohorts_response_idx ON public.survey_response_cohorts (business_id, response_id);

ALTER TABLE public.survey_response_cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_response_cohorts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS survey_response_cohorts_tenant_isolation ON public.survey_response_cohorts;
CREATE POLICY survey_response_cohorts_tenant_isolation ON public.survey_response_cohorts
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- The worker sorts a response once it is over and every response when a rule changes. The dashboard reads memberships for the results.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.survey_response_cohorts TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.survey_response_cohorts TO lobbystack_readonly;

COMMENT ON TABLE public.survey_cohorts IS 'A group of a survey''s responses that a rule defines: conditions on answers, joined by all or any.';
COMMENT ON COLUMN public.survey_cohorts.rule IS 'How the conditions are joined (match: all or any), the conditions, each naming a question by its key, and the type each of those questions had when the rule was saved (types).';
COMMENT ON COLUMN public.survey_cohorts.alert IS 'none, or team: the team is told of each response that joins the cohort.';
COMMENT ON COLUMN public.survey_cohorts.revision IS 'Raised by each change of the rule.';
COMMENT ON COLUMN public.survey_cohorts.applied_revision IS 'The revision whose rule the survey''s earlier responses were last sorted by. Lower than revision while a changed rule is still being applied.';
COMMENT ON TABLE public.survey_response_cohorts IS 'One survey response''s place in one cohort, with the comparison that put it there.';
COMMENT ON COLUMN public.survey_response_cohorts.reason IS 'The conditions that held, in a few signs, such as "recommend ≤ 6".';
COMMENT ON COLUMN public.survey_response_cohorts.revision IS 'The cohort''s revision whose rule placed the response.';
