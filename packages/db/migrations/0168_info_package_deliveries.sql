-- Info packages, sending (docs/features/info-packages.md#sending).
--
-- A delivery is one package email: who asked for it, in which call or chat,
-- where it went, and what became of it. Its download link carries its own
-- proof (an HMAC of the delivery's id and link version), so the table keeps
-- no token: turning the link off raises link_version, which retires every
-- link made before.
--
-- Two suppression lists keep addresses that must not get package emails, as
-- keyed hashes of the lower-cased address, never the address: a business's
-- own (the recipient unsubscribed, or the team added it), and the
-- deployment's (a hard bounce or a spam complaint), which no business reads.
-- The deployment's list and the counts across businesses go through
-- SECURITY DEFINER functions, so no business sees another's sends.
--
-- All three tables are new, and nothing reads them while PACKAGES_ENABLED is
-- off, so the release still serving while the deploy finishes ignores them.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.info_package_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  package_id uuid NOT NULL,
  -- The package's name and revision when it was asked for: the Sent log and the download page show what went out.
  package_name varchar(80) NOT NULL,
  package_revision integer NOT NULL CHECK (package_revision > 0),
  -- Deleting a contact, a call or a chat deletes its package emails.
  contact_id uuid REFERENCES public.contacts(id) ON DELETE CASCADE,
  call_id uuid REFERENCES public.calls(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE CASCADE,
  receptionist_id uuid REFERENCES public.receptionist_profiles(id) ON DELETE SET NULL,
  -- The team member who sent a test, or sent the package again.
  requested_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  channel varchar(16) NOT NULL CHECK (channel IN ('call', 'chat', 'dashboard')),
  -- asked: the person asked for it. accepted_offer: the receptionist offered it and they said yes.
  -- team: someone on the team sent it again. test: a test to the team member's own address.
  request varchar(16) NOT NULL CHECK (request IN ('asked', 'accepted_offer', 'team', 'test')),
  -- What the person said, in their words, that asked for the package.
  request_evidence varchar(500) NOT NULL DEFAULT '',
  recipient_email varchar(320) NOT NULL,
  -- HMAC-SHA256 of the lower-cased address, keyed from ENCRYPTION_KEY: what the limits count and the suppression lists match.
  recipient_hash char(64) NOT NULL CHECK (recipient_hash ~ '^[0-9a-f]{64}$'),
  first_name varchar(40),
  locale varchar(8) NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'fr', 'es', 'sr')),
  status varchar(16) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'bounced', 'complained', 'suppressed', 'failed')),
  -- Why a delivery wasn't sent, or what the provider said, as a short code.
  status_reason varchar(64),
  provider varchar(16) CHECK (provider IN ('resend', 'smtp')),
  provider_message_id varchar(255),
  -- Goes up when the team turns the link off, which retires every link made before.
  link_version integer NOT NULL DEFAULT 1 CHECK (link_version > 0),
  link_expires_at timestamptz NOT NULL,
  link_disabled_at timestamptz,
  downloads integer NOT NULL DEFAULT 0 CHECK (downloads >= 0),
  last_downloaded_at timestamptz,
  sent_at timestamptz,
  -- The privacy sweep deletes the delivery after this: 30 days on Free, 365 on paid plans.
  retention_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT info_package_deliveries_package_fk FOREIGN KEY (business_id, package_id)
    REFERENCES public.info_packages (business_id, id) ON DELETE CASCADE,
  CONSTRAINT info_package_deliveries_team_from_dashboard CHECK ((request IN ('team', 'test')) = (channel = 'dashboard'))
);
CREATE INDEX IF NOT EXISTS info_package_deliveries_business_created_idx ON public.info_package_deliveries (business_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS info_package_deliveries_package_idx ON public.info_package_deliveries (business_id, package_id, created_at DESC);
-- A call or a chat sends each package once.
CREATE UNIQUE INDEX IF NOT EXISTS info_package_deliveries_conversation_unique ON public.info_package_deliveries (business_id, conversation_id, package_id)
  WHERE conversation_id IS NOT NULL AND channel <> 'dashboard';
CREATE INDEX IF NOT EXISTS info_package_deliveries_recipient_idx ON public.info_package_deliveries (recipient_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS info_package_deliveries_created_idx ON public.info_package_deliveries (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS info_package_deliveries_provider_message_unique ON public.info_package_deliveries (provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS info_package_deliveries_retention_idx ON public.info_package_deliveries (retention_until);
CREATE INDEX IF NOT EXISTS info_package_deliveries_contact_idx ON public.info_package_deliveries (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS info_package_deliveries_call_idx ON public.info_package_deliveries (call_id) WHERE call_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS info_package_deliveries_conversation_idx ON public.info_package_deliveries (conversation_id) WHERE conversation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.email_suppressions (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  address_hash char(64) NOT NULL CHECK (address_hash ~ '^[0-9a-f]{64}$'),
  -- unsubscribed: the recipient's own link. team: someone on the team stopped the address.
  reason varchar(16) NOT NULL CHECK (reason IN ('unsubscribed', 'team')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, address_hash)
);

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['info_package_deliveries', 'email_suppressions'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', name || '_tenant_isolation', name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I
         USING (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))
         WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))',
      name || '_tenant_isolation', name);
    -- The dashboard and the widget's chat ask for sends as the app; the worker sends, and the links' pages count downloads as the worker.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO lobbystack_app, lobbystack_worker', name);
    EXECUTE format('GRANT SELECT ON public.%I TO lobbystack_readonly', name);
  END LOOP;
END
$$;

-- The deployment's list: an address that bounced for good or marked a package
-- email as spam gets none from any business. Only the functions below read and
-- write it; no role has a grant on the table, and its policy lets nothing through.
CREATE TABLE IF NOT EXISTS public.email_suppressions_global (
  address_hash char(64) PRIMARY KEY CHECK (address_hash ~ '^[0-9a-f]{64}$'),
  reason varchar(16) NOT NULL CHECK (reason IN ('bounced', 'complained')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.email_suppressions_global ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_suppressions_global FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS email_suppressions_global_functions_only ON public.email_suppressions_global;
CREATE POLICY email_suppressions_global_functions_only ON public.email_suppressions_global USING (false) WITH CHECK (false);
REVOKE ALL ON public.email_suppressions_global FROM PUBLIC;

-- Package emails to one address from every business in the last day, and every
-- package email of the deployment in the last hour: two of the six limits.
-- Unsent ones don't count.
CREATE OR REPLACE FUNCTION app.info_package_send_counts(p_recipient_hash text)
RETURNS TABLE (recipient_day integer, deployment_hour integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT
    (SELECT count(*)::integer FROM public.info_package_deliveries
      WHERE recipient_hash = p_recipient_hash AND request <> 'test' AND created_at > now() - interval '1 day' AND status NOT IN ('suppressed', 'failed')),
    (SELECT count(*)::integer FROM public.info_package_deliveries
      WHERE created_at > now() - interval '1 hour' AND status NOT IN ('suppressed', 'failed'))
$$;

CREATE OR REPLACE FUNCTION app.info_package_global_suppressed(p_address_hash text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM public.email_suppressions_global WHERE address_hash = p_address_hash)
$$;

-- A complaint outranks a bounce, so the list keeps the stronger reason.
CREATE OR REPLACE FUNCTION app.add_info_package_global_suppression(p_address_hash text, p_reason text)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF p_address_hash IS NULL OR p_address_hash !~ '^[0-9a-f]{64}$' OR p_reason NOT IN ('bounced', 'complained') THEN
    RAISE EXCEPTION 'A global suppression needs an address hash and bounced or complained.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.email_suppressions_global (address_hash, reason) VALUES (p_address_hash, p_reason)
  ON CONFLICT (address_hash) DO UPDATE SET reason = CASE WHEN excluded.reason = 'complained' THEN 'complained' ELSE public.email_suppressions_global.reason END;
END
$$;

REVOKE ALL ON FUNCTION app.info_package_send_counts(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.info_package_global_suppressed(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.add_info_package_global_suppression(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.info_package_send_counts(text) TO lobbystack_app, lobbystack_worker;
GRANT EXECUTE ON FUNCTION app.info_package_global_suppressed(text) TO lobbystack_app, lobbystack_worker;
-- Only the worker, which handles the email provider's events, adds to the deployment's list.
GRANT EXECUTE ON FUNCTION app.add_info_package_global_suppression(text, text) TO lobbystack_worker;

-- The email provider's webhook finds the business of a package email by its id, as it does a notification's.
CREATE OR REPLACE FUNCTION app.resolve_business_by_email_provider_id(p_email_provider_id text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_catalog AS $$
  SELECT business_id FROM public.notifications WHERE provider_message_id = p_email_provider_id
  UNION ALL
  SELECT business_id FROM public.operator_notification_deliveries WHERE provider_message_id = p_email_provider_id
  UNION ALL
  SELECT business_id FROM public.info_package_deliveries WHERE provider_message_id = p_email_provider_id
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION app.resolve_business_by_email_provider_id(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.resolve_business_by_email_provider_id(text) TO lobbystack_app, lobbystack_worker;

COMMENT ON TABLE public.info_package_deliveries IS 'One package email: who asked, from which call or chat, where it went, and what became of it.';
COMMENT ON COLUMN public.info_package_deliveries.recipient_hash IS 'HMAC-SHA256 of the lower-cased address, keyed from ENCRYPTION_KEY.';
COMMENT ON COLUMN public.info_package_deliveries.link_version IS 'Goes up when the link is turned off; links carry the version they were made at.';
COMMENT ON TABLE public.email_suppressions IS 'Addresses a business sends no package email to, as keyed hashes: unsubscribed, or stopped by the team.';
COMMENT ON TABLE public.email_suppressions_global IS 'Addresses no business sends a package email to: a hard bounce or a spam complaint. Read only through app functions.';
