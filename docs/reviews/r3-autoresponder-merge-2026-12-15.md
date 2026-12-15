# Review what develop/autoresponder brought to develop/r3, 2026-12-15

On 2026-12-15 the maintainer asked to merge `develop/autoresponder` into `develop/r3`, then for a full, deep code review of what it brings: new defects, bad patterns, security issues and problems in the JavaScript widgets. This page keeps what the review found and what changed. For how the features work now, read [info packages](../features/info-packages.md), [calendar integrations](../features/calendar-integrations.md) and the [website widget](../features/website-widget.md).

## Know what the merge brought

Every commit of `develop/r3` (`93a2b0a9`) was already in `develop/autoresponder` (`798c878e`), so the merge had no conflicts. It brought 440 files, with about 31,000 lines added and 1,900 removed, in fork PR #312, merged as `febdc53a`:

- **Info packages,** shown as **Autoresponders**, off unless `PACKAGES_ENABLED` is set, with migrations `0167` to `0171` and `0173` to `0175` ([info packages](../features/info-packages.md)).
- **Outlook, Cal.com and Calendly,** each hidden until its variables are set, with migration `0172` ([calendar integrations](../features/calendar-integrations.md)).
- **The website chat's 1,000-character message limit** (fork PR #309) and **web addresses from the knowledge in answers** (fork PR #310).

Fork PR #311, open into `develop/autoresponder` at the time, isn't part of it.

## Know how it was done

The review made four passes over the merge's changes (`develop/r3...develop/autoresponder`):

- **Correctness.** An automated reviewer read the whole change and listed seven findings. Each was then checked against the code: two held up, and the rest are [left as notes](#know-what-is-left).
- **Security.** Three reviewers each took one area: calendars and schedulers, info packages, and the widget and the receptionist. They checked who may call each new route, the tokens, webhook signatures, uploads, the email's HTML and headers, requests to other services, row level security on the new tables, and the replies the widget renders. CodeQL's check on the pull request flagged five alerts. Each alert and finding was then checked by running the code.
- **The JavaScript widgets.** The chat window's new parts were read by hand: the call's captions and links, the download cards, links in replies, the message limit, and the voice hook's links token. The loader (`packages/embed`) is unchanged by the merge.
- **Patterns.** The added code was searched for swallowed errors, casts, timers and patterns that go back over their input.

No reviewer found a way to read or change another business's data, to act without signing in, or to run code. The one serious problem lets a request keep the server busy.

## Know what happened to each finding

Each fix has a test that failed without it.

| Area | What the review found | What changed | Test |
| --- | --- | --- | --- |
| A package's text | `PATCH /api/packages/{id}` reads the email's text before it checks who sent it, and the proxy's origin check stops only a browser. Two patterns there went back over long runs of spaces. Trimming each line's end (`/[ \t]+$/gm`) ran before the text's length was checked: 40,000 tabs took 3.4 seconds, 100,000 took 25, and a megabyte would take most of an hour. Finding variables (`/\{\{\s*([^}]*?)\s*\}\}/`) slowed with the cube of the length: a `{{` before 2,000 line breaks took 3 seconds, and about 25 at the 4,000-character limit, five times over with the four other languages. So one request, from someone not signed in, could hold the server, the widget's chats and the webhooks with it, for minutes. This needs `PACKAGES_ENABLED`, and the access gate stops it on a gated deployment. CodeQL flagged the second pattern, the one that fills variables (`/([ \t]*)\{\{…/`, 23 milliseconds at the limit) and the one that trims Resend's failure reason (`/^_+|_+$/`) | Line ends, variables and the spaces before an empty variable are found with loops and `indexOf`, in one pass. Resend's failure reason is split into its words instead. The results are the same: a test compares the new code with the old patterns on 3,000 short texts | `packages/shared/src/infoPackages.test.ts`, `input.test.ts`, `events.test.ts` |
| A call's or a chat's packages | An email that never went, because the provider refused it or its suppression list held it, still counted toward a call's or a chat's two packages and its rule of one address a package. The [limits](../features/info-packages.md#limits) say such emails count toward none. So after an email to a misheard address failed, the right address couldn't get the package in that chat | Only emails that went count, as for the other limits | `sending.integration.test.ts` |
| Comments | Three comments said a visitor may ask for 3 package emails an hour, though the limit has been 5 since fork PR #308 | Corrected | None needed |

These checks were run on the fixes: the typecheck of the shared and domain packages, the shared package's tests (17), the info package, package API and scheduler tests against PostgreSQL 16 (118), the admin's package screens (96) and the email provider's tests (86). The pull request's CI runs every suite.

## Know what holds

- **Calendars and schedulers.** The OAuth state is signed, names its provider, its user and its business, and works once. A callback refuses a state made for another user. PKCE's verifier never reaches the browser. Webhooks check their signatures in constant time. Requests go only to the providers' own addresses, and their tokens are sealed.
- **Info packages.** Download and unsubscribe tokens carry an HMAC under a key of their own and are compared in constant time. The pages they open escape every value. Every route checks the role the docs give it. Every new table has forced row level security, and the deployment's suppression list is reachable only through its functions. Files are named by the server and checked when the upload ends. The email escapes the business's and the visitor's words and keeps line breaks out of its headers.
- **The widget and the receptionist.** Replies are escaped before any link is made, and only http(s) addresses become links. Download cards show only links to the deployment's own `/d/` page. The model never sees a download token. The call's links token is signed for one business and one call, and links are listed only for that call. The new parts of the chat window clean up their timers and ignore answers from a call that has ended.

## Know what is left

- **CodeQL's two "password hash" alerts** on `apps/admin/src/lib/google-calendar-oauth.ts` flag an HMAC of the OAuth state and of the PKCE verifier. That isn't a password, as was decided for fork PR #300. They need dismissing again on `develop/r3` ([open items](../project/open-items.md#do-these-on-github)).
- **Request bodies of any size.** `readJson` in `apps/admin/src/lib/request-input.ts` reads a dashboard route's whole body, of any size, often before the session is checked. Reading is now linear, but a cap on the body, or checking the session first, would bound the work. Either touches every dashboard route, so it waits on the maintainer ([decide these](../project/open-items.md#decide-these)).
- **Cancels that fail without a word.** When LobbyStack can't record its copy of a Cal.com or Calendly booking, or can't take a Calendly move, it cancels the booking it just made, and drops any error (`cancelThere` in `schedulers/booking.ts`, `cancelNew` in `schedulers/reschedule.ts`). If that cancel fails, the scheduler keeps a booking LobbyStack doesn't know about, and confirms it to the person by email, and nothing is logged.
- **Small behaviours to confirm or change:**
  - Turning an email's link off while the email waits to go sends it with a dead link.
  - Deleting a package that only had tests deletes the tests, which gives the day's 10 back.
  - The 10 tests a day also count tests that failed.
  - A website call that showed a package's link still records a request for the team when its summary hears the caller ask for that package.
  - An email whose row changes status while the worker sends it can lose the provider's ID, so a later complaint can't find it.
- **Below the security bar:**
  - `/d/` sends a visitor on to the https links a business put in its package, as designed.
  - A sender name equal to the app's name drops "via".
  - A refusal's reason can tell a business that an address bounced or was emailed by another business that day.
  - A package request or a chat booking fills a contact's empty email with an address nobody confirmed.
