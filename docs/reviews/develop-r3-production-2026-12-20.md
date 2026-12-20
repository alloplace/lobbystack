# Review `develop/r3` before production: performance and design

On 2026-12-20 the maintainer asked for a review of `develop/r3` before it goes to production: technical investigations to make sure the latest changes bring no performance problem, and one more evaluation of the latest design decisions. `develop/r3` at `66ca6da5` is 263 commits and 1,070 files ahead of `releases/r3` at `3355095e`, the branch production builds: the info packages and calendars of fork PR #312, typing and web links during a call (#319, #324), the locations and listings of #346, the AI replies to texts of #364 and AlloPlace's storage (#365). This page keeps how it was measured, the numbers and the verdict.

## Know the answer

Go. Nothing `develop/r3` adds slows a call, a chat, a text or a page enough for a person to notice, and its 25 migrations apply in 0.24 s on a copy of production's schema seeded with 2,000 businesses and 2.1 million messages. Deploy it with the new switches off, in the order under [deploy it](#deploy-it).

Three things to settle, none of them a performance problem:

1. **The address in appointment texts.** Every appointment text gains the business's address and phone on deploy ([SMS](../features/sms.md#put-the-address-and-phone-in-appointment-texts)). With no mailing address saved, the address comes from the business page even when the page is unpublished, so a home address typed there would go out. The maintainer chose the same day to keep it and to add a mailing address field outside packages later ([decisions](../project/decisions.md#choose-what-to-build)).
2. **RealInfoBot.** `ca.realinfobot.com` should take this only once its listings have addresses and `BRAND_REQUIRED=true` is set on its admin and worker.
3. **AI text replies at volume.** They share the worker's default queue with live dashboard updates and alerts. That is fine for a few businesses; they need a queue of their own before many businesses switch **Answer texts** on.

## Know what changes for production

| Feature | Switch | Right after deploy |
| --- | --- | --- |
| Info packages (**Autoresponders**): documents sent by email or text, links in chats and calls | `PACKAGES_ENABLED` | Off |
| Outlook, Cal.com and Calendly booking | `MICROSOFT_*`, `CALCOM_*`, `CALENDLY_*` | Hidden until set |
| Locations and RealInfoBot listings, the owner's name and address at sign-up, AI settings per receptionist, QR links to other websites, QR codes and Analytics in the sidebar | None | On |
| AI replies to texts: **Answer texts**, **Take over** and **Resume AI**, reply allowances | `AI_TEXT_REPLIES_ENABLED` (pictures: `AI_TEXT_REPLIES_PICTURES`) | Off |
| The opt-out words REVOKE, OPT OUT and ARRÊT (with a French confirmation), AIDE for help, team alerts stopped by text | None | On |
| The address and phone at the end of appointment texts | None | On |
| Typing into a call from the website chat, web links in the chat window during a call | None | On |
| AlloPlace's storage: Starter 25 MB, Pro 50 MB | `pnpm billing apply` | After the apply |

`releases/r3` holds the same files `develop/r3` had at `d9402b7a`, and its five commits of its own are merge commits, so the move has no conflicts.

## Know how it was done

Production's code (`releases/r3`, checked out in a worktree) and `develop/r3`'s code ran from source against the same data, in a cloud container with PostgreSQL 16 and Redis.

- **Data:** 2,000 businesses, 3,000 users, 2.12 million messages, about 100,000 calls and 200,000 sent outbox rows, 1.1 GB in all. One very large business has 30,000 contacts, 60,000 conversations, 420,000 messages and 300 listing receptionists, 100 of them archived. Every fifth business has 2 extra receptionists; the typical business below is one of those.
- **Before and after:** production's numbers come from the database at production's last migration, `0166`. `develop/r3`'s migrator then upgraded a copy to `0193`, seeded with text replies on for every business, two info packages each, the 300 listings' locations and 62,615 past replies.
- **Numbers:** the median (p50) and the 95th percentile (p95) of repeated runs, in milliseconds, with `pg_stat_statements` and `auto_explain` on.
- **Limits:** one machine, so no network time; no real model, Twilio or OpenAI call, so a reply's model time isn't in these numbers. CI runs the database tests on PostgreSQL 16 and 18.

