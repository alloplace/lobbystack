-- Industry starter knowledge (docs/features/starter-knowledge.md): the last
-- onboarding step asks what kind of business it is, and the worker loads that
-- industry's reviewed starter knowledge (guides, FAQs, safety rules and
-- suggested services) through the same functions an upload and an FAQ take.
--
-- 1. businesses.industry keeps the industry picked, a fact about the business
--    that outlives its starter knowledge.
-- 2. starter_knowledge_loads has a row each time a template is applied: which
--    industry, version and language, how far it got, and who asked from where.
--    A partial unique index allows one live load per business; a removed or
--    replaced load stays for its history.
-- 3. starter_knowledge_items has a row for each document, FAQ, text entry,
--    rule or service a load wrote, with the SHA-256 of what it wrote, so an
--    item the owner hasn't touched can follow a new template version or new
--    business facts while one they changed stays theirs.
-- 4. app.list_starter_knowledge_upgrades finds, across businesses, those an
--    operator's upgrade to an industry's new template version takes.
--
-- An item names its target by kind and id rather than by a foreign key: it
-- may be any of four tables, and the owner deleting a starter article must
-- leave the item behind as a trace, not fail. Every reader joins on the
-- business too, and row security keeps each business to its own rows.
--
-- Nothing existing is dropped or made NOT NULL, so a release still serving
-- during the deploy is unaffected.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS industry varchar(64);

COMMENT ON COLUMN public.businesses.industry IS 'The industry picked at onboarding or on the Knowledge page, such as plumbing (packages/starter-knowledge). Null until one is picked. business_type is a different, older field that API clients write their own values to.';

CREATE TABLE IF NOT EXISTS public.starter_knowledge_loads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  industry varchar(64) NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  locale varchar(8) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'loading', 'loaded', 'partial', 'failed', 'removed', 'replaced')),
  origin varchar(16) NOT NULL CHECK (origin IN ('onboarding', 'knowledge_page', 'api', 'upgrade')),
  requested_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  error text,
  outcome jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewed_at timestamptz,
  loaded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.starter_knowledge_loads IS 'One row each time an industry''s starter knowledge is applied to a business. At most one is live (queued, loading, loaded, partial or failed); removed and replaced loads stay as history.';
COMMENT ON COLUMN public.starter_knowledge_loads.version IS 'The template version applied, from its industry.yaml.';
COMMENT ON COLUMN public.starter_knowledge_loads.locale IS 'The template language applied: the business''s call language where the template has it, else en.';
COMMENT ON COLUMN public.starter_knowledge_loads.status IS 'queued, loading, loaded, partial (some items failed, as at the plan''s knowledge limit), failed, removed (the owner removed it) or replaced (another industry or version took its place).';
COMMENT ON COLUMN public.starter_knowledge_loads.origin IS 'Where it was asked for: onboarding, knowledge_page, api, or upgrade (an operator''s starter upgrade).';
COMMENT ON COLUMN public.starter_knowledge_loads.outcome IS 'What the load did, for the Knowledge page and lobbystack starter status: counts written, kept and deleted, the owner''s items it left alone, and what failed.';
COMMENT ON COLUMN public.starter_knowledge_loads.reviewed_at IS 'When an owner or admin marked the starter knowledge reviewed. Until then the Knowledge page asks for a review.';

CREATE UNIQUE INDEX IF NOT EXISTS starter_knowledge_loads_live_unique
  ON public.starter_knowledge_loads (business_id)
  WHERE status IN ('queued', 'loading', 'loaded', 'partial', 'failed');
