-- Info packages by text (docs/features/info-packages.md#give-a-package-by-text).
--
-- A customer who texts the business can ask the receptionist for a package
-- where the app lets the receptionist answer texts
-- (docs/roadmap/sms-ai-replies.md). The receptionist texts the package's
-- download link back at the end of its reply, with no email address, or
-- emails the package to an address the customer typed and confirmed. Both are
-- deliveries of the new channel text, under the text conversation. A texted
-- link is shared as a website chat's is (migration 0173): the status shared,
-- no address, and once a package a conversation, which 0173's
-- info_package_deliveries_conversation_link_unique covers. An email asked for
-- by text counts toward the same limits as a call's or a chat's.
--
-- The checks only grow: every row the release still serving while the deploy
-- finishes writes, which is never a text's, passes them too.

SET LOCAL lock_timeout = '5s';

-- 0168's inline check, which PostgreSQL named info_package_deliveries_channel_check.
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_channel_check;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_channel_check
  CHECK (channel IN ('call', 'chat', 'text', 'dashboard'));

-- A shared link goes to no address, when the person asked for the package or
-- said yes to it, and belongs to a website chat, a call or a text
-- conversation. Deleting the chat, the call or the conversation erases the
-- link (app.erase_info_package_delivery, migration 0171), which then has
-- neither.
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_shared_in_chat_or_call;
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_shared_in_conversation;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_shared_in_conversation
  CHECK (status <> 'shared' OR (
    request IN ('asked', 'accepted_offer')
    AND recipient_email IS NULL
    AND recipient_hash IS NULL
    AND (
      (channel IN ('chat', 'text') AND (conversation_id IS NOT NULL OR erased_at IS NOT NULL))
      OR (channel = 'call' AND (call_id IS NOT NULL OR erased_at IS NOT NULL))
    )
  ));

COMMENT ON COLUMN public.info_package_deliveries.channel IS 'Where it was asked for: call, chat (a website chat), text (a text conversation), or dashboard for the team''s own sends and tests.';
COMMENT ON COLUMN public.info_package_deliveries.status IS 'requested: asked for on a call and not sent, waiting for the team. shared: a download link shown in a website chat, during a call from its call button, or texted in a reply, with no email. The rest: queued, sent, delivered, bounced, complained, suppressed, failed.';
