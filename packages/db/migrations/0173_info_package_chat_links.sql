-- Info packages, download links shared in a website chat
-- (docs/features/info-packages.md#share-a-link-in-a-chat).
--
-- A visitor who asks for a package in the website chat gets its download link
-- right in the chat, with no email address, unless they ask for it by email.
-- Each link is a delivery with the status shared: no address, no email and no
-- job, but its own link, expiry, downloads and Turn link off, as an email's.
-- A chat shares each package once, beside the one email of it the chat may
-- send, so the conversation's unique index splits in two. No limit across
-- businesses and no plan allowance counts a link, since no email goes out.
--
-- info_packages.chat_link is the package's switch "Share a download link in
-- website chats", on unless the team wants the package by email only.
--
-- Nothing writes the new status until the release that brings it runs, and
-- the release still serving while the deploy finishes inserts packages with
-- the column's default and sends emails under the same index as before.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.info_packages ADD COLUMN IF NOT EXISTS chat_link boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.info_packages.chat_link IS 'Whether a website chat may share the package''s download link instead of emailing it. Off: the package goes by email only.';

ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_status_check;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_status_check
  CHECK (status IN ('requested', 'queued', 'sent', 'delivered', 'bounced', 'complained', 'suppressed', 'failed', 'shared'));

-- A link shared in a chat has no address, as a request may have none.
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_recipient_unless_requested;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_recipient_unless_requested
  CHECK (status IN ('requested', 'shared') OR erased_at IS NOT NULL OR (recipient_email IS NOT NULL AND recipient_hash IS NOT NULL));

-- Only a website chat shares links, when the visitor asked for the package or
-- said yes to it, and never to an address. Deleting the chat erases the link
-- (app.erase_info_package_delivery, migration 0171), which then has no chat.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'info_package_deliveries_shared_in_chat') THEN
    ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_shared_in_chat
      CHECK (status <> 'shared' OR (
        channel = 'chat'
        AND request IN ('asked', 'accepted_offer')
        AND recipient_email IS NULL
        AND recipient_hash IS NULL
        AND (conversation_id IS NOT NULL OR erased_at IS NOT NULL)
      ));
  END IF;
END
$$;

-- One email of each package a call or chat, as before, and one link of each package a chat.
DROP INDEX IF EXISTS public.info_package_deliveries_conversation_unique;
CREATE UNIQUE INDEX IF NOT EXISTS info_package_deliveries_conversation_unique ON public.info_package_deliveries (business_id, conversation_id, package_id)
  WHERE conversation_id IS NOT NULL AND channel <> 'dashboard' AND status <> 'shared';
CREATE UNIQUE INDEX IF NOT EXISTS info_package_deliveries_conversation_link_unique ON public.info_package_deliveries (business_id, conversation_id, package_id)
  WHERE conversation_id IS NOT NULL AND status = 'shared';

-- The two limits across businesses (migrations 0168, 0171) count emails only.
CREATE OR REPLACE FUNCTION app.info_package_send_counts(p_recipient_hash text)
RETURNS TABLE (recipient_day integer, deployment_hour integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT
    (SELECT count(*)::integer FROM public.info_package_deliveries
      WHERE recipient_hash = p_recipient_hash::char(64) AND request <> 'test' AND created_at > now() - interval '1 day' AND status NOT IN ('requested', 'shared', 'suppressed', 'failed')),
    (SELECT count(*)::integer FROM public.info_package_deliveries
      WHERE created_at > now() - interval '1 hour' AND status NOT IN ('requested', 'shared', 'suppressed', 'failed'))
$$;

REVOKE ALL ON FUNCTION app.info_package_send_counts(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.info_package_send_counts(text) TO lobbystack_app, lobbystack_worker;

COMMENT ON COLUMN public.info_package_deliveries.status IS 'requested: asked for on a call and not sent, waiting for the team. shared: a download link shown in a website chat, with no email. The rest: queued, sent, delivered, bounced, complained, suppressed, failed.';
