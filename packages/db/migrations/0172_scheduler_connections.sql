-- Services that book in Cal.com or Calendly (docs/features/calendar-integrations.md).
--
-- scheduler_connections holds a business's connected Cal.com or Calendly
-- account: its OAuth tokens and webhook key, sealed with ENCRYPTION_KEY like
-- a calendar's, the webhook subscription, and the staff entry its bookings'
-- copies carry. A business has one live connection per scheduler; a
-- disconnected one stays, without its tokens, for the bookings it made.
--
-- scheduler_service_links says which service books in which event type. A
-- service books in one at most; every other service books in LobbyStack as
-- before.
--
-- scheduler_bookings marks the appointments LobbyStack booked in a scheduler
-- with the scheduler's ids, so cancelling or moving one reaches the
-- scheduler, and the scheduler's own changes reach the copy.
--
-- All three tables are new, and nothing reads them until a business connects
-- a scheduler, so the release still serving while the deploy finishes ignores
-- them.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.scheduler_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  provider varchar(16) NOT NULL CHECK (provider IN ('calcom', 'calendly')),
  connected_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  external_account_id text NOT NULL,
  account_name text,
  account_email text,
  account_timezone varchar(80),
  external_organization_id text,
  encrypted_access_token text,
  encrypted_refresh_token text,
  token_expires_at timestamptz,
  webhook_id text,
  encrypted_webhook_secret text,
  placeholder_staff_id uuid REFERENCES public.staff(id) ON DELETE SET NULL,
  status varchar(16) NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'error', 'disconnected')),
  last_error text,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS scheduler_connections_business_id_unique ON public.scheduler_connections (business_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS scheduler_connections_live_unique ON public.scheduler_connections (business_id, provider) WHERE status <> 'disconnected';
CREATE INDEX IF NOT EXISTS scheduler_connections_placeholder_idx ON public.scheduler_connections (placeholder_staff_id) WHERE placeholder_staff_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.scheduler_service_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  external_event_type_id text NOT NULL,
  event_type_name text NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  needs_email boolean NOT NULL DEFAULT false,
  booking_url text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scheduler_service_links_connection_fk FOREIGN KEY (business_id, connection_id)
    REFERENCES public.scheduler_connections (business_id, id) ON DELETE CASCADE
);
-- A service books in one event type at most.
CREATE UNIQUE INDEX IF NOT EXISTS scheduler_service_links_service_unique ON public.scheduler_service_links (business_id, service_id);
CREATE INDEX IF NOT EXISTS scheduler_service_links_connection_idx ON public.scheduler_service_links (connection_id);

CREATE TABLE IF NOT EXISTS public.scheduler_bookings (
  appointment_id uuid PRIMARY KEY REFERENCES public.appointments(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  provider varchar(16) NOT NULL CHECK (provider IN ('calcom', 'calendly')),
  external_booking_id text NOT NULL,
  external_invitee_id text,
  cancel_url text,
  reschedule_url text,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scheduler_bookings_connection_fk FOREIGN KEY (business_id, connection_id)
    REFERENCES public.scheduler_connections (business_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS scheduler_bookings_external_unique ON public.scheduler_bookings (connection_id, external_booking_id);
CREATE INDEX IF NOT EXISTS scheduler_bookings_invitee_idx ON public.scheduler_bookings (connection_id, external_invitee_id) WHERE external_invitee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS scheduler_bookings_business_idx ON public.scheduler_bookings (business_id);

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['scheduler_connections', 'scheduler_service_links', 'scheduler_bookings'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', name || '_tenant_isolation', name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I
         USING (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))
         WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))',
      name || '_tenant_isolation', name);
    -- The dashboard connects and links as the app. The receptionist, the v1 API, webhooks and the worker book and follow bookings as the worker.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO lobbystack_app, lobbystack_worker', name);
    EXECUTE format('GRANT SELECT ON public.%I TO lobbystack_readonly', name);
  END LOOP;
END
$$;

COMMENT ON TABLE public.scheduler_connections IS 'A business''s connected Cal.com or Calendly account. One live connection per scheduler per business; a disconnected one keeps no tokens.';
COMMENT ON COLUMN public.scheduler_connections.external_account_id IS 'The account in the scheduler: Cal.com''s user id, or Calendly''s user URI.';
COMMENT ON COLUMN public.scheduler_connections.external_organization_id IS 'Calendly''s organization URI, which its webhook subscriptions name. Null for Cal.com.';
COMMENT ON COLUMN public.scheduler_connections.webhook_id IS 'The scheduler''s id for the webhook that reports cancellations and moves. Null until one is set up.';
COMMENT ON COLUMN public.scheduler_connections.encrypted_webhook_secret IS 'The key the scheduler signs this connection''s webhooks with, sealed with ENCRYPTION_KEY.';
COMMENT ON COLUMN public.scheduler_connections.placeholder_staff_id IS 'An inactive staff entry, named after the scheduler, that copies of its bookings carry, since the scheduler picks the host.';
COMMENT ON COLUMN public.scheduler_connections.status IS 'connected; error when the scheduler refused the grant, so the receptionist takes requests until an owner connects again; disconnected.';
COMMENT ON COLUMN public.scheduler_connections.last_checked_at IS 'When the worker last compared the copies of its bookings with the scheduler.';
COMMENT ON TABLE public.scheduler_service_links IS 'Which service books in which event type of a connected scheduler. A service books in one at most.';
COMMENT ON COLUMN public.scheduler_service_links.external_event_type_id IS 'Cal.com''s event type id, or Calendly''s event type URI.';
COMMENT ON COLUMN public.scheduler_service_links.needs_email IS 'Whether a booking needs the person''s email address, which the receptionist then asks for.';
COMMENT ON COLUMN public.scheduler_service_links.details IS 'What a booking sends besides the person, read from the event type when it was linked: the location, and the phone number the event type asks for.';
COMMENT ON TABLE public.scheduler_bookings IS 'The appointments LobbyStack booked in a scheduler, with the scheduler''s ids for each.';
COMMENT ON COLUMN public.scheduler_bookings.external_booking_id IS 'Cal.com''s booking uid, or Calendly''s scheduled event URI.';
COMMENT ON COLUMN public.scheduler_bookings.external_invitee_id IS 'Calendly''s invitee URI: the person''s place in the event. Null for Cal.com.';
COMMENT ON COLUMN public.scheduler_bookings.cancelled_at IS 'When the scheduler''s booking was cancelled, at LobbyStack''s request or in the scheduler. Null while it stands.';
