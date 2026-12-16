-- Receptionists without a location of their own (0178) give the business
-- page's address while the page is published, which the business snapshot
-- carries as businessAddress. A snapshot built before that has no such field,
-- and nothing rebuilds it until something else about the business changes,
-- so this queues one refresh for each business whose page is published with
-- some part of an address and whose newest snapshot lacks the field. The
-- refresh waits a quarter of an hour: by then the release this one replaces,
-- whose worker would rebuild the snapshot without the field, has stopped.
-- Running this file again queues nothing new.
--
-- Queuing for every business needs a role that sees every row, like 0101.
DO $$
DECLARE
  queued integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE NOTICE 'Skipping the business address snapshot refresh: % is subject to row-level security.', current_user;
    RETURN;
  END IF;

  INSERT INTO public.outbox_messages (topic, payload, business_id, aggregate_type, aggregate_id, dedupe_key, available_at)
  SELECT
    'snapshot.refresh',
    jsonb_build_object('businessId', b.id, 'reason', 'business_address_backfill'),
    b.id,
    'business',
    b.id,
    'business:' || b.id || ':snapshot:business-address-backfill',
    now() + interval '15 minutes'
  FROM public.businesses b
  JOIN public.business_public_profiles p ON p.business_id = b.id
  -- Published with some part of an address, as snapshotBusinessAddress reads it.
  WHERE p.published
    AND COALESCE(NULLIF(btrim(p.address_line1), ''), NULLIF(btrim(p.address_line2), ''), NULLIF(btrim(p.city), ''), NULLIF(btrim(p.region), ''), NULLIF(btrim(p.postal_code), '')) IS NOT NULL
    AND (
      SELECT s.snapshot -> 'businessAddress' FROM public.business_context_snapshots s
      WHERE s.business_id = b.id
      ORDER BY s.generated_at DESC
      LIMIT 1
    ) IS NULL
  ON CONFLICT (dedupe_key) DO NOTHING;
  GET DIAGNOSTICS queued = ROW_COUNT;

  RAISE NOTICE 'Business snapshots: % refreshes queued for the business page address.', queued;
END
$$;