The scripts that timed each path were scratch and aren't kept. They called `receiveInboundSms`, `loadTextReplyWork`, `holdTextReplyUsage`, `textCodeInTransaction`, `findListedReceptionists`, `getPublicProfilePage`, `followEntryLink`, `getCachedReceptionistSnapshot`, `refreshBusinessSnapshot` and `listConversationsInTransaction` directly, and the new step of the privacy sweep as SQL.

## Know the migrations

All 25 (`0167` to `0176`, `0178` to `0184` and `0186` to `0193`; `0177` and `0185` were never used) ran in 0.24 s on the seeded copy. The slowest took 63 ms (`0180`) and 47 ms (`0179`).

- **Locks:** 23 of the 25 files set `lock_timeout = '5s'`, so a busy table makes the migrate stop cleanly instead of holding up requests behind it; `0187` also sets `statement_timeout = '120s'`. The other two, `0179` and `0180`, only insert snapshot refreshes into the outbox.
- **No rewrites:** no index is built on an existing table, new columns have defaults or allow nulls, and the checks they validate cover new or small tables (`businesses`, `entry_links`, the billing pack tables).
- **Backfills:** `0179`, `0180` and `0183` queue a `snapshot.refresh` for each business that needs one, due 15 minutes after the migrate: 1,736 on this data (1,334, 1 and 401), about half a minute of worker time at the measured 18 ms each.
- **Production's code on the new schema:** none is a contract migration. Production's code reads columns by name and ignores the new tables, and its worker marks the three new job types (`sms.answer`, `sms.deleteMedia`, `package.send`) as failed rather than crashing. A rollback can leave the database as it is ([part 7.5 of the guide](../deployment/guide/part-7-operations.md#75-roll-back-a-bad-release)).

## Know the numbers

Every path a person waits on stays under 25 ms at the median, except the **Messages** list of a 60,000-conversation business, which took 1.3 s before `develop/r3` too.

| Path | Business | `releases/r3`, ms p50 (p95) | `develop/r3`, ms p50 (p95) |
| --- | --- | --- | --- |
| Text received (Twilio's webhook, which waits up to 15 s) | Very large | 10.4 (25.4) | 20.8 (33.5), replies on |
| Text received | Typical | 17.2 (22.6) | 18.7 (22.2), replies on |
| The reply job's own database work (new) | Very large / typical | None | 10.2 / 7.6, plus 3.0 to hold the allowance |
| Public business page | Very large | 5.0 | 9.7 |
| Public business page | Typical | 3.3 | 4.6 |
| A listing's page | Very large | 5.9 | 11.7 |
| QR code scan | Very large | 3.0 | 3.8 |
| Receptionist's context, read without the cache | Very large, a listing | 7.0 (9.1) | 2.0 (4.3) |
| Receptionist's context, read without the cache | Typical | 1.7 (2.3) | 1.0 (1.2) |
| Snapshot refresh, after any settings change | Very large, 300 listings | 37.7 (96.8) | 215.8 (336.9) |
| Snapshot refresh | Typical | 19.9 (22.1) | 18.3 (21.9) |
| **Messages** list, first 50 | Very large | 1,331.7 | 1,347.5 (1,524.5) |
| **Messages** list, first 50 | Typical | 13.2 | 13.9 |
| Hourly privacy sweep, the new step for texts' pictures | Very large / typical | None | 50 to 70 / 1.2 |

Also on `develop/r3`: 80 texts at once to one business from 40 phones finished in 0.48 s, with no errors or deadlocks. On a day with 50,000 answered replies, the deployment-wide daily count takes 22 ms, and every statement on the text path averages under 1 ms.

## Know what calls, chats and texts cost

The model's instructions grow 7 to 10% for a typical business and about 30% for a RealInfoBot listing; the database work around a call, a chat or a text grows by a few milliseconds.

| Instructions | `releases/r3`, characters | `develop/r3`, characters | Change |
| --- | --- | --- | --- |
| Typical business, web chat | 7,473 | 8,184 | +9.5% |
| Typical business, live call | 9,290 | 9,934 | +7% |
| Listing, web chat | 11,296 | 14,972 | +33%, about 900 tokens |
| Listing, live call | 13,102 | 16,880 | +29% |

- **What grew:** mostly the receptionist's location facts and the new tools' descriptions. The model reads them on every turn, so each turn costs a little more input. Whether answers changed is what the voice eval on a real model shows.
- **Text received:** Twilio's webhook does about 10 ms more for a very large business: the listing code lookup (2.9 ms), the `text.received` event and the reply's preparation. It stays under 35 ms at p95.
- **The reply job:** its own database work is about 15 ms. The model runs outside any database transaction and stops at 45 s (`TEXT_REPLY_TIMEOUT_MS`).
- **During a call:** the chat window asks for web links at most every 1.5 s while the receptionist speaks. Each ask is a signed token check, up to two indexed reads when packages are on, and one Redis read.
- **Pictures in texts:** read only with `AI_TEXT_REPLIES_PICTURES`, at most 3 a text and 5 MB each. The dashboard fetches a picture from Twilio each time someone views it, limited to 600 views a person and 3,000 a business an hour.
- **Appointment texts:** with a 70-character address and the phone added, they still fit in 2 segments in English and French.

## Know the background work

The one limit worth acting on is the worker queue that AI text replies share; the rest is small at the sizes measured.

- **Text replies share the default queue.** Each worker copy runs 8 default-queue jobs at a time (`createWorkerOptions` in `packages/jobs`). `sms.answer` sits there beside live dashboard updates (`realtime.publish`), alerts (`notification.dispatch`), emails and snapshot refreshes, and holds its slot while the model writes: usually seconds, at most 45. Eight texts answered at the same moment on one worker copy fill every slot, and dashboard updates and alerts wait until one frees. A reply that waits for an earlier one in the same conversation holds no slot. With the switch off, or a few businesses texting minutes apart, nothing changes. After switching it on, watch `lobbystack.worker.job_wait_ms` for the default queue.
- **Snapshot refresh with many listings:** 216 ms at 300 listings, 38 ms before, because each receptionist now gets its own view (`receptionist_context_snapshots`, `0183`): 201 views of about 42 KB of text each, about 1 MB stored. Each refresh replaces the views, so storage stays at one view per receptionist. 300 listings is above the default cap of 50 receptionists a business (`MAX_RECEPTIONISTS_PER_BUSINESS`, up to 500), so this is a worst case. In exchange, reading a view got faster (7 ms to 2 ms).
- **Memory:** a reply that reads pictures holds about 35 MB at worst (3 pictures of 5 MB and their encoded copies). The snapshot cache stays capped at 16 million characters a process.
- **Reply records:** `text_reply_runs` keeps a row for each text the receptionist handled, and nothing deletes them. The counts read from it stay fast (22 ms deployment-wide at 50,000 replies a day), but old rows should be pruned in time.

## Know what was slow before

- **The Messages list of a very large business:** 1.3 s for a business with 60,000 conversations, on both branches. The query looks up the latest message of every conversation (60,000 lookups) before it sorts, and PostgreSQL spends about 285 ms compiling it (JIT). A typical business's list takes 14 ms. Worth fixing before any business gets that big.
- **The hourly privacy sweep:** its message step scans the messages table for the very large business, 90 to 100 ms an hour, as it did before.

## Know the design decisions

Seven of the eleven decisions behind `develop/r3` hold up for production as built; one needs a decision, two need a check first, and one needs a change before text replies get busy.

| Decision | Verdict | Why |
| --- | --- | --- |
| New features ship dark behind switches: `AI_TEXT_REPLIES_ENABLED`, `AI_TEXT_REPLIES_PICTURES`, `PACKAGES_ENABLED` and the calendar variables | Keep | Each turns on per deployment, and turning one off stops new work once the admin and worker restart. |
| Text replies answer at any hour once on, at most 20 a conversation an hour, 50 a day and 300 a business a day | Keep | The limits are indexed counts of a few milliseconds. |
| Every plan stops at its reply allowance (Free 0, Starter 150, Pro 500 a month), with no overage charge | Keep | No surprise charges; the 5 cents a segment in `billing.json` bills nothing. |
| Only the business's own Canadian local number answers texts | Keep | It keeps the first launch to Canadian rules; US and toll-free numbers need their own carrier registration first. |
| One reply job per text, an earlier reply first | Keep | 80 texts at once finished in 0.48 s with no deadlocks, and the wait holds no worker slot. |
| Replies run on the worker's default queue | Change before volume | Fine for a few businesses ([background work](#know-the-background-work)). |
| The address and phone in appointment texts, chosen on 2026-12-20 | Decide | Canada's anti-spam law asks commercial texts for the sender's mailing address. With no mailing address saved, the business page's address is used even when the page is unpublished, and only businesses with packages on can save a post office box instead. The maintainer kept it on 2026-12-20, with a mailing address field to come. |
| Each receptionist gets its own stored view of the business | Keep | Calls and chats read less (7 ms to 2 ms); only businesses with hundreds of listings refresh slower. |
| Locations are always on, with no switch | Check first | Fine for AlloPlace. On RealInfoBot the business page shows the default listing's address, **Edit details** needs a listing address, and creating a receptionist through the API needs a location ([`develop/locations` review](develop-locations-2026-12-19.md)). |
| The opt-out words and the team alerts' opt-out are always on | Keep | Production ignores REVOKE, OPT OUT and ARRÊT today. |
| A rollback is Railway's, with the database left as it is | Check first | Production's code works on the new schema, as read in its code, but no rollback drill has run. |

## Deploy it

1. Run the checks the [open items](../project/open-items.md#test-these) list for each feature `develop/r3` brings, the voice eval on a real model first: `pnpm voice:eval --scenario locations --scenario listings --scenario receptionist-hours`, with the scenarios the items name for typing and web links during a call. Run `pnpm text:eval` too before any business answers texts ([testing replies](../features/sms-replies-testing.md)).
2. Nothing to settle on the address: the line stays as built, as the maintainer chose on 2026-12-20.
3. Merge `develop/r3` into `releases/r3` by pull request and read its push run.
4. Rehearse on a test deployment: build `66ca6da5` there, watch the migrate, then drill a Railway rollback and deploy again.
5. Take a locked manual backup of the production database, and pick a quiet hour.
6. Sync AlloPlace's `releases/r3` for `ca.alloplace.com`. The migrate runs before the admin and worker: check it finished, and redeploy the admin or worker if either went live first ([part 7.3 of the guide](../deployment/guide/part-7-operations.md#73-database-migrations)).
7. Leave `AI_TEXT_REPLIES_ENABLED`, `AI_TEXT_REPLIES_PICTURES`, `PACKAGES_ENABLED` and the Microsoft, Cal.com and Calendly variables unset.
8. Run `pnpm billing apply` on the deployment. AlloPlace's 25 MB and 50 MB storage and the packs' reply allowances need it, and the nightly billing drift error repeats until it runs.
9. Check `/api/health/live` and `/api/health/ready`, book a test appointment to see the address line in its confirmation text, and send STOP and ARRÊT from a test phone.
10. Deploy `ca.realinfobot.com` last, once its listings have addresses, with `BRAND_REQUIRED=true` on its admin and worker.
11. Then switch **Answer texts** on for chosen businesses: `AI_TEXT_REPLIES_ENABLED=true` on the admin and worker, the business's own Canadian local number, and **AI settings** > **Answer texts** ([switch it on](../roadmap/sms-ai-replies.md#switch-it-on-once-its-built)).

## Roll it back

A rollback is a Railway rollback of the admin and worker to the previous deployment (`3355095e`), with the database left at `0193`.

1. If **Answer texts** or packages are on, switch `AI_TEXT_REPLIES_ENABLED` and `PACKAGES_ENABLED` off first, let the admin and worker restart and wait a minute. Production's worker marks job types it doesn't know as failed, so a text left waiting would get neither a reply nor an alert.
2. Roll back the admin and worker in Railway. Leave the database as it is; restore the backup only if data is damaged.
3. After it, QR links to other websites open the business page, and the old QR dialog can't edit them. The new screens are gone, and their data stays for the next deploy. Twilio keeps the pictures of texts that expire meanwhile, as it does in production today.
4. To make the rollback stick, move the fork's `releases/r3` back to `3355095e`, a force push done by hand. Never revert the merge commit: a later merge of `develop/r3` would then leave its changes out.

## Know what's left

None of these blocks the deploy; each is in the [open items](../project/open-items.md).

1. Give `sms.answer` its own worker queue before many businesses answer texts: a queue name, its worker and a test.
2. Add the mailing address field outside packages, with a note under the address fields that appointment texts show it, as the maintainer chose on 2026-12-20.
3. Prune old `text_reply_runs` rows; nothing deletes them today.
4. Make the **Messages** list fast for businesses with tens of thousands of conversations; it was slow before `develop/r3`.
5. Answer the other concerns of the [code review of `develop/sms`](sms-replies-code-review-2026-12-20.md#know-the-concerns), such as guidance for emergencies and opt-outs written in plain words, which rest on the model.
