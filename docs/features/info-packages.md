# Email a package of documents to people who ask

An info package is a set of files and links a business prepares once, such as a price list, a brochure and a link to its booking page, with the email that carries them. When a caller or a website visitor asks for one, the receptionist takes their email address and the package arrives within minutes, with a link to a page that holds the documents.

In the dashboard the feature is **Autoresponders**, as the maintainer asked on 2026-12-07: the sidebar's link, last under **Agent**, and the page it opens carry that name (*Réponses automatiques* in French, *Respuestas automáticas* in Spanish, *Automatski odgovori* in Serbian), while the page and its forms still speak of packages, and the API, the CLI and the code keep `packages`.

The feature is being built in parts on the branch `develop/autoresponder`, cut from `develop/r3` at `3bf403f5`, brought up to date with it on 2026-12-07 (`develop/r3` at `d9402b7a` merged in), given the [calendar integrations](calendar-integrations.md) on 2026-12-12 (`develop/calendars` merged in, migration `0172`) and brought up to date with `develop/r3` again the same day (`93a2b0a9`, docs only), and kept apart from it for testing: it merges nowhere until the maintainer approves it by hand. It is off unless `PACKAGES_ENABLED` is set ([switch info packages on](#switch-info-packages-on)), and its migrations are `0167` to `0171`. This page describes what the branch holds, checked against `develop/autoresponder` at `3d96ac71` with the rest of phase 2: the API, its webhook event and CLI commands, and the Sent log as a CSV file. The code was reviewed again after that merge, on 2026-12-07, and the page says how it works with the review's fixes; [the review's record](../reviews/info-packages-2026-12-07.md) keeps what it found.

**So far:** part 1, the library: the **Autoresponders** page, a package's editor, the business's [sending settings](#fill-in-the-sending-settings) and the [plan limits](#plan-limits). Part 2, sending: a request [checked against six limits](#limits) and saved with a job for the worker, [the email](#the-email) in the person's language through Resend's API or SMTP, [a download page and unsubscribing](#links-and-unsubscribing) by signed links, [the Sent log](#the-sent-log) with **Send again** and **Turn link off**, and [a test email](#send-a-test-email) from the editor. Part 3, the receptionist: the packages each receptionist offers, and [a package asked for on a call or in a chat](#offer-a-package-on-a-call-or-in-a-chat), with a spoken address read back before it is sent. Part 4, the guards: [what Resend says became of each email](#know-what-became-of-an-email), the deployment's suppression list it fills, [pausing a business](#know-when-sending-pauses) whose emails bounce or are marked as spam, the team's alerts, a line under **Settings > Usage** and deleting old emails. Phase 1 is complete; [what's left](#know-what-is-still-to-build) is trying it for real. Phase 2, complete: [requests that weren't sent](#requests-that-werent-sent), [sending by hand](#sending-by-hand), [the email in other languages](#the-text-in-other-languages), [the API](#the-api) with its webhook event and CLI commands, and [the Sent log as a CSV file](#the-sent-log).

## Switch info packages on

| Variable | Where | What it does |
| --- | --- | --- |
| `PACKAGES_ENABLED` | The admin and the worker, the same | `true` shows **Autoresponders** in the sidebar, last under **Agent**: right below **Surveys**, or below **Rules** where surveys are off. It opens its pages and routes. Off, the sidebar has no link, every `/agent/packages` page and `/api/packages…` route answers 404, and the worker marks any email still waiting as not sent (`packages_off`) |
| `RESEND_API_KEY` | The worker | Sends package emails through [Resend's HTTP API](../providers/resend.md#send-info-package-emails-through-resends-api), which hands back each email's ID. Without it they go through the SMTP settings the other emails use, and without those each package email is marked as not sent (`email_off`), which the worker warns of in its log as it starts |
| `RESEND_WEBHOOK_SECRET` | The admin | The signing secret of the Resend webhook that says what [became of each email](#know-what-became-of-an-email). Without it, package emails stay **Sent**, and no bounce or complaint stops an address or [pauses a business](#know-when-sending-pauses), so set it wherever `RESEND_API_KEY` is set ([how](../providers/resend.md#set-up-the-webhook)) |
| `PACKAGE_EMAIL_FROM` | The worker | The address package emails come from. Unset, `EMAIL_FROM`'s. Better an address on a sending subdomain of its own, such as `packages@send.example.com`, so complaints about a business's packages can't hurt sign-in emails |
| `PACKAGE_EMAILS_PER_HOUR` | The admin and the worker, the same | The most package emails the deployment sends in an hour, every business together. Unset, 500; a whole number from 1 to 100,000 |

The worker builds the email's links from `APP_BASE_URL`, which the Railway template already gives it. Every variable is in `.env.example`, the Railway template and Docker Compose, and in [Appendix A](../deployment/guide/appendix-a-variables.md).

## Know what a package is

- **A name,** 80 characters at most and unique among the business's packages, and **When to offer**, 300 characters that tell the receptionist when a conversation calls for it, such as "someone asks about prices or fees".
- **Up to 10 files and links,** in the order the email lists them. A file is a PDF, a Word document, or a PNG or JPEG image, uploaded with the `package` purpose and counted against the plan's file room. A file belongs to one package: to use it in another, upload it again. An upload counts against the file room at once, and until a **Save** puts it in the package it is kept a day: one the editor never saved, as when it was closed first, stops counting a day after its upload, and the storage sweep deletes it then. A file taken out of a package stops counting at once.
- **The email:** a subject of 150 characters and a text of 4,000, which may hold `{{first_name}}`, `{{business_name}}` and `{{package_name}}`. A name the person didn't give leaves no gap: "Hi {{first_name}}," reads "Hi,", and "Bonjour {{first_name}} !" reads "Bonjour !". Nothing else in the text changes, its spaces and punctuation included. A word in braces that isn't one of the three shows as written, so a typo shows in the test email.
- **How long the link works,** 30 days unless changed, from 1 to 90, and whether the files are **attached** as well as linked, which happens only when they add up to 10 MB or less.
- **Who offers it:** every receptionist, or only those chosen. One receptionist offers 10 packages at most.

A package is a **draft**, **on**, **paused** or **archived**. Switching it on needs a subject, something to send, receptionists when it is for chosen ones, and the sending settings filled in; a package that is on can't be saved without them (409 `info_package_incomplete`, which names what it would lack). A business keeps up to 100 packages, archived ones aside, fewer on most plans. A package that was never sent can be deleted, and the list offers **Delete** only for such a package. Once an email of it was queued, tests aside, whether or not it went, the package is archived instead, for its history, and **Restore** brings it back as a draft.

The editor (`live-package-editor.tsx`) saves against the revision its edits were made from. A newer copy of the package that arrives while it is open, as when the window regains focus or someone pauses the package, never drops edits waiting to be saved. When only the status or the revision moved, the edits carry over to it. When someone else changed what the edits hold, they stay on the copy they were made from, so **Save** answers 409 `info_package_conflict`, "Someone else changed this package", instead of overwriting the other change; reloading the page then shows that change and drops the edits. The fields are locked while a save is under way, and a file whose upload finishes meanwhile stays in the editor for the next save.

## Fill in the sending settings

Every package email goes out under the business's sending settings, on the **Autoresponders** page: a **sender name**, which the email shows "via" the app's name, a **reply-to** inbox for answers, a **mailing address** and an optional **contact line** and **privacy policy link**. Anti-spam law, Canada's CASL among it, asks each message to name its sender, give a mailing address and offer a way out, so no package is switched on or sent until the first three are filled in and saved; they have a red asterisk after their names. An empty form starts from the business's name and its public page's address, which count only once saved ([what keeps a package from sending](#know-what-keeps-a-package-from-sending)).

Sending can be **paused** for the business, with a reason: nothing goes out until an owner or an admin chooses **Resume sending**. A business pauses on its own when its emails bounce or are marked as spam too often ([when sending pauses](#know-when-sending-pauses)).

## Know what keeps a package from sending

A package is switched on, and a test or any other email of it goes out, only once it has a subject, at least one file or link, at least one receptionist when it is for chosen ones (a test goes without), and the business's sending settings filled in and saved. The pages work this out from the draft and the saved settings (`apps/admin/src/components/packages/package-issues.ts` and `use-package-marks.ts`), by the rules the server holds (`library.ts`, `sending.ts` and `input.ts` in `packages/domain/src/server/infoPackages/`). Nothing is red when a page opens, however much is missing: a click of **Save**, **Switch on** or **Send a test to me**, or of **Save settings** on the settings' card, marks in red what to fix, and from then on the marks follow what is typed, until a save leaves nothing to fix ([decisions](../project/decisions.md#choose-what-to-build)):

- **At the top of the editor,** a red box, "Fix these before this package can be sent", lists what is missing in the order of the page, and each item takes the cursor to its field. For the settings, it says they must be saved when they never were, or names the empty ones, and **Open the sending settings** opens their card at `/agent/packages#sending-settings`, which comes into view with the cursor in the first field to fill in.
- **On each field,** a red mark says under it what to fix and goes as soon as it is fixed: what the package needs to be sent, or a value a save would be refused for, which are an empty name or file name, a variable the email doesn't know, a language's text without a subject, and link days that aren't a whole number from 1 to 90. **Save** checks the values first: while one would be refused, it sends nothing and takes the cursor to the first. What the package needs to be sent doesn't stop a save, so a draft can be saved unfinished: it saves, says that what is marked in red still keeps it from being sent, and keeps the marks. A save the server refuses marks the field its code names, in the server's words (`info_package_name_taken` and the `invalid_*` codes). The choice of receptionists shows even when the business has one, so a package for chosen receptionists can always be given one.
- **Switch on** and **Send a test to me** check first too, and send nothing while the box lists something that stops them, bringing it into view. When the server refuses for something the page didn't know, such as settings emptied in another tab (409 `info_package_not_ready` or `info_package_incomplete`), the page asks for the package and the settings again and shows what is missing. A package that is on and can't be saved without something says to fix it or pause it first.
- **A red asterisk** after a field's name marks what its form can't do without, and a line at the top of each form says what the asterisk means (`apps/admin/src/components/required-mark.tsx`). The field carries `aria-required`, so a screen reader says it is required and doesn't read the asterisk. In the editor: **Name**, the **Files and links** card, **Subject**, **Link works for (days)** and, for chosen receptionists, their box, whose name then shows. In the sending settings: **Sender name**, **Reply-to email** and **Mailing address**. **New package**: **Name**. **Send a package**: **Package** and **Email address**.
- **On the Autoresponders page,** while the settings lack something, a plain note at the top, not in red, says to fill them in and save them, with a link down to their card. **Save settings** checks first: while any of the three is empty, or the reply-to address or the privacy link is one the server would refuse, it saves nothing, marks each such field in red and takes the cursor to the first. The server itself would keep the three empty, so the card is what asks for them. The card also marks a field a save was refused for (`invalid_replyTo`, `invalid_privacyUrl`), says **Unsaved changes** while the form differs from what is saved, and keeps its red box for a business whose sending is paused, which is a state to act on rather than a mistake in the form.

## Plan limits

What each plan allows, kept beside billing and never in it: nothing here is a price, a meter or an allowance Polar or Stripe knows, so no `pnpm billing apply` is needed.

| Plan | Packages | File room | Emails a month |
| --- | --- | --- | --- |
| Free | None | None | None |
| Starter, and a prepaid pack | 5 | 100 MB | 200 |
| Pro | 25 | 500 MB | 1,000 |
| Enterprise, and a deployment without billing | No limit | No limit | No limit |

A month is a calendar month in UTC. Test emails and emails that were never sent don't count. **Settings > Usage** shows the month's package emails against the plan's, such as "12 / 200 emails", while the switch is on and the plan has any; once they are used, it says the receptionist offers to take a message instead. When the plan's month, or a quarter of it in 24 hours, stops the receptionist from emailing a package, the team gets an [alert](#know-who-is-told), once a day.

## Offer a package on a call or in a chat

The business's snapshot lists, for each receptionist, the packages it offers (`packages/domain/src/server/infoPackages/snapshot.ts`): those that are on, with a subject and at least one link or stored file, the ones chosen for it first, then those for every receptionist, by name, 10 at most. A receptionist offers none while the switch is off, while the business's sending is paused or its settings are incomplete, or when its plan sends no package email. Switching a package on, pausing it, saving one that is on, saving the sending settings and resuming sending each refresh the snapshot, so a call or chat that starts after them offers what changed.

A receptionist that offers packages has the `sendInfoPackage` tool (`packages/agent-core/src/infoPackages.ts`) on website chats, phone calls and browser calls, but not on a prospect demo or on a call or chat that runs a survey. GPT-Live's instructions for those leave the packages out too, so a prospect demo's call never offers one.

| Input | What it holds |
| --- | --- |
| `packageName` | One of the receptionist's packages, from a list the snapshot gives, so the model can't make one up |
| `email` | The address the person confirmed |
| `firstName` | Optional. Only a name of one or two words of letters reaches the email ([the email](#the-email)) |
| `request` | `asked`, or `accepted_offer` when the person said yes to the offer |
| `addressConfirmed` | True only after the address was repeated back and the person said it's right. Without it nothing is sent |
| `language` | The conversation's language, for the email's fixed words. Left out, the business's |
| `evidence` | Optional. What the person said when they asked, kept with the email |

The request finds the call's or the chat's contact and conversation (`receptionist.ts`), only among the business's own, so a blocked contact gets nothing, an empty contact email is filled, and the [limits](#limits) count the conversation. The tool answers with facts only: the email is on its way, should arrive within minutes and may be in the spam folder; or why it can't be sent and the next step, usually to take a message. A chat shows the address as `s•••@example.com`. A call hears "the address they confirmed, at example.com", since the hidden part can't be said aloud. It never says that an address unsubscribed or which limit ran out.

- **In a chat,** the receptionist's instructions list the packages, each with its **When to offer** line and what it holds. It offers a package when the visitor asks about something the package covers, asks for their address saying it's only for this package, repeats the address back ("I'll send it to jane@example.com. Is that right?") and sends after a yes. With two packages that could match it asks which one, and with none it offers nothing.
- **On a call,** GPT-Live's instructions list the packages among the backend's tools, with a rule for the address: the caller spells it, GPT-Live reads it back in two parts, the part before the @ letter by letter, uses the caller's corrections, and hands the send to the backend only after a yes. After two unclear tries it offers to take a message. The backend sends only when the request says the caller confirmed the address, and GPT-Live speaks a queued email's answer as it is, with no second model step.
- **A website visitor** can ask for 3 package emails an hour, and an IP address for 10, at each business, in chats and browser calls together. A chat counts them in the admin (`allowInfoPackageRequest` in `apps/admin/src/lib/widget-policy.ts`). A browser call from the widget or the public page counts them in the worker (`websiteCallInfoPackages` in `apps/worker/src/infoPackageGate.ts`), which the admin hands the call's visitor and its IP address's digest. Both count on the same Redis counters (`infoPackageRequestLimits` in `packages/jobs/src/fixedWindow.ts`). Only a request otherwise ready to send counts. Without Redis in production, a chat sends none, and when Redis fails, neither a chat nor such a call sends one; the worker logs `info_package.gate_unavailable`. A phone call, the dashboard's test call and a browser call that a recovery took over aren't counted this way, and the business's own [limits](#limits) still hold for them.

Each request logs `info_package.requested` with `businessId`, `channel`, the call's or the chat's ID, `packageId`, `request` and `outcome`: `queued`, a refusal's reason, `not_confirmed`, `invalid_email` or `visitor_limit`. The line never has the address or the name.

A call's page lists the package emails the call asked for under its events, each with its address and status, and a link to the **Sent** tab.

## Know who can do what

- **Every member** reads the packages, a package's editor and the Sent log.
- **Owners and admins** add, change, switch on, pause, archive, restore and delete packages, save the sending settings, resume sending and send a test.
- **Everyone but viewers** sends a package email again and turns its link off, from the Sent log, sends or dismisses a [request that wasn't sent](#requests-that-werent-sent), and [sends a package by hand](#sending-by-hand) from a contact's or a call's page.
- **An API key** reads with `packages:read` and sends with `packages:write` ([the API](#the-api)), which an owner or admin gives it in **Settings > API keys**.

## Sending

A package email starts as a request: from the receptionist [on a call or in a chat](#offer-a-package-on-a-call-or-in-a-chat), from **Send a test to me** in the editor, from **Send again** in the Sent log, or from the team's [**Send a package**](#sending-by-hand), on a contact's or a call's page or for a [request that wasn't sent](#requests-that-werent-sent), or from [the API](#the-api). `requestInfoPackageSendInTransaction` (`packages/domain/src/server/infoPackages/sending.ts`) checks it in the business's transaction, holding the business's sends until the transaction ends so two requests can't both take the last place under a limit, and then the address's sends from every business, so two businesses can't both take its last place for the day. The deployment's hourly cap has no such hold, so a few sends at the same moment may pass it by a few emails:

1. The package must be on, or for a test anything but archived, with a subject and something to send, and offered by the receptionist that asks.
2. The business's sending must not be paused, and its settings must be filled in.
3. The address must not be on the business's suppression list or the deployment's, and a contact the team blocked gets nothing.
4. The [six limits](#limits) must have room.

A request that passes is saved as a delivery, with a `package.send` job in the outbox in the same transaction. A refusal saves nothing and says why, in a reason the receptionist can put in words and the dashboard shows. An address given in a conversation fills its contact's empty email, and never replaces one, so a misheard address can't take a good one's place.

The worker's job (`apps/worker/src/infoPackageSend.ts`) checks again what may have changed while the email waited: the switch, the package, a pause, the settings, and an address unsubscribed meanwhile, which marks the email **Not sent: unsubscribed**. Then it builds the email and sends it with the delivery's idempotency key. Every try builds the same email, its files' storage addresses signed as of the request, so through Resend a try after one that went gets the first email's answer back instead of sending a second; another SMTP server can still send two ([what is left](#know-what-is-still-to-build)). A send that a later try could get past is tried again for about 3 hours. One that no try could get past, or the last try, marks the email **Failed**.

An email that went is never marked **Failed**. When saving that it went fails, the worker tries 3 more times over about 5 seconds, then logs `info_package.record_failed` and leaves it to the job's next try, which sends the same email under the same key and saves the answer. An email still queued a day after it was asked for, as when its job was lost, is marked **Failed** with the reason `not_sent_in_time` by the hourly privacy sweep (`stopStaleInfoPackageDeliveriesInTransaction` in `deliveries.ts`), so it stops counting toward the limits.

An email is **Queued**, **Sent**, **Failed** or **Not sent: unsubscribed**. Through Resend's API, [Resend's webhook](#know-what-became-of-an-email) also makes it **Delivered**, **Bounced**, **Marked as spam** or **Not sent: bounced before**; through SMTP it stops at **Sent**.

## Limits

Six limits keep one business, one person or the whole deployment from sending too much. Emails that were never sent don't count against any of them, and neither do requests that wait for the team. An email whose call, chat or contact was deleted still counts ([where it is stored](#know-where-it-is-stored)), so deleting what a business sent from gives it no room back.

| Limit | How much | Refusal |
| --- | --- | --- |
| A call or a chat | 2 packages, each once | `already_sent`, `conversation_limit` |
| One address, from one business | 3 emails a day, and the same package once a day, except when the team sends it | `already_sent`, `recipient_limit` |
| One address, from every business on the deployment | 5 emails a day | `recipient_limit` |
| One business | Its plan's emails a month, and a quarter of them in a day, at least 1 | `monthly_limit`, `daily_limit` |
| Test emails | 10 a day for each business | `test_limit` |
| The deployment | 500 an hour, or `PACKAGE_EMAILS_PER_HOUR` | `deployment_limit` |

A test email counts only against its own limit and the deployment's hour. The counts across businesses go through `app.info_package_send_counts`, a function that answers two numbers, so no business can read another's emails. A website chat and a browser call from the widget or the public page also count, in Redis before they ask, 3 package emails an hour for a visitor and 10 for an IP address, chats and calls together ([on a call or in a chat](#offer-a-package-on-a-call-or-in-a-chat)).

The dashboard's routes answer a refusal with 404 `not_found` while the switch is off, 409 `info_package_not_ready`, `info_package_paused`, `info_package_unsubscribed` or `info_package_blocked`, 400 `invalid_email`, and 429 `info_package_rate_limited`, `info_package_monthly_limit` or `info_package_test_limit`.

## The email

`renderInfoPackageEmail` (`packages/providers/src/email/infoPackageEmail.ts`) lays it out like the deployment's other emails, as HTML and plain text.

- **From** "Sender name via App name", at `PACKAGE_EMAIL_FROM`'s address, and **reply-to** the business's inbox.
- **The business's own words:** its subject and text with their variables filled, or the same [in the person's language](#the-text-in-other-languages) when the package has it. Nothing a stranger said reaches the email but a first name, which the business's text placed: one or two words of letters, each 20 at most, with a space, a hyphen or an apostrophe between them (`cleanInfoPackageFirstName` in `packages/shared/src/infoPackages.ts`), so no sentence fits.
- **Fixed words in the person's language,** English, French, Spanish or Serbian, else English: the **Open the documents** button to the download page, what the package holds, until when the link works, in the business's time zone, a line when the files are attached too, why the email came ("because you asked for it on a call on…", "…in a chat on their website on…", or, from the team, "at your request"), the mailing address, the contact line, the privacy policy and **unsubscribe**.
- **One-click unsubscribing** for mail apps: `List-Unsubscribe` names `/u/<token>/one-click` and `List-Unsubscribe-Post` says `List-Unsubscribe=One-Click` (RFC 8058).
- **Attachments,** when the package asks for them and its files add up to 10 MB or less: the provider fetches each from storage by an address signed as of the request, which works for 24 hours, past the job's last try. Each file is named as the package names it, with its file's extension, and without the characters a mail app can't hold, that would read as a path, or that turn a name around to hide its type (`attachmentFileName` in `apps/worker/src/infoPackageSend.ts`). When the provider refuses the email with its files for a reason a file can cause, which no later try gets past (Resend's `invalid_attachment` or `validation_error`, a file the SMTP client couldn't fetch, or an SMTP server's permanent refusal, as of a message too large), the same email goes with its files as links only, under a key of its own (the delivery's key with `:links`), and the worker logs `info_package.attachments_refused`. A refusal of the key, as Resend's `invalid_idempotent_request` for a changed email under a key it already sent, marks the email **Failed** instead, since the first may have gone.
- **A test** has "[Test]" before its subject and a line that says people who ask get the same email without it.

## Links and unsubscribing

The email's links carry their own proof, so the database keeps no token. A download link is `/d/<token>`, where the token holds the business, the email's delivery, its link version and an HMAC of them. An unsubscribe link is `/u/<token>`, with the business and a keyed hash of the address. Their keys come from `ENCRYPTION_KEY` (`packages/domain/src/server/infoPackages/tokens.ts`): changing it retires every link already sent and makes the suppression lists match no address, so rotate it only with that in mind.

- **`/d/<token>`** shows the package's files and links, in the email's language, while the link works: 404 for a link that never existed, 410 with a short page once it is turned off or past its date, in the email's language. Each item is `/d/<token>/<item id>`, which sends the browser on, to a storage address that works for 5 minutes or to the link's own address, and counts the download once that address is made. A storage failure answers 503 and counts nothing, and a count that fails still sends the person on, reporting `info_package.download_count`. A `HEAD` request, as link checkers send, counts nothing. The link of an email whose call, chat or contact was deleted answers 404, as one that never existed.
- **`/u/<token>`** asks before it unsubscribes, in the visitor's language, and **Unsubscribe** posts to the same address. A mail app's one-click `POST /u/<token>/one-click` unsubscribes at once and answers 200. Doing it twice changes nothing, and an unsubscribed address gets nothing more from that business, for good.
- The pages are plain HTML from route handlers, with no script: never cached, never indexed, and sending no referrer, so a token doesn't leak to the sites a link opens. The [access gate](access-gate.md#know-what-stays-open) leaves `/d/` and `/u/` open.

A business's suppression list (`email_suppressions`) keeps each address as a keyed hash with its reason, unsubscribed or added by the team. The deployment's list (`email_suppressions_global`), which [Resend's events](#know-what-became-of-an-email) fill with bounces for good and complaints, has no business column and is reached only through two functions, one to ask and one, the worker's, to add.

## Know what became of an email

Resend says what became of each email it sends through its API, by a signed webhook to the admin's `/api/webhooks/resend` ([routes](../reference/routes.md)). Set it up once in Resend's dashboard: a webhook to `https://<admin address>/api/webhooks/resend` with the events `email.delivered`, `email.bounced`, `email.complained`, `email.suppressed` and `email.failed`, and its signing secret in the admin's `RESEND_WEBHOOK_SECRET` ([step by step, with a check](../providers/resend.md#set-up-the-webhook)). The route stores each event with a bounce's type and a failure's reason, never an address, and the worker's `email.reconcileDelivery` job applies it to the email with Resend's ID (`packages/domain/src/server/infoPackages/events.ts`):

| Resend's event | The email becomes | And |
| --- | --- | --- |
| `email.delivered` | **Delivered** | |
| `email.bounced` of type `Permanent`, or of no type | **Bounced**, for good | The deployment's list takes the address, so no business emails it a package again, and the business may [pause](#know-when-sending-pauses) |
| `email.bounced` of type `Transient`, `Temporary` or `Undetermined` | **Bounced**, for now | Nothing more: a full mailbox may take mail later |
| `email.complained` | **Marked as spam** | The deployment's list takes the address, and the business may pause |
| `email.suppressed` | **Not sent: bounced before** | Resend held it back, as the address bounced or complained on the deployment's Resend account before. The deployment's list takes it too |
| `email.failed` | **Failed**, with Resend's reason, such as `reached_daily_quota` | |

An event never undoes a stronger status: a delivery that arrives after a complaint changes nothing, and only a complaint changes a bounce. An email the worker marked **Failed**, as on a timeout, that Resend delivered after all becomes **Delivered** and counts against the month. `email.sent`, `email.delivery_delayed`, opens and clicks change nothing, and neither does an event about an email whose ID the worker hadn't saved yet. A test email's bounce or complaint fills the deployment's list too, but never pauses the business.

## Know when sending pauses

A business's package emails pause on their own, with the same pause that **Resume sending** clears, when:

- more than 5% of its emails from the last 30 days bounced for good, once 20 of them went out, or
- 2 of its emails from the last 7 days were marked as spam.

Test emails don't count, and neither does anything sent before the business last resumed sending, so resuming starts the counts afresh. The check runs after each bounce for good or complaint (`pauseInfoPackageSendingIfNeededInTransaction` in `packages/domain/src/server/infoPackages/pausing.ts`, with the numbers in `INFO_PACKAGE_PAUSE_RULES`). A pause:

- refuses every request from then on (`sending_paused`), and refreshes the snapshot, so no receptionist offers a package;
- shows on the **Autoresponders** page why it paused, in words, with **Resume sending** for owners and admins;
- writes an `info_package_sending.paused` audit row, with no person, holding the reason and the counts;
- [tells the team](#know-who-is-told);
- logs `info_package.sending_paused` as a warning, with the business, the reason and the counts, never an address. The deployment's operator watches for that line ([alerts](../deployment/guide/part-7-operations.md#712-alerts-and-how-to-respond)), since every business shares the sending subdomain and one business's complaints hurt all of them.

## Know who is told

Each member of the team gets the **Info package emails paused or at their limit** alert (`infoPackages`) by email until they turn it off under **Settings > Notifications**, among the system issues, where the row shows only while the switch is on:

- each time sending pauses, with why and what to look at;
- once a day when the plan's emails for the month, or a quarter of them in 24 hours, stop the receptionist from emailing a package (`alertInfoPackageLimitInTransaction`). The dashboard's own sends, a test or **Send again**, say so on the page instead, and a plan without package emails tells nobody.

Its button, **Open Autoresponders**, opens the page of packages, and the daily summary counts these alerts as "Info package email alerts".

## The Sent log

**Autoresponders > Sent** (`/agent/packages/sent`) lists the business's package emails, newest first, 50 at a time with **Show more**: when, which package, to whom, from which call (with a link to it), chat or dashboard and how it was asked for, its status with **Link off** or **Link expired**, and its downloads. Dates are in the business's time zone.

- **Send again** sends the same package to the same address as a new email with a new link, after the same checks as any send, except that the same package may go again the same day. A test can't be sent again from here.
- **Turn link off** stops every link of that email from opening the documents, for good, by raising its link version.

Both ask first, and both write an audit row. **Export CSV**, beside **Show** and for every member, saves the rows under the filter shown as a CSV file named `package-emails-<day>.csv`, or `package-requests-<day>.csv` for the requests alone, with the day at the business (`package-sent-export.ts` and `package-sent-export-button.tsx` in `apps/admin/src/components/packages/`). The browser reads the log to its end, 100 rows a request and 20,000 at most, and writes the file in the dashboard's language, so it holds what the tab shows: the date in the business's time zone and in UTC, the package, the address and first name, where it came from and how it was asked for, the status and a bounce's or failure's reason, the downloads and the link's state, and the call's and chat's IDs. A page it can't read stops the export with nothing saved, and a log longer than 20,000 rows saves the newest with a warning.

A bounce's badge says, on hover, whether the address doesn't take mail or only turned the email away for now. An email is kept 30 days on Free and 365 on the other plans, as the plan was when it was asked for: the hourly privacy sweep (`runPrivacyRetentionSweep`) deletes it after that, while content retention is on (`CONTENT_RETENTION_ENABLED`, on unless set to `false`), as it does transcripts. The suppression lists keep only keyed hashes, and stay.

Deleting a call, a chat or a contact takes its package emails off the Sent log, a call's page, the API and the CSV file, and its emails' links stop working. Each keeps only what the limits count, with no address, first name or words of the person, until its keeping date; one that hadn't gone yet, or a request waiting for the team, is not sent ([where it is stored](#know-where-it-is-stored)).

## Requests that weren't sent

A caller can ask for a package the receptionist doesn't email, most often because the address stayed unclear on the line. While `PACKAGES_ENABLED` is on, the call's summary (`summarizeCall` in `packages/agent-core/src/callSummary.ts`) gets the names of the packages the call's receptionist offered, from the same list as the snapshot (`infoPackagesForCallSummaryInTransaction` in `packages/domain/src/server/infoPackages/requests.ts`), and says which ones the caller asked for and didn't get, with the address it heard, if any. It keeps only names from that list, each once, and an address only when it reads as one (`cleanPackageRequests`). A prospect demo's call, which saves no unanswered questions, gets no list.

When the worker finishes the call (`saveCallSummaryFindings` in `apps/worker/src/callSummary.ts`), `recordInfoPackageRequests` saves each as a delivery with the status `requested` (migration `0169`): the call, its contact and receptionist, the caller's first name and language, and the heard address or none, with no address hash and no job. A request:

- is never sent by the worker, and counts toward no limit, no plan allowance, no month's usage and no package's "ever sent", so a package with only requests can still be deleted, which takes them with it;
- shares the call's unique index with its sends (`info_package_deliveries_conversation_unique`), so a package the call already sent, or already asked for, is skipped, and an archived package is skipped too;
- shows in the Sent log as **Waiting for the team**, with **Heard on the call, not checked** under a heard address or **No address yet**, and on the call's page with **Send**. **Sent** counts them (`waiting` in `GET /api/package-deliveries`), and **Show** offers them alone.

**Send** opens [the team's form](#sending-by-hand) with the request's package and the heard address. Sending it makes a delivery from the dashboard (`request: team`) with the request's call, contact, first name, links and language, writes `info_package.request_sent` and deletes the request; a refused send leaves it waiting. Two people sending the same request send it once: the second gets 404 `info_package_request_not_found`, which asks them to reload. **Dismiss** deletes it, after a question, and writes `info_package.request_dismissed`. **Send again** and **Turn link off** answer 409 `info_package_request_not_sent` for a request. A request that can't be saved logs `info_package.request_failed` as a warning and leaves the call finished.

## Sending by hand

**Send a package**, at the top of a contact's and a call's page for everyone but viewers while the switch is on, and **Send** on a request open one form (`apps/admin/src/components/packages/send-package-dialog.tsx`): a package that is on, unless a request names it, the address, which starts as the contact's email or the heard address, and the first name the email greets, one or two words of letters, or none. It asks the team to send only to someone who asked, and the email says it came "at your request". When the list of packages can't be loaded, the form says so with **Try again**, and **Send** stays off.

The form posts to `POST /api/package-deliveries` (`readInfoPackageHandSendInput` in `input.ts`, then `sendInfoPackageByHandInTransaction` in `requests.ts`). The send is the team's (`channel: dashboard`, `request: team`) and goes through [every check](#sending): the package on, sending not paused, the address on no suppression list, the contact not blocked, and room under the limits, where, as for **Send again**, the same package may go to the same address twice in a day and a call's two packages don't apply. From a call it keeps the call, its chat and receptionist and its contact; from a contact, the contact. The email is in the call's language, else the contact's preferred one, by [the rule for languages](#the-text-in-other-languages), or a request's own. It writes `info_package.sent_by_hand`, and its address fills the contact's empty email, as any send does.

## The text in other languages

A package keeps its email's subject and text in each of the interface languages, English, French, Spanish and Serbian, besides its main ones (migration `0170`, the `email_translations` column of `info_packages`, a JSON object keyed by language that the database lets hold only those four). Each email has one of the four as its language (`infoPackageEmailLocale` in `requests.ts` for the team's sends): the person's, which is their call's or chat's or, sent by hand from a contact's page, the contact's preferred one; English when the person's is another; and the business's when the person's isn't known. When the package has a subject in that language, the email takes that language's subject and text; otherwise the main ones (`infoPackageTextFor` in `packages/shared/src/infoPackages.ts`, used by `send.ts` when the worker sends). The fixed words around them are in the email's language either way. A language with neither a subject nor a text isn't kept, and one with a text needs a subject; the same three variables work in each, and an unknown one is refused as in the main text (`invalid_emailSubject`, `invalid_emailBody`, else `invalid_emailTranslations`).

In the editor (`package-translations-field.tsx`), **Add a language** adds a block with the language's subject and text, and **Remove** takes it out. Once the email has a language of its own, **Preview in** shows what someone in each of the four gets, and **Send a test to me** sends it in the language shown: the test route takes `locale` in its body, else the dashboard's language (400 `invalid_locale` for any other).

## Send a test email

**Send a test to me** in a package's editor sends the package to the signed-in person's own address, with the business's saved settings, in the language the preview shows once the email has [other languages](#the-text-in-other-languages), else the dashboard's. A draft or a paused package can be tested; an archived one can't. A business sends 10 tests a day, which don't count against its month, and each shows in the Sent log as **Test**.

## The API

The v1 API reads a business's packages and its package emails and sends a package, under two scopes that **Settings > API keys** offers like the others (`packages/shared/src/publicApi/operations.ts`, tag "Info packages", with the schemas in `packageSchemas.ts`):

| Operation | Scope | What it does |
| --- | --- | --- |
| `GET /packages` | `packages:read` | The packages in use, newest first, in one page, or the archived ones with `?archived=true`, without their email or files |
| `GET /packages/{package_id}` | `packages:read` | One package with its email in each of its languages, its files and links, its `revision` and its `issues`, as the editor shows them |
| `POST /packages/{package_id}/send` | `packages:write` | Emails the package to `email`, with `first_name`, `contact_id` and `call_id` optional, as [the team does by hand](#sending-by-hand). 202 with the queued email. Takes an `Idempotency-Key` |
| `GET /package-emails` | `packages:read` | The Sent log, a page at a time, the requests that wait for the team included, filtered by `package_id`, `call_id`, `contact_id` and `status` |
| `GET /package-emails/{email_id}` | `packages:read` | One package email, with its status, its link's state and its downloads |

While `PACKAGES_ENABLED` is off on the admin, each answers 404 `not_found` after the key's own checks (`apps/admin/src/lib/public-api/package-routes.ts`). Each runs the dashboard's own functions (`packages/domain/src/server/publicApi/packages.ts`), so a key sees what the team sees and is refused where the team is. A send is the team's (`channel: dashboard`, `request: team`), goes through every check of a send by hand, is in the language [a send by hand](#the-text-in-other-languages) takes, and writes `api.info_package.sent` with the key; its email says it came at the person's request. A refusal keeps its reason in the error's `details[0].code`: a daily limit is a 429 `rate_limited`, the month's emails used up a 409 `plan_limit_reached`, an address that isn't one a 400 `invalid_request`, and the rest a 409 `conflict`.

`info_package.sent` is a webhook event under `packages:read`. The worker records it when it moves an email from queued to sent (`finishInfoPackageSend` in `send.ts`), so each email gives it once and a test never does, and its `data` is the email as `GET /package-emails/{email_id}` gives it (`packageResources.ts`). **Delivered**, **Bounced** and **Marked as spam** change the email's status without another event.

The CLI has a command for each, in `lobbystack packages`: `list`, `get`, `send <package_id> <email>`, `emails` and `email` (`packages/cli/src/commands.ts`).

## Know where it is stored

| Table | Migration | What it holds |
| --- | --- | --- |
| `info_packages` | `0167`, `0170` | A package: its name, when to offer it, its email, link days, attachments, who offers it and its status. Since `0170`, also its email's subject and text in other languages |
| `info_package_items` | `0167` | A package's files and links, in order |
| `info_package_receptionists` | `0167` | The chosen receptionists of a package for chosen ones |
| `info_package_settings` | `0167` | The business's sending settings and its pause |
| `info_package_deliveries` | `0168`, `0169`, `0171` | Each package email: the package and its name then, the address and its hash, the call, chat, contact or person it came from, its status, its link's version and date, and its downloads. Since `0169`, also the requests that wait for the team, with the status `requested` and an address that may be missing. Since `0171`, `erased_at`, when its call, chat or contact was deleted |
| `email_suppressions` | `0168` | The business's suppression list, as keyed hashes |
| `email_suppressions_global` | `0168` | The deployment's suppression list, through functions only |

Every business table has forced row-level security. `app.resolve_business_by_email_provider_id` also looks in the deliveries, so Resend's webhook finds an email's business.

Deleting a call, a chat or a contact keeps its package emails, as migration `0171` has it: the foreign key empties the email's column, and a trigger (`app.erase_info_package_delivery`) clears the address, the first name and what the person said, sets `erased_at`, and marks an email that hadn't gone, or a request, **Failed** with the reason `erased`, so the worker never sends it. The row keeps the address's keyed hash and counts toward the [limits](#limits) until the privacy sweep deletes it at its keeping date, and Resend's events still find it by its email ID, so a later bounce or complaint still stops the address and counts toward a pause. Nothing in the dashboard, the API or the email's links shows or acts on it. Before `0171`, deleting them deleted the emails, and with them the counts, so a business could send its month again by deleting what it sent from. `0171` also has the functions that count an address's emails and look it up on the deployment's list compare the hash as `char(64)`, as the column is, so they use its index.

## Know how it is tested

- `packages/domain/src/server/infoPackages/library.integration.test.ts` and `sending.integration.test.ts`, on PostgreSQL: the library, the plan limits, every refusal and limit, the Sent log, the links, unsubscribing, row-level security and the deployment's functions, and what deleting a call, a chat or a contact takes with it.
- `tokens.test.ts`, `input.test.ts`, `packages/shared/src/infoPackages.test.ts`: the tokens, the input rules and the shared limits.
- `packages/providers/src/email/infoPackageEmail.test.ts` and `packageMailer.test.ts`: the email in four languages, and Resend's API and SMTP.
- `apps/worker/src/infoPackageSend.test.ts`: the job's checks, sending, retries and failures.
- The admin's route tests under `app/d`, `app/u` and `app/api/package-deliveries`, `live-package-sent-surface.test.tsx`, and `scripts/packages-setting.test.ts` for the variables.
- `packages/domain/src/server/infoPackages/offering.integration.test.ts`, on PostgreSQL: each receptionist's packages in the snapshot, its refresh, and a package asked for on a call or in a chat.
- `packages/agent-core/src/infoPackages.test.ts`: who gets the tool, what it sends and answers, what it logs, the chat's and GPT-Live's instructions, and the answer GPT-Live hears. `apps/admin/src/lib/widget-policy.test.ts` counts the visitor's limits, and `call-package-emails.test.tsx` the call page's list.
- Four call scenarios in `scripts/voice/scenarios.ts`, run with `pnpm voice:eval --scenario packages` ([voice testing](../voice/testing.md#check-an-info-package-call)): a caller who asks, one who corrects a letter, one who turns the offer down and one who asks for a package that doesn't exist. They need an OpenAI key, and haven't run yet.
- `packages/domain/src/server/infoPackages/guards.integration.test.ts`, on PostgreSQL, under the worker's own login: each of Resend's events on an email and the order they can't undo, the deployment's list stopping another business's send, a pause at the second bounce for good of 20 emails and at the second complaint of the week, with its audit row, snapshot refresh, alert and log line, counting afresh after **Resume sending**, the once-a-day limit alert and none for the dashboard's sends, a stored event applied through the worker's job, and the privacy sweep's deletion. `packages/shared/src/infoPackages.test.ts` holds the pause rules at their edges, and `contentRetention.test.ts` the sweep's query.
- `packages/domain/src/server/infoPackages/requests.integration.test.ts`, on PostgreSQL: the call summary's list of packages, requests saved once and counted nowhere, a request sent or dismissed and what each writes, a request going with its package, and sending by hand from a contact or a call with its language, links and refusals. `packages/agent-core/src/callSummary.test.ts` and `apps/worker/src/handlers.callSummary.test.ts`: the summary's package names, their cleaning, and saving them only while the switch is on. `send-package-dialog.test.tsx`, `live-package-sent-surface.test.tsx`, `call-package-emails.test.tsx` and `live-contact-detail-surface.test.tsx`: the form, the waiting requests and who sees **Send a package**.
- The other languages: `input.test.ts` reads them, `library.integration.test.ts` keeps them and has the database refuse a fifth, `sending.integration.test.ts` sends each person their language's text or the main one, the test route's `route.test.ts` sends the test in the language asked for, and `live-package-editor.test.tsx` adds, removes, previews and saves them.
- The API: `packages/domain/src/server/publicApi/packages.integration.test.ts`, on PostgreSQL, lists, reads and sends through a key, maps each refusal, and records `info_package.sent` once when the worker sends an email and never for a test; `apps/admin/src/lib/public-api/package-routes.test.ts` checks the switch, the scopes, the filters and the body; `packages/cli/src/commands.test.ts` the CLI's commands; and the admin's `contract.test.ts` the labels and the OpenAPI file.
- The CSV file: `package-sent-export.test.ts` reads the log to its end or to 20,000 rows and writes the rows, and `live-package-sent-surface.test.tsx` saves the file under each filter and says when it fails.
- The review of 2026-12-07, on PostgreSQL: `erasing.integration.test.ts` keeps a deleted call's and contact's emails counted with no address, sends none that waited, and has the privacy sweep stop an email still queued a day on; `sending.integration.test.ts` holds an address's sends across businesses and keeps a deleted call's, chat's and contact's emails counted; `library.integration.test.ts` refuses in words to empty the subject of a package that is on, finds no package for an id that isn't one, and keeps an unsaved upload for a day; `offering.integration.test.ts` saves only the business's own conversation; `requests.integration.test.ts` sends nothing for a request that a teammate dismissed while two others were sending it; and `guards.integration.test.ts` leaves a business that isn't paused as it is on **Resume sending**.
- The review's other tests: `apps/worker/src/infoPackageSend.test.ts` builds the same email on every try, sends the files as links when a refusal is one a file can cause and sends no second email when it is of the key, and never marks an email that went **Failed**; `infoPackageGate.test.ts`, `liveCalls.test.ts` and `packages/jobs/src/fixedWindow.test.ts` count a website call's requests on a chat's counters; the session route's `route.test.ts` hands the worker a website call's visitor and keeps a prospect demo intake-only; `packages/agent-core/src/infoPackages.test.ts` offers a prospect demo no package and tells a call the address's domain only; `packages/shared/src/infoPackages.test.ts` holds the first name to two short words and fills only the text's own variables; `packageMailer.test.ts`, `s3.test.ts` and `local.test.ts` the mailers' refusals and links signed as of a time; and the admin's `live-package-editor.test.tsx`, `live-packages-surface.test.tsx`, `send-package-dialog.test.tsx` and `app/d/[token]/[itemId]/route.test.ts` the editor's draft, the list's **Delete**, the form's list that didn't load, and a download counted once its address is made.
- What keeps a package from sending: `package-issues.test.ts` holds the rules; `live-package-editor.test.tsx` an editor that opens with nothing in red, the red box and the marks a click shows, their links to the fields, the checks before a save, a test or a switch-on, and a draft saved unfinished; `package-settings-card.test.tsx` a card that opens with nothing in red, its marks once **Save settings** is clicked, and its link; and `live-packages-surface.test.tsx` the page's plain note.
- `apps/admin/app/api/webhooks/resend/route.test.ts` keeps a bounce's type and a failure's reason and never the address; `live-usage-surface.test.tsx`, `settings-notifications.test.tsx`, `package-settings-card.test.tsx` and `live-package-sent-surface.test.tsx` check the usage line, the alert's row, the pause's words and the statuses' words.

## Know what is still to build

- **Trying part 3 against GPT-Live:** the four call scenarios and a real call need an OpenAI key, and a chat on a deployment with the switch on.
- **Trying part 4 against Resend:** a webhook set up in Resend's dashboard with `RESEND_WEBHOOK_SECRET` on the admin, then a chat that asks for a package for each of Resend's simulation addresses: `delivered@resend.dev`, `bounced@resend.dev`, `complained@resend.dev` and `suppressed@resend.dev`. Labels such as `complained+1@resend.dev` and `complained+2@resend.dev` make two complaints, which pause the business. They count against Resend's quota like any email.
- **Phase 2** is built: requests that weren't sent, sending by hand, a package's text in several languages, the v1 API with its webhook event and CLI commands, and the Sent log as a CSV file.
- **Phase 3, each piece optional, as the design has it:** a business's own sending domain, a package's link sent by text, follow-up emails after a lawyer's read, and starter packages.
- **Trying requests on a real call:** a call where the caller asks for a package and the address stays unclear, to see the request on the Sent tab, then **Send** it.
- **The call scenarios again after the review:** GPT-Live's instructions changed on 2026-12-07 (a prospect demo lists no package, and a call hears only the address's domain), so `pnpm voice:eval --scenario packages` is owed before a merge, with an OpenAI key.
- **Limits the review of 2026-12-07 left:** through an SMTP server other than Resend's, a try that fails after the server took the email can send a second copy, which its `Message-ID`, made from the same key, lets most mail apps show as one; sends at the same moment may pass the deployment's hourly cap by a few emails; a browser call that the worker recovered after a restart has no visitor or IP count, though the business's own limits hold; edits that meet someone else's save stay only until the page is reloaded, with nothing that merges the two; and an email that went on a try whose saving failed is marked **Failed** when the team changes its package or turns its link off before the next try, which Resend then refuses as a changed email under the same key.
- Follow-up emails stay out, as the design recommends, until a lawyer has read them against CASL.
