-- What a business's public page offers its visitors: the website chat, or only
-- the Talk button, which starts a call with the receptionist in the visitor's
-- browser (docs/features/public-profile-and-qr.md). One or the other, never
-- both. Both use the website widget the page names (widget_key_id).
--
-- The column is new and holds what every page has shown until now, the chat,
-- so the release still serving while the deploy finishes shows the same page.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.business_public_profiles ADD COLUMN IF NOT EXISTS widget_mode varchar(8) NOT NULL DEFAULT 'chat';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_public_profiles_widget_mode_check') THEN
    ALTER TABLE public.business_public_profiles
      ADD CONSTRAINT business_public_profiles_widget_mode_check CHECK (widget_mode IN ('chat', 'talk'));
  END IF;
END
$$;

COMMENT ON COLUMN public.business_public_profiles.widget_mode IS 'What the page offers with its website widget: chat (the chat, with its call button) or talk (only the Talk button, a call in the browser).';
