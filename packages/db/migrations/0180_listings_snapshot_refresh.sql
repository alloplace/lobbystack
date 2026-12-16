-- Where receptionists are listings (brand.json's receptionistsAreListings),
-- a business snapshot keeps the archived listings it can name to someone who
-- came through one's sign, page or number (archivedReceptionists), and an
-- article chosen only for archived receptionists, or for none, goes to no
-- receptionist instead of the default one. Both are written when a snapshot
-- is built, and nothing rebuilds one built before that until something else
-- about the business changes, so this queues one refresh for each business
-- with an archived receptionist or such an article. A migration can't tell
-- the brand, so it queues them on every brand, where the refresh builds the
-- snapshot it had. The refresh waits a quarter of an hour: by then the
-- release this one replaces, whose worker would build the snapshot the old
-- way, has stopped. Running this file again queues nothing new.
--
-- Queuing for every business needs a role that sees every row, like 0101.

COMMENT ON COLUMN public.knowledge_documents.audience IS 'everyone: every receptionist may use it. chosen: only the receptionists in knowledge_document_receptionists; with none of them left that isn''t archived, the default one, or no receptionist where the brand''s receptionists are listings.';
COMMENT ON COLUMN public.knowledge_snippets.audience IS 'everyone: every receptionist may use it. chosen: only the receptionists in knowledge_snippet_receptionists; with none of them left that isn''t archived, the default one, or no receptionist where the brand''s receptionists are listings.';

DO $$
DECLARE
  queued integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE NOTICE 'Skipping the listings snapshot refresh: % is subject to row-level security.', current_user;
    RETURN;
  END IF;

  INSERT INTO public.outbox_messages (topic, payload, business_id, aggregate_type, aggregate_id, dedupe_key, available_at)
  SELECT
    'snapshot.refresh',
    jsonb_build_object('businessId', b.id, 'reason', 'listings_backfill'),
    b.id,
    'business',
    b.id,
    'business:' || b.id || ':snapshot:listings-backfill',
    now() + interval '15 minutes'
  FROM public.businesses b
  WHERE EXISTS (
      SELECT 1 FROM public.receptionist_profiles p
      WHERE p.business_id = b.id AND p.archived_at IS NOT NULL
    )
    -- Chosen, and for no receptionist that isn't archived, as the snapshot's ranking reads it.
    OR EXISTS (
      SELECT 1 FROM public.knowledge_snippets a
      WHERE a.business_id = b.id AND a.active AND a.audience = 'chosen'
        AND NOT EXISTS (
          SELECT 1 FROM public.knowledge_snippet_receptionists l
          JOIN public.receptionist_profiles p ON p.business_id = l.business_id AND p.id = l.receptionist_id AND p.archived_at IS NULL
          WHERE l.business_id = a.business_id AND l.snippet_id = a.id
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.knowledge_documents a
      WHERE a.business_id = b.id AND a.active AND a.audience = 'chosen'
        AND NOT EXISTS (
          SELECT 1 FROM public.knowledge_document_receptionists l
          JOIN public.receptionist_profiles p ON p.business_id = l.business_id AND p.id = l.receptionist_id AND p.archived_at IS NULL
          WHERE l.business_id = a.business_id AND l.document_id = a.id
        )
    )
  ON CONFLICT (dedupe_key) DO NOTHING;
  GET DIAGNOSTICS queued = ROW_COUNT;

  RAISE NOTICE 'Business snapshots: % refreshes queued for listings.', queued;
END
$$;
