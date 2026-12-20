-- External QR links (docs/features/public-profile-and-qr.md#point-a-code-at-another-website).
--
-- A QR link can open a web address on another website instead of a
-- receptionist's page. Its sign still carries /q/<code>, so each scan is
-- counted per link and day like any link's, and then the visitor goes on to
-- the address. Such a link names no receptionist. While it's paused it opens
-- the business page, as every paused link does: app.resolve_entry_link gives
-- the default receptionist for a link that names none, so a printed sign
-- always reaches someone.
--
-- external_url keeps the address as the dashboard and the API tidied it:
-- https only, on a public domain name, up to 2,000 characters
-- (readExternalLinkUrl in @lobbystack/shared). The checks keep the scheme and
-- the length, and give every link either a receptionist or an address.
--
-- Nothing existing changes: every row keeps its receptionist and gets no
-- address. The release still serving while the deploy finishes reads its rows
-- as before, and would send a scan of an external link made in the meantime
-- to the business page, as a paused link's, until the new release serves.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.entry_links ADD COLUMN IF NOT EXISTS external_url text;
ALTER TABLE public.entry_links ALTER COLUMN receptionist_id DROP NOT NULL;

ALTER TABLE public.entry_links DROP CONSTRAINT IF EXISTS entry_links_external_url_check;
ALTER TABLE public.entry_links ADD CONSTRAINT entry_links_external_url_check
  CHECK (external_url IS NULL OR (external_url LIKE 'https://%' AND char_length(external_url) <= 2000));
-- Either a receptionist's page or a web address, never both and never neither.
ALTER TABLE public.entry_links DROP CONSTRAINT IF EXISTS entry_links_opens_one;
ALTER TABLE public.entry_links ADD CONSTRAINT entry_links_opens_one
  CHECK ((receptionist_id IS NULL) <> (external_url IS NULL));

COMMENT ON TABLE public.entry_links IS 'QR short links, /q/<code>: each opens one receptionist''s page or a web address on another website, or the business page when it or its receptionist is paused or archived.';
COMMENT ON COLUMN public.entry_links.receptionist_id IS 'The receptionist whose page the link opens. Null for an external link, which opens external_url.';
COMMENT ON COLUMN public.entry_links.external_url IS 'An external link''s web address, https only, which a scan opens after it is counted. Null for a link to a receptionist''s page.';
