-- Info packages, the email's text in other languages
-- (docs/features/info-packages.md#the-text-in-other-languages).
--
-- A package keeps its subject and text in up to the four languages the
-- email's fixed words come in, besides its main text: an object keyed by
-- language (en, fr, es, sr), each with its own subject and text. A person
-- whose language has its own text gets it; everyone else gets the main text.
--
-- The column has a default, so the release still serving while the deploy
-- finishes keeps writing packages as before.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.info_packages ADD COLUMN IF NOT EXISTS email_translations jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.info_packages DROP CONSTRAINT IF EXISTS info_packages_email_translations_check;
ALTER TABLE public.info_packages ADD CONSTRAINT info_packages_email_translations_check
  CHECK (jsonb_typeof(email_translations) = 'object' AND email_translations - ARRAY['en', 'fr', 'es', 'sr'] = '{}'::jsonb);

COMMENT ON COLUMN public.info_packages.email_translations IS
  'The email''s subject and text in other languages, keyed by en, fr, es or sr: {"fr": {"subject": "...", "body": "..."}}. A delivery in a language without its own text gets email_subject and email_body.';
