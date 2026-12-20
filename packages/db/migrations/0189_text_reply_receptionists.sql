-- Answer texts for each receptionist (docs/roadmap/sms-ai-replies.md,
-- decision 17).
--
-- While a business's Answer texts is on, each of its receptionists answers
-- the texts that come to it: those sent to the number it answers, and, for
-- the default receptionist, the rest. A row here with answers false switches
-- one receptionist off, so the team answers its texts as if Answer texts were
-- off. No row: it answers, as every receptionist did before. A row with
-- answers true is what switching it back on leaves.
--
-- The rows go with their receptionist, which is archived, never deleted, so
-- only deleting the business removes them. The foreign key on (business_id,
-- receptionist_id) pins the receptionist to the rows' own business. No role
-- deletes a row: switching a receptionist back on updates it.
--
-- The table is new and nothing reads it until a receptionist is switched off,
-- so the release still serving while the deploy finishes ignores it.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.text_reply_receptionists (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  receptionist_id uuid NOT NULL,
  answers boolean NOT NULL,
  updated_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, receptionist_id),
  CONSTRAINT text_reply_receptionists_receptionist_fk FOREIGN KEY (business_id, receptionist_id)
    REFERENCES public.receptionist_profiles (business_id, id) ON DELETE CASCADE
);

ALTER TABLE public.text_reply_receptionists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.text_reply_receptionists FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS text_reply_receptionists_tenant_isolation ON public.text_reply_receptionists;
CREATE POLICY text_reply_receptionists_tenant_isolation ON public.text_reply_receptionists
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- The dashboard saves it as the app; the reply job reads it and the v1 API reads and writes it as the worker.
GRANT SELECT, INSERT, UPDATE ON public.text_reply_receptionists TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.text_reply_receptionists TO lobbystack_readonly;

COMMENT ON TABLE public.text_reply_receptionists IS 'Whether each receptionist answers its texts while the business''s Answer texts is on. No row: it answers.';
COMMENT ON COLUMN public.text_reply_receptionists.answers IS 'false: the team answers the texts that come to this receptionist, as if Answer texts were off.';
COMMENT ON COLUMN public.text_reply_receptionists.updated_by_user_id IS 'Who last changed it; the audit log keeps each change.';
