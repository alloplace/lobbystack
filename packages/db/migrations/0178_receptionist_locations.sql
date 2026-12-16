-- A location for each receptionist (docs/features/receptionists.md#give-each-receptionist-its-location).
--
-- receptionist_locations holds at most one row per receptionist: the address
-- fields a real estate listing uses, under the names RESO and CREA's DDF give
-- them, and one free-text summary that the receptionist's chats and calls
-- read before any knowledge. A receptionist without a row answers as before,
-- with the business page's address while that page is published.
--
-- The row goes with its receptionist, which is archived, never deleted, so
-- only deleting the business removes it. The foreign key on (business_id,
-- receptionist_id) pins the receptionist to the row's own business.
--
-- The table is new and nothing reads it until a location is saved, so the
-- release still serving while the deploy finishes ignores it.
--
-- 0176 and 0177 are taken by work on other branches (onboarding's first-step
-- address and the knowledge prefill study); numbers may skip.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.receptionist_locations (
  receptionist_id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  unit_number varchar(20),
  street_number varchar(20),
  street_name varchar(200),
  city varchar(120),
  state_or_province varchar(120),
  postal_code varchar(20),
  country_code varchar(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  summary text CHECK (char_length(btrim(summary)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receptionist_locations_receptionist_fk FOREIGN KEY (business_id, receptionist_id)
    REFERENCES public.receptionist_profiles (business_id, id) ON DELETE CASCADE,
  -- A street, a city or a postal code, never only blanks.
  CONSTRAINT receptionist_locations_grounded
    CHECK (num_nonnulls(nullif(btrim(street_name), ''), nullif(btrim(city), ''), nullif(btrim(postal_code), '')) > 0),
  -- A unit or a street number only with the street it is on.
  CONSTRAINT receptionist_locations_street_parts
    CHECK (street_name IS NOT NULL OR num_nonnulls(street_number, unit_number) = 0),
  -- Canada and the United States use the two-letter codes listings use.
  CONSTRAINT receptionist_locations_region_code
    CHECK (country_code NOT IN ('CA', 'US') OR state_or_province IS NULL OR state_or_province ~ '^[A-Z]{2}$')
);
CREATE INDEX IF NOT EXISTS receptionist_locations_business_idx ON public.receptionist_locations (business_id);

ALTER TABLE public.receptionist_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receptionist_locations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS receptionist_locations_tenant_isolation ON public.receptionist_locations;
CREATE POLICY receptionist_locations_tenant_isolation ON public.receptionist_locations
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- The dashboard saves locations as the app; the v1 API, the snapshot and the public pages read and write them as the worker.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.receptionist_locations TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.receptionist_locations TO lobbystack_readonly;

COMMENT ON TABLE public.receptionist_locations IS 'Where a receptionist is: the address its chats, calls and page give, and the summary its prompts read first. At most one per receptionist; none uses the business page''s address while that page is published.';
COMMENT ON COLUMN public.receptionist_locations.unit_number IS 'RESO UnitNumber, such as 1504 or Suite 200. Only with a street name.';
COMMENT ON COLUMN public.receptionist_locations.street_number IS 'RESO StreetNumber, such as 100. Only with a street name.';
COMMENT ON COLUMN public.receptionist_locations.street_name IS 'RESO StreetName, with its direction and suffix, such as West Pender Street. Empty when the address is withheld: the postal code and city still place it.';
COMMENT ON COLUMN public.receptionist_locations.state_or_province IS 'RESO StateOrProvince: a two-letter code in Canada and the United States, elsewhere the region as written.';
COMMENT ON COLUMN public.receptionist_locations.postal_code IS 'RESO PostalCode, upper case; Canada''s as A1A 1A1.';
COMMENT ON COLUMN public.receptionist_locations.country_code IS 'RESO Country, as an ISO 3166 two-letter code.';
COMMENT ON COLUMN public.receptionist_locations.summary IS 'About this location: plain text up to 2,000 characters and 1,000 tokens, which the receptionist''s prompts read before any knowledge. Reference data for the AI, never shown on a page, and not secret.';
