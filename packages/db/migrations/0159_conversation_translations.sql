-- Translated transcripts (docs/features/translations.md).
--
-- Each business picks the language its team reads conversations in,
-- translation_locale: one of the 13 languages calls open in, or NULL for Off.
-- It starts at English for every business, existing ones too, and a
-- conversation already in that language gets no translation.
--
-- Each call turn (transcripts) and each chat or text message (messages) then
-- carries its translation into that language:
--   translation: the text translated, or NULL when it was already in that
--     language, had no words to translate or its language couldn't be told
--   translation_locale: the language translation is in; set once the row has
--     been through translation, so NULL or another language means "not yet"
--   source_locale: the ISO 639 code of the language the row was in, which
--     may be one calls don't open in, or NULL when it couldn't be told
--
-- All three are added empty, so this is metadata only on the large tables,
-- and the release still serving while the deploy finishes ignores them.
-- Retention clears a message's translation with its body, and deletes a
-- turn's with the turn.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS translation_locale varchar(8) DEFAULT 'en';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'businesses_translation_locale_check') THEN
    ALTER TABLE public.businesses
      ADD CONSTRAINT businesses_translation_locale_check CHECK (translation_locale IS NULL OR translation_locale IN ('en', 'es', 'fr', 'de', 'hi', 'ja', 'ko', 'pt', 'zh', 'it', 'uk', 'ru', 'ar'));
  END IF;
END
$$;

ALTER TABLE public.transcripts
  ADD COLUMN IF NOT EXISTS translation text,
  ADD COLUMN IF NOT EXISTS translation_locale varchar(8),
  ADD COLUMN IF NOT EXISTS source_locale varchar(8);

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS translation text,
  ADD COLUMN IF NOT EXISTS translation_locale varchar(8),
  ADD COLUMN IF NOT EXISTS source_locale varchar(8);

COMMENT ON COLUMN public.businesses.translation_locale IS 'The language the team reads conversations in: call turns and messages in another language get a translation into it. NULL turns translation off.';
COMMENT ON COLUMN public.transcripts.translation IS 'The turn translated into translation_locale; NULL when it was already in that language or could not be translated.';
COMMENT ON COLUMN public.transcripts.translation_locale IS 'The language translation is in, set once the turn has been through translation.';
COMMENT ON COLUMN public.transcripts.source_locale IS 'The ISO 639 code of the language the turn was spoken in; NULL when it could not be told.';
COMMENT ON COLUMN public.messages.translation IS 'The message translated into translation_locale; NULL when it was already in that language or could not be translated. Cleared with the body at retention.';
COMMENT ON COLUMN public.messages.translation_locale IS 'The language translation is in, set once the message has been through translation.';
COMMENT ON COLUMN public.messages.source_locale IS 'The ISO 639 code of the language the message was written in; NULL when it could not be told.';
