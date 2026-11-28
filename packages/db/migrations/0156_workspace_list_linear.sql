-- The workspace list in linear time (docs/features/all-businesses.md). Every
-- signed-in page reads app.list_user_businesses for the sidebar, and the
-- business limit and account cancellation read it too (0150, 0130). As 0129
-- wrote it, each row asked whether its business was any owner's root and
-- whether it was the caller's own, and each answer walked that owner's whole
-- list again. With 500 businesses under one account that is 500 walks of 500
-- memberships, twice, and close to a second.
--
-- This version works out each owner's root once: the owners of the listed
-- businesses, then one app.root_business_id call for each of them, and one for
-- the caller. A business is a root exactly when it is the root of one of its
-- own owners, and an owner's root is a business that owner owns, so looking
-- the business up among those roots gives the same answer as before. Same
-- rows, same columns, same order, so CREATE OR REPLACE keeps its callers.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION app.list_user_businesses(p_user_id uuid)
RETURNS TABLE (
  business_id uuid,
  name text,
  slug varchar,
  role varchar,
  timezone varchar,
  business_type varchar,
  default_locale varchar,
  website_url text,
  onboarding_stage varchar,
  created_at timestamptz,
  is_root boolean,
  is_account_root boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  WITH listed AS MATERIALIZED (
    SELECT business.id, business.name, business.slug, membership.role,
      business.timezone, business.business_type, business.default_locale,
      business.website_url, business.onboarding_stage, business.created_at
    FROM public.business_memberships membership
    INNER JOIN public.businesses business ON business.id = membership.business_id
    WHERE membership.user_id = p_user_id
      AND p_user_id = app.current_user_id()
      AND membership.status = 'active'
      AND business.status = 'active'
      AND NOT EXISTS (
        SELECT 1
        FROM public.prospect_demos demo
        WHERE demo.business_id = business.id
          AND demo.operator_user_id = p_user_id
          AND demo.claimed_by_user_id IS DISTINCT FROM p_user_id
          AND (demo.status IN ('revoked', 'claimed') OR demo.expires_at <= now())
      )
  ), owners AS MATERIALIZED (
    SELECT DISTINCT owner.user_id
    FROM public.business_memberships owner
    WHERE owner.business_id IN (SELECT listed.id FROM listed)
      AND owner.role = 'business_owner'
      AND owner.status = 'active'
  ), roots AS MATERIALIZED (
    SELECT app.root_business_id(owners.user_id) AS business_id
    FROM owners
  )
  SELECT listed.id, listed.name, listed.slug, listed.role,
    listed.timezone, listed.business_type, listed.default_locale,
    listed.website_url, listed.onboarding_stage, listed.created_at,
    listed.id IN (SELECT roots.business_id FROM roots WHERE roots.business_id IS NOT NULL),
    listed.id = (SELECT app.root_business_id(p_user_id))
  FROM listed
  ORDER BY listed.name
$$;

REVOKE ALL ON FUNCTION app.list_user_businesses(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.list_user_businesses(uuid) TO lobbystack_app;
