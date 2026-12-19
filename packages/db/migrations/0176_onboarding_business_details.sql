-- The first onboarding step's details (docs/features/onboarding.md#name-the-business):
-- under the business name it asks for the owner's name, the street, the postal
-- code and the country, and every one of them may be left out.
--
-- The owner's name is the person the business is for: its owner, or whoever
-- its profile stands for, such as the agent of a property listing. It goes on
-- the business, beside its name.
--
-- The street, the postal code and the country are the business's address,
-- which has one home: the public page's address columns, which Settings >
-- Public profile shows and edits, and which the Autoresponders settings offer
-- as the mailing address. A page with no row takes defaults until an owner
-- saves its settings: the receptionist's summary as its description and the
-- business's newest website widget. A row the first step makes only to keep
-- the address must keep those defaults, so settings_saved tells it apart from
-- a row an owner or the API saved. Every row saved so far is one of those.
--
-- Both columns are new. The release still serving while the deploy finishes
-- never writes the owner's name, and its saves leave settings_saved at its
-- default, true, which is what they are.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS owner_name text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'businesses_owner_name_length') THEN
    ALTER TABLE public.businesses
      ADD CONSTRAINT businesses_owner_name_length CHECK (owner_name IS NULL OR char_length(owner_name) BETWEEN 1 AND 120);
  END IF;
END
$$;

COMMENT ON COLUMN public.businesses.owner_name IS 'The person the business is for, as the first onboarding step asks: its owner, or whoever its profile stands for. Null when nobody gave one.';

ALTER TABLE public.business_public_profiles ADD COLUMN IF NOT EXISTS settings_saved boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.business_public_profiles.settings_saved IS 'Whether an owner or the API saved the page settings. False on a row the first onboarding step made to keep the address: until a save, the page takes the defaults of a page with no row.';
