-- Answering texts with the receptionist (docs/roadmap/sms-ai-replies.md).
--
-- text_reply_settings holds each business's Answer texts setting: off, as
-- every business starts, or always. No row means off. Nothing answers a text
-- unless the deployment's AI_TEXT_REPLIES_ENABLED is on as well.
--
-- text_reply_runs keeps one row for each text the reply job looked at: whether
-- the receptionist answered it, stayed quiet or passed it to the team, why,
-- and the reply's segments. It is unique on the text, so a job that runs again
-- never answers the same text twice, and the caps count its rows.
--
-- 0185 stays free for the knowledge prefill study, which names it.
--
-- Both tables are new and nothing reads them until the setting is saved, so
-- the release still serving while the deploy finishes ignores them.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.text_reply_settings (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  mode varchar(16) NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'always')),
  updated_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.text_reply_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.text_reply_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS text_reply_settings_tenant_isolation ON public.text_reply_settings;
CREATE POLICY text_reply_settings_tenant_isolation ON public.text_reply_settings
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- The dashboard saves it as the app; the reply job and the v1 API read and write it as the worker.
GRANT SELECT, INSERT, UPDATE ON public.text_reply_settings TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.text_reply_settings TO lobbystack_readonly;

COMMENT ON TABLE public.text_reply_settings IS 'A business''s Answer texts setting. No row: off. Replies also need the deployment''s AI_TEXT_REPLIES_ENABLED.';
COMMENT ON COLUMN public.text_reply_settings.mode IS 'off, or always: the receptionist answers every text it should while the setting is on.';
COMMENT ON COLUMN public.text_reply_settings.updated_by_user_id IS 'Who last changed the setting; the audit log keeps each change.';

CREATE TABLE IF NOT EXISTS public.text_reply_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  -- The text looked at. One run each, so a job that runs again never answers it twice.
  inbound_message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  -- The receptionist that answered or would have, and the reply it saved.
  receptionist_id uuid REFERENCES public.receptionist_profiles(id) ON DELETE SET NULL,
  reply_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  outcome varchar(16) NOT NULL CHECK (outcome IN ('answered', 'quiet', 'passed_to_team', 'failed')),
  reason varchar(64),
  segments smallint CHECK (segments BETWEEN 1 AND 10),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT text_reply_runs_inbound_message_unique UNIQUE (inbound_message_id),
  -- An answer always records its segments, which outlive the reply message.
  CONSTRAINT text_reply_runs_answered_segments CHECK (outcome <> 'answered' OR segments IS NOT NULL)
);
-- The caps count a conversation's answers in the last hour and day, and a business's in the last day.
CREATE INDEX IF NOT EXISTS text_reply_runs_conversation_answered_idx ON public.text_reply_runs (conversation_id, created_at) WHERE outcome = 'answered';
CREATE INDEX IF NOT EXISTS text_reply_runs_business_answered_idx ON public.text_reply_runs (business_id, created_at) WHERE outcome = 'answered';

ALTER TABLE public.text_reply_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.text_reply_runs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS text_reply_runs_tenant_isolation ON public.text_reply_runs;
CREATE POLICY text_reply_runs_tenant_isolation ON public.text_reply_runs
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- Only the reply job writes runs; Messages reads why the receptionist stayed quiet.
GRANT SELECT ON public.text_reply_runs TO lobbystack_app, lobbystack_readonly;
GRANT SELECT, INSERT, UPDATE ON public.text_reply_runs TO lobbystack_worker;

COMMENT ON TABLE public.text_reply_runs IS 'One row for each text the reply job looked at: answered, quiet, passed to the team or failed, and why.';
COMMENT ON COLUMN public.text_reply_runs.reason IS 'Why the receptionist stayed quiet, passed the text on or failed, such as switched_off, team_has_it or cap_conversation_hour.';
COMMENT ON COLUMN public.text_reply_runs.segments IS 'The reply''s segments as saved, before Twilio counts them.';
