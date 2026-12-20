-- Each receptionist's own view of the business's snapshot
-- (docs/features/receptionists.md#each-receptionist-reads-its-own-snapshot).
--
-- business_context_snapshots keeps one snapshot holding every receptionist,
-- and each chat message and call cut one receptionist's view from it, which
-- for 50 receptionists meant reading and parsing 2.3 MB to use a few dozen
-- KB. Each refresh now also writes, in a transaction of its own after the
-- business's snapshot, the view of every active receptionist and the
-- default's, so a chat or call reads only its own row: the named
-- receptionist's, else the default's, in the business snapshot's newest
-- version. The default's view keeps the paused and archived listings it can
-- name (inactiveCandidates), so it can say which one someone came from. A
-- write never replaces a newer one, and removes the rows older than it, such
-- as a receptionist's that was paused since.
--
-- A business whose newest snapshot has no views, as one built before this
-- release, is read the way it was, from the business's snapshot. A row goes
-- with its receptionist, which is archived, never deleted, so only deleting
-- the business removes the rows; the foreign key on (business_id,
-- receptionist_id) pins the receptionist to the rows' own business.
--
-- The table is new and the release still serving while the deploy finishes
-- neither writes nor reads it.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.receptionist_context_snapshots (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  receptionist_id uuid NOT NULL,
  -- The business snapshot's version this view was cut from.
  version varchar(64) NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  snapshot jsonb NOT NULL,
  -- The business snapshot's generated_at, so a view is as new as the snapshot it was cut from.
  generated_at timestamptz NOT NULL,
  PRIMARY KEY (business_id, receptionist_id),
  CONSTRAINT receptionist_context_snapshots_receptionist_fk FOREIGN KEY (business_id, receptionist_id)
    REFERENCES public.receptionist_profiles (business_id, id) ON DELETE CASCADE
);

-- Like the business's snapshot (0002): the worker writes and reads them; the dashboard's app role may read its own business's.
ALTER TABLE public.receptionist_context_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receptionist_context_snapshots FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS receptionist_context_snapshots_tenant_isolation ON public.receptionist_context_snapshots;
CREATE POLICY receptionist_context_snapshots_tenant_isolation ON public.receptionist_context_snapshots
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.receptionist_context_snapshots TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.receptionist_context_snapshots TO lobbystack_readonly;

COMMENT ON TABLE public.receptionist_context_snapshots IS 'One receptionist''s view of the business''s newest snapshot, for its chats and calls: every active receptionist''s and the default''s. None for a version: read the business''s snapshot.';
COMMENT ON COLUMN public.receptionist_context_snapshots.version IS 'The business_context_snapshots version the view was cut from; readers use only the newest version''s views.';
COMMENT ON COLUMN public.receptionist_context_snapshots.snapshot IS 'The cut view (snapshotForReceptionist), without inactiveListing; the default''s keeps inactiveCandidates, the paused and archived listings it can name.';
COMMENT ON COLUMN public.receptionist_context_snapshots.generated_at IS 'The business snapshot''s generated_at: a view is never replaced by an older one.';

-- Views for the businesses they help most, those with more than one
-- receptionist, without waiting for their next change: one refresh each, a
-- quarter of an hour on, when the release this one replaces has stopped. A
-- business left out gets its views at its next refresh, and is read as before
-- until then. Running this file again queues nothing new. Queuing for every
-- business needs a role that sees every row, like 0101.
DO $$
DECLARE
  queued integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE NOTICE 'Skipping the receptionist views refresh: % is subject to row-level security.', current_user;
    RETURN;
  END IF;

  INSERT INTO public.outbox_messages (topic, payload, business_id, aggregate_type, aggregate_id, dedupe_key, available_at)
  SELECT
    'snapshot.refresh',
    jsonb_build_object('businessId', b.id, 'reason', 'receptionist_views_backfill'),
    b.id,
    'business',
    b.id,
    'business:' || b.id || ':snapshot:receptionist-views-backfill',
    now() + interval '15 minutes'
  FROM public.businesses b
  WHERE (SELECT count(*) FROM public.receptionist_profiles p WHERE p.business_id = b.id AND p.archived_at IS NULL) > 1
  ON CONFLICT (dedupe_key) DO NOTHING;
  GET DIAGNOSTICS queued = ROW_COUNT;

  RAISE NOTICE 'Business snapshots: % refreshes queued for receptionist views.', queued;
END
$$;
