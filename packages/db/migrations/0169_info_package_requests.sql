-- Info packages, requests that weren't sent
-- (docs/features/info-packages.md#requests-that-werent-sent).
--
-- A call's summary lists the packages a caller asked for that the receptionist
-- didn't email, most often because the address stayed unclear. Each waits as a
-- delivery with the status requested, with no address or one heard on the call
-- that nobody confirmed, until someone on the team sends it, which replaces it
-- with the team's own send, or dismisses it. The worker never sends a request,
-- and no limit counts one.
--
-- Nothing writes the new status until the release that brings it runs, and the
-- release still serving while the deploy finishes reads no request.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_status_check;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_status_check
  CHECK (status IN ('requested', 'queued', 'sent', 'delivered', 'bounced', 'complained', 'suppressed', 'failed'));

-- A request may have no address yet; everything that is sent has one.
ALTER TABLE public.info_package_deliveries ALTER COLUMN recipient_email DROP NOT NULL;
ALTER TABLE public.info_package_deliveries ALTER COLUMN recipient_hash DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'info_package_deliveries_recipient_unless_requested') THEN
    ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_recipient_unless_requested
      CHECK (status = 'requested' OR (recipient_email IS NOT NULL AND recipient_hash IS NOT NULL));
  END IF;
  -- Only a call's summary leaves requests.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'info_package_deliveries_requested_from_call') THEN
    ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_requested_from_call
      CHECK (status <> 'requested' OR (channel = 'call' AND request IN ('asked', 'accepted_offer') AND call_id IS NOT NULL));
  END IF;
END
$$;

-- What the Sent tab shows as waiting for the team.
CREATE INDEX IF NOT EXISTS info_package_deliveries_requested_idx ON public.info_package_deliveries (business_id, created_at DESC)
  WHERE status = 'requested';

-- The two limits across businesses (migration 0168) leave requests out, as they do unsent emails.
CREATE OR REPLACE FUNCTION app.info_package_send_counts(p_recipient_hash text)
RETURNS TABLE (recipient_day integer, deployment_hour integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT
    (SELECT count(*)::integer FROM public.info_package_deliveries
      WHERE recipient_hash = p_recipient_hash AND request <> 'test' AND created_at > now() - interval '1 day' AND status NOT IN ('requested', 'suppressed', 'failed')),
    (SELECT count(*)::integer FROM public.info_package_deliveries
      WHERE created_at > now() - interval '1 hour' AND status NOT IN ('requested', 'suppressed', 'failed'))
$$;

REVOKE ALL ON FUNCTION app.info_package_send_counts(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.info_package_send_counts(text) TO lobbystack_app, lobbystack_worker;

COMMENT ON COLUMN public.info_package_deliveries.status IS 'requested: asked for on a call and not sent, waiting for the team. The rest: queued, sent, delivered, bounced, complained, suppressed, failed.';
