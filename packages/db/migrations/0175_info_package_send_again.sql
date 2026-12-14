-- Info packages, the same package emailed again
-- (docs/features/info-packages.md#limits).
--
-- A person may have a package emailed to them again, as when the first email
-- was deleted, went to spam or never came. A call or a chat emails a package
-- again only to the address it went to, and one address gets 4 package emails
-- a day from a business. The domain counts both under the business's lock
-- (packages/domain/src/server/infoPackages/sending.ts), as it counts every
-- other limit. So the unique index that kept a call or a chat to one email of
-- each package goes, and only a call's request that wasn't sent stays one of
-- each package, as before. A download link a chat or a call shared keeps its
-- own index (0173's info_package_deliveries_conversation_link_unique).
--
-- Every row the release still serving while the deploy finishes writes fits:
-- it sends each package once from a call or a chat, and checks that itself.

SET LOCAL lock_timeout = '5s';

DROP INDEX IF EXISTS public.info_package_deliveries_conversation_unique;
CREATE UNIQUE INDEX IF NOT EXISTS info_package_deliveries_conversation_request_unique ON public.info_package_deliveries (business_id, conversation_id, package_id)
  WHERE conversation_id IS NOT NULL AND status = 'requested';