CREATE INDEX IF NOT EXISTS starter_knowledge_loads_business_created_idx
  ON public.starter_knowledge_loads (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.starter_knowledge_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  load_id uuid NOT NULL REFERENCES public.starter_knowledge_loads(id) ON DELETE CASCADE,
  item_key varchar(200) NOT NULL,
  target_kind varchar(16) NOT NULL CHECK (target_kind IN ('document', 'snippet', 'rule', 'service')),
  target_id uuid NOT NULL,
  storage_object_id uuid,
  managed boolean NOT NULL DEFAULT false,
  version integer NOT NULL CHECK (version > 0),
  content_sha256 char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.starter_knowledge_items IS 'Each document, FAQ, text entry, rule or service a starter knowledge load wrote. An item whose target is gone, changed or switched off was touched by the owner and stays theirs.';
COMMENT ON COLUMN public.starter_knowledge_items.item_key IS 'The item''s key in the template, such as file:guides/03-urgent-problems.md or faq:burst-pipe, the same in every language and version.';
COMMENT ON COLUMN public.starter_knowledge_items.target_kind IS 'document (knowledge_documents), snippet (knowledge_snippets: FAQs and text entries), rule (agent_rules) or service (services).';
COMMENT ON COLUMN public.starter_knowledge_items.target_id IS 'The row written, in the table target_kind names. No foreign key: the owner may delete it, which leaves this row as the trace.';
COMMENT ON COLUMN public.starter_knowledge_items.storage_object_id IS 'For a document, the stored file the loader wrote.';
COMMENT ON COLUMN public.starter_knowledge_items.managed IS 'A managed answer (contact, hours, location, kind of business), rewritten when the business''s facts change while untouched.';
COMMENT ON COLUMN public.starter_knowledge_items.content_sha256 IS 'The SHA-256 of what the loader wrote, to tell an untouched item from one the owner changed.';

CREATE UNIQUE INDEX IF NOT EXISTS starter_knowledge_items_load_key_unique
  ON public.starter_knowledge_items (load_id, item_key);
CREATE INDEX IF NOT EXISTS starter_knowledge_items_business_target_idx
  ON public.starter_knowledge_items (business_id, target_id);

-- A business's rows, with the policy every tenant table has. The app records
-- loads and removes items; the worker writes both.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['starter_knowledge_loads', 'starter_knowledge_items'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_isolation', table_name);
    EXECUTE format('CREATE POLICY %I ON public.%I USING (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id))) WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))', table_name || '_tenant_isolation', table_name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', table_name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO lobbystack_app, lobbystack_worker', table_name);
    EXECUTE format('GRANT SELECT ON public.%I TO lobbystack_readonly', table_name);
  END LOOP;
END
$$;

-- The businesses an operator's upgrade takes (POST /starter-knowledge/upgrades,
-- lobbystack starter upgrade): those whose live starter knowledge for the
-- industry is on an older template version, or in another language than the
-- template now gives their calls, oldest first. A load still being added waits
-- for the next run, and so does a business whose upgrade an earlier run queued
-- for later (its knowledge.upgradeStarter job not yet sent to the worker), so
-- the next run takes the businesses after it. Row security keeps each
-- business to its own rows, so the API reads across them only through this
-- function, which only lobbystack_worker may run, as with the platform's
-- business listing (0093).
CREATE OR REPLACE FUNCTION app.list_starter_knowledge_upgrades(p_industry text, p_version integer, p_languages text[], p_limit integer)
RETURNS TABLE (business_id uuid, name text, version integer, locale varchar, default_locale varchar)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT load.business_id, business.name, load.version, load.locale, business.default_locale
  FROM public.starter_knowledge_loads load
  JOIN public.businesses business ON business.id = load.business_id
  WHERE load.industry = p_industry
    AND load.status IN ('loaded', 'partial', 'failed')
    AND business.status = 'active'
    -- Inside SECURITY DEFINER current_user is the owner, so read the setting itself.
    AND current_setting('app.actor_type', true) = 'worker'
    -- The template's language for the business's calls: its own where the template has it, else English.
    AND (load.version < p_version OR load.locale <> CASE WHEN lower(left(business.default_locale, 2)) = ANY (p_languages) THEN lower(left(business.default_locale, 2)) ELSE 'en' END)
    AND NOT EXISTS (
      SELECT 1 FROM public.outbox_messages message
      WHERE message.business_id = load.business_id
        AND message.topic = 'knowledge.upgradeStarter'
        AND message.published_at IS NULL
        AND message.dead_lettered_at IS NULL
    )
  ORDER BY load.created_at, load.business_id
  -- The API bounds the run; this only refuses a zero or negative limit.
  LIMIT GREATEST(p_limit, 1)
$$;

REVOKE ALL ON FUNCTION app.list_starter_knowledge_upgrades(text, integer, text[], integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.list_starter_knowledge_upgrades(text, integer, text[], integer) TO lobbystack_worker;
