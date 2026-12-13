-- Info packages, download links shown during a website call
-- (docs/features/info-packages.md#show-a-link-during-a-website-call).
--
-- A caller who asks for a package on a call from the website chat's call
-- button gets its download link in the chat window, under the call's
-- captions, with no email address. The link is a delivery with the status
-- shared, as a website chat's is (migration 0173), with the channel call and
-- the call it was shown on. A call shares each package's link once, under the
-- call's own conversation, so 0173's
-- info_package_deliveries_conversation_link_unique covers it. A phone call
-- has no screen and only emails: the domain shares a link only on a call
-- whose transport is web_voice.
--
-- The check only grows: every row the release still serving while the deploy
-- finishes writes, which is never a call's link, passes it too.

SET LOCAL lock_timeout = '5s';

-- A shared link goes to no address, when the person asked for the package or
-- said yes to it, and belongs to a website chat or a call. Deleting the chat
-- or the call erases the link (app.erase_info_package_delivery, migration
-- 0171), which then has neither.
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_shared_in_chat;
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_shared_in_chat_or_call;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_shared_in_chat_or_call
  CHECK (status <> 'shared' OR (
    request IN ('asked', 'accepted_offer')
    AND recipient_email IS NULL
    AND recipient_hash IS NULL
    AND (
      (channel = 'chat' AND (conversation_id IS NOT NULL OR erased_at IS NOT NULL))
      OR (channel = 'call' AND (call_id IS NOT NULL OR erased_at IS NOT NULL))
    )
  ));

COMMENT ON COLUMN public.info_package_deliveries.status IS 'requested: asked for on a call and not sent, waiting for the team. shared: a download link shown in a website chat, or during a call from its call button, with no email. The rest: queued, sent, delivered, bounced, complained, suppressed, failed.';
