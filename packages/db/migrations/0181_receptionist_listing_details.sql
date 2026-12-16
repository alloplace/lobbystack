-- A listing's typed details on its location (docs/features/receptionists.md#give-a-listing-its-details).
--
-- The facts a listing card, its schema.org data and a search by price or
-- bedrooms need, beside the address, under the names RESO and CREA's DDF give
-- them: the asking price with its currency, the status, bedrooms, bathrooms,
-- the living area with its units, the year built and the MLS® number. Every
-- brand has them; RealInfoBot's dialog shows them. They need the address the
-- row already requires.
--
-- The columns are new and empty, so the release still serving while the
-- deploy finishes reads its rows as before, and nothing needs a snapshot
-- refresh until a detail is saved, which queues one.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.receptionist_locations
  ADD COLUMN IF NOT EXISTS list_price numeric(14,2),
  ADD COLUMN IF NOT EXISTS list_price_currency varchar(3),
  ADD COLUMN IF NOT EXISTS standard_status varchar(30),
  ADD COLUMN IF NOT EXISTS bedrooms_total smallint,
  ADD COLUMN IF NOT EXISTS bathrooms_total_integer smallint,
  ADD COLUMN IF NOT EXISTS living_area numeric(10,2),
  ADD COLUMN IF NOT EXISTS living_area_units varchar(13),
  ADD COLUMN IF NOT EXISTS year_built smallint,
  ADD COLUMN IF NOT EXISTS listing_id varchar(40);

ALTER TABLE public.receptionist_locations DROP CONSTRAINT IF EXISTS receptionist_locations_listing_details;
ALTER TABLE public.receptionist_locations ADD CONSTRAINT receptionist_locations_listing_details CHECK (
  (list_price IS NULL OR list_price > 0)
  AND (list_price_currency IS NULL OR list_price_currency ~ '^[A-Z]{3}$')
  AND (standard_status IS NULL OR standard_status IN ('coming_soon', 'active', 'active_under_contract', 'pending', 'closed', 'hold', 'withdrawn', 'expired', 'canceled'))
  AND (bedrooms_total IS NULL OR bedrooms_total BETWEEN 0 AND 99)
  AND (bathrooms_total_integer IS NULL OR bathrooms_total_integer BETWEEN 0 AND 99)
  AND (living_area IS NULL OR living_area > 0)
  AND (living_area_units IS NULL OR living_area_units IN ('square_feet', 'square_meters'))
  AND (year_built IS NULL OR year_built BETWEEN 1000 AND 2100)
  AND (listing_id IS NULL OR char_length(btrim(listing_id)) > 0)
);
-- A price is in a currency, and an area in its units: each is set exactly when the other is.
ALTER TABLE public.receptionist_locations DROP CONSTRAINT IF EXISTS receptionist_locations_price_currency;
ALTER TABLE public.receptionist_locations ADD CONSTRAINT receptionist_locations_price_currency CHECK ((list_price IS NULL) = (list_price_currency IS NULL));
ALTER TABLE public.receptionist_locations DROP CONSTRAINT IF EXISTS receptionist_locations_area_units;
ALTER TABLE public.receptionist_locations ADD CONSTRAINT receptionist_locations_area_units CHECK ((living_area IS NULL) = (living_area_units IS NULL));

COMMENT ON COLUMN public.receptionist_locations.list_price IS 'RESO ListPrice: the asking price, in list_price_currency. Only the asking price: never a valuation.';
COMMENT ON COLUMN public.receptionist_locations.list_price_currency IS 'ISO 4217 code of list_price, such as CAD. Set exactly when list_price is.';
COMMENT ON COLUMN public.receptionist_locations.standard_status IS 'RESO StandardStatus in snake case: coming_soon, active, active_under_contract, pending, closed (sold), hold, withdrawn, expired or canceled.';
COMMENT ON COLUMN public.receptionist_locations.bedrooms_total IS 'RESO BedroomsTotal.';
COMMENT ON COLUMN public.receptionist_locations.bathrooms_total_integer IS 'RESO BathroomsTotalInteger.';
COMMENT ON COLUMN public.receptionist_locations.living_area IS 'RESO LivingArea, in living_area_units. Set exactly when the units are.';
COMMENT ON COLUMN public.receptionist_locations.living_area_units IS 'RESO LivingAreaUnits in snake case: square_feet or square_meters.';
COMMENT ON COLUMN public.receptionist_locations.year_built IS 'RESO YearBuilt.';
COMMENT ON COLUMN public.receptionist_locations.listing_id IS 'RESO ListingId: the listing''s number on its MLS® system.';
