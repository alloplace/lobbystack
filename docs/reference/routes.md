# LobbyStack route catalog

Every page and HTTP route in the LobbyStack code, written against **https://demo.alloplace.com**, as the starting point for its documentation.

| | |
|---|---|
| Base URL | `https://demo.alloplace.com` |
| Code | `devresponse/lobbystack`, branch `main` at `da1f548` (2026-10-24). First written at `d18f916` (2026-10-18); the routes fork PRs #50 to #76 added or changed were brought up to `da1f548` on 2026-10-24, and fork PR #84's, for the email after each call and the notice after a call's greeting, added on 2026-10-26 (section 16). The brand step and its route were updated on 2026-10-27 for fork PR #87, which uses the only brand besides LobbyStack on an address no brand claims, and the plan step, `GET /api/billing` and `GET /api/v1/billing/plans` the same day for fork PR #88, which shows the brand's `billing.json` before a deployment's first apply, and again for fork PR #89, which shows a yearly price's month in whole units. The Integrations and API keys pages were updated on 2026-10-28 for fork PR #94's Zapier card and **Set up for Zapier**, and the same day for fork PR #95's Make card and **Set up for Make**. `POST /api/webhooks/openai/live` and `POST /internal/live/attach` were updated on 2026-10-29 for fork PR #96, which opens phone calls with the recorded greeting. Home, Calls, the call and contact pages, `GET /api/dashboard`, `GET /api/calls`, `GET` and `PATCH /api/calls/{callId}` and `GET /api/contacts/{contactId}` were updated on 2026-10-30 for fork PR #100, which archives calls, and the Team page and `GET` and `DELETE /api/businesses` the same day for fork PR #101, which deletes a business, and the Team page, `/{locale}/cancel-account` and `/api/businesses/cancellation` the same day for fork PR #102, which cancels an account. Home, the Knowledge page, the four number searches and the password reset routes were updated the same day for fork PR #105, which adds `/api/knowledge/questions` and `/api/knowledge/questions/{questionId}` for the unanswered questions inbox, answers a number search without Twilio with 503 `phone_numbers_unavailable`, and turns Better Auth's link reset off. Home, the Knowledge page and the two questions routes were updated on 2026-10-31 for fork PR #107, which adds `/agent/questions`, the Questions page, and Home, Messages, `GET /api/dashboard` and `GET` and `PATCH /api/messages` the same day for fork PR #108, which archives conversations. The brand step and its route were updated on 2026-11-01 for fork PR #112, which adds RealInfoBot as a second brand besides LobbyStack. The website, documents and greeting steps and `POST /api/knowledge` were updated on 2026-11-02 for fork PR #127, which adds `POST /api/onboarding/website` so the website step saves the address and reads nothing; the counts in section 1 now include it and fork PR #105's two questions routes. The website step's title was changed the same day for fork PR #128. `POST /api/v1/knowledge/search`, the receptionist's knowledge search with every stage shown, was added on 2026-11-03 for fork PR #130; the counts in section 1 include it. The pages and routes several receptionists add or change were updated on 2026-11-03 for fork PR #129: the Receptionists page (`/agent/receptionists`), receptionist pages (`/profile/{slug}/{handle}`), QR links (`/q/{code}`), the routes under `/api/receptionists` and `/api/entry-links`, `/api/knowledge/audience`, `/api/knowledge/website-rules` and `PATCH /api/phone-numbers/{phoneNumberId}`; the receptionist on Calls, Messages, AI settings, Knowledge, Questions and the phone number, widget, public profile and QR code pages and their routes; the widget API, browser calls and `POST /api/webhooks/openai/live`, which find the receptionist that answers; and `GET /api/v1/billing/plans` and `GET /api/v1/billing/catalog`, which say how many receptionists each plan includes. The counts in section 1 include them. `/q/{code}`, `/api/knowledge/audience`, `/api/knowledge/website-rules`, `/settings/plan` and `/onboarding/plan` were updated the same day for fork PR #132, which goes into fork PR #129's branch: a QR link to an unpublished page answers 404 and counts nothing, ids come in any letter case, a typed rule path is saved encoded, and the plan screens name each plan's receptionists. `GET /api/receptionists` was updated the same day for fork PR #133, also into fork PR #129's branch: its `allowance` says what would raise the limit, which the Receptionists page offers. `POST /api/test-call/greeting`, which gets the dashboard's test call its greeting's recording before the call starts, and the worker's `POST /internal/live/greeting` were added on 2026-11-05 for fork PR #139, also into fork PR #129's branch, and `POST /api/webhooks/openai/live` updated for its recorded greetings on by default; the counts in section 1 include them. `POST /api/webhooks/stripe` and `POST /api/webhooks/stripe/meter-errors` were added on 2026-11-08 for step 12 of Stripe billing ([Stripe billing](../billing/stripe-history.md)), on fork PR #129's branch, and `POST /api/webhooks/polar` updated to answer 404 on a deployment billed through Stripe; the counts in section 1 include them. `POST /api/billing/subscription`, and the v1 `POST` and `DELETE /api/v1/billing/cancellation`, `DELETE /api/v1/billing/scheduled-change` and `GET /api/v1/billing/subscription-changes/{change_id}`, were added the same day for step 15, and `/settings/plan` updated for its Cancel plan, Resume and Keep my plan; the counts in section 1 include them. The v1 routes for several receptionists were added on 2026-11-09, also on fork PR #129's branch: `/receptionists` and its actions, `PATCH /phone-numbers/{phone_number_id}`, `/qr-links`, `/knowledge/audience`, `/knowledge/website-rules` and `/knowledge/questions`; the route file counts in section 1 were counted again from the files then. `/settings/usage`, `/settings/plan`, `/settings/phone-number`, `/onboarding/plan` and `GET /api/billing` were updated the same day for prepaid minute packs (migration `0148`, [prepaid packs](../features/prepaid-packs.md)). `POST` and `GET /api/billing/packs/checkout`, `POST /api/v1/billing/packs/checkout` and `GET /api/v1/billing/packs/checkout/{checkout_id}`, which buy a pack, were added the same day, `GET /api/v1/billing` updated for its `packs`, `POST /api/billing/checkout`, `POST /api/billing/subscription` and `POST /api/v1/billing/checkout` for a business on a pack and a pack checkout still open, `DELETE /api/businesses` for a pack checkout someone could still pay, and `POST /api/webhooks/stripe` for a pack's payments and disputes; the counts in section 1 include them, and section 8's own count was counted again from its tables. `/settings/plan`, `/onboarding/plan`, `POST` and `GET /api/billing/packs/checkout` and `GET /api/v1/billing/packs/checkout/{checkout_id}` were updated the same day for the packs' review (migration `0149`): a checkout says what became of its pack, a plan the business starts closes its open pack checkouts, onboarding's return from a pack's payment page picks its next step from billing read after the payment, and a business on a pack can enter a promo code. The workspace menu, `/onboarding/business`, `/{locale}/accept-invite`, `/{locale}/claim-demo`, `GET` and `POST /api/businesses`, `POST /api/team/accept`, `POST /api/demo/claim` and the `POST /api/v1/businesses` row of section 17 were updated on 2026-11-11 for fork PR #154, on fork PR #129's branch, which takes how many businesses one account may own from the brand's `billing.json`, the same on every plan or a number for each (migration `0150`). `/onboarding/plan`, `/settings/plan`'s upgrade dialog and `POST /api/billing/packs/checkout` were updated the same day for fork PR #156, on `releases/r2`, which gives prepaid packs cards of their own on the plan screens where the brand's `billing.json` names them. The help center's index, its pages and its Markdown file (`/{locale}/help`, `/{locale}/help/{screen}` and `/{locale}/help.md`) were added to section 5 on 2026-11-13, on `releases/r2` ([help pages](../features/help-pages.md)); the counts in section 1 include them. The access gate was added to section 2 on 2026-11-15 for fork PR #176, on `releases/r2`: with `PROTECTION_TOKEN` set on the admin, the proxy answers 404 at every address but the open routes until a browser opens the access link ([close a test deployment to strangers](../features/access-gate.md)). It adds no route. The Team page's `POST`, `PATCH` and `DELETE /api/team`, `POST /api/team/accept`, the v1 team routes and `DELETE /api/businesses` were updated on 2026-11-15 for fork PR #180, on `develop/r2`: the domain audits every team change as `team.*`, the same for the dashboard and the API, and a deleted business's audit log stays (migration `0152`). The four webhooks for texts, emails and calls (section 12) were updated the same day for fork PR #181, on `develop/r2`: each answers a delivery it can't handle with an error ID, 400 for one it can't read and 5xx for a failure, and leaves a warning or an error report. `GET /api/internal/fleet` was added to section 13 the same day for fork PR #185, on `develop/r2`: it lists every copy of the admin and the worker from their heartbeats in Redis, for an uptime check, and takes only `FLEET_STATUS_TOKEN` ([watch every copy](../features/observability.md#watch-every-copy)). The onboarding pages (section 4), `POST /api/businesses` and `POST /api/onboarding/stage` were updated on 2026-11-21 for fork PR #224, on `develop/r2`: the plan step comes right after the business's name, and only on a deployment that takes payments ([onboarding](../features/onboarding.md#choose-the-plan-right-after-the-name)). It adds no route. Top-ups added `POST /api/billing/top-ups`, `POST /api/v1/billing/top-ups` and `DELETE /api/v1/billing/top-ups/{top_up_id}` on 2026-11-26 for fork PR #243, on `develop/r2`, and changed the Plan and Usage pages, `GET /api/billing`, `POST /api/billing/promo`, `GET /api/v1/billing` and the promo code routes of the v1 API (migration `0154`, [top-ups](../features/top-ups.md)); the counts in section 1 include them. The All businesses page, `/businesses`, and `GET /api/account/businesses` were added on 2026-11-28 for fork PR #252, on `develop/r3`: every business an account belongs to on one page, read with one statement (migrations `0156` to `0158`, [all businesses](../features/all-businesses.md)). The workspace menu, the user menu and the onboarding step shell gained their ways to it, and the workspace menu a search past 10 businesses. The counts in section 1 include them, and now also the top-up checkout's three route files and four method and path pairs (fork PR #244), which they had left out. Translations added `GET` and `PUT /api/translation-settings` on 2026-11-30, on `develop/r3`, and changed the call page, Messages, AI settings, `GET` and `PATCH /api/calls/{callId}`, `GET` and `PATCH /api/messages`, `GET` and `PATCH /api/v1/business` and `GET /api/v1/calls/{call_id}` (migration `0159`, [translations](../features/translations.md)); the counts in section 1 include them. Blocking a caller's number changed the call page, the Contacts page, `GET` and `PATCH /api/calls/{callId}` and `GET /api/contacts` on 2026-11-30 for fork PR #262, on `develop/r3`, with no new route ([calls](../features/calls.md#block-a-callers-number)). Industry starter knowledge added the onboarding page `/onboarding/industry`, `POST /api/onboarding/industry`, `GET`, `POST` and `DELETE /api/knowledge/starter`, `POST /api/knowledge/starter/review` and five v1 operations under `/api/v1/starter-knowledge` on 2026-12-01 for fork PR #265, on `develop/r3`, and changed `/onboarding/attribution`, which sends a visit to the industry step where `STARTER_KNOWLEDGE_ENABLED` is on (migration `0160`, [starter knowledge](../features/starter-knowledge.md)); the counts in section 1 include them. Fork PR #266, on `develop/r3`, changed the industry step's page, the Knowledge page's picker, `POST /api/onboarding/industry`, `POST /api/knowledge/starter`, and `GET /api/v1/starter-knowledge/industries` and `POST /api/v1/starter-knowledge` on 2026-12-01, with no new route: the cards sit two to a row with a line on each industry, and all of them offer, and accept, only the industries the deployment's brand and variables choose. Deleting a call added `DELETE /api/calls/{callId}` on 2026-12-02 for fork PR #269, on `develop/r3`, and changed the call page, the Contacts and contact pages and `DELETE /api/contacts/{contactId}`, which deletes a contact with no number and no email together with its calls ([calls](../features/calls.md#delete-a-call)); the counts in section 1 include it. The Surveys page, `/agent/surveys`, a survey's editor, `/agent/surveys/{surveyId}`, and the routes under `/api/surveys` were added on 2026-12-01, on `develop/survey` (migration `0161`, [surveys](../features/surveys.md)); the counts in section 1 include them. `GET /api/widget/config` and `POST /api/widget/chat` were updated the same day, on `develop/survey`, for a website chat that runs its receptionist's survey (migration `0163`), with no new route, and the chat window's entry, `/embed/{key}`, for the card and the opening it shows before such a survey starts. The entries for `/q/{code}`, `/profile/{slug}/{handle}`, `POST /api/widget/session`, `POST /api/widget/session/verify`, `POST /api/widget/chat`, `POST /api/voice/live/session` and `POST /api/webhooks/openai/live` were updated the same day, on `develop/survey`, for the response a survey's call starts and the QR sign a response names, with no new route. A survey's results page, `/agent/surveys/{surveyId}/results`, with `GET /api/surveys/{surveyId}/results` and `GET /api/surveys/{surveyId}/responses`, was added the same day, on `develop/survey`, with no migration ([surveys](../features/surveys.md#read-a-surveys-results)); the counts in section 1 include them, and the entries for the Surveys page and a survey's editor name their **Results** links. A survey's cohorts, with `GET` and `POST /api/surveys/{surveyId}/cohorts` and `PATCH` and `DELETE /api/surveys/{surveyId}/cohorts/{cohortId}`, were added the same day, on `develop/survey` (migration `0164`, [surveys](../features/surveys.md#group-a-surveys-responses-into-cohorts)); the counts in section 1 include them, and the entries for the results page, `GET /api/surveys/{surveyId}/results` and `GET /api/surveys/{surveyId}/responses` were updated for the cohort they take and the cohorts they name. The entries for the results page, the Notifications page and `PATCH /api/surveys/{surveyId}/cohorts/{cohortId}` were updated the same day, on `develop/survey`, for the alert a cohort sends the team ([surveys](../features/surveys.md#know-what-the-team-is-told-of-a-cohort)), with no new route and no migration. The entries for the results page and `GET /api/surveys/{surveyId}/responses` were updated the same day, on `develop/survey`, for the cohort and the response the page's address can name and the one response the route gives by its id ([surveys](../features/surveys.md#read-a-surveys-results)), again with no new route and no migration. The entries for the results page, `GET /api/surveys/{surveyId}/results`, `GET /api/surveys/{surveyId}/responses` and `POST /api/voice/live/session` were updated the same day, on `develop/survey`, for a person's repeats, which the results leave out unless asked (migration `0165`, [surveys](../features/surveys.md#count-a-person-once)), with no new route. The entries for the results page, the Notifications page, `POST /api/widget/chat` and `POST /api/voice/live/session` were updated the same day, on `develop/survey`, for the alert on many responses from one QR sign and the sign the results page's address can name ([surveys](../features/surveys.md#know-what-the-team-is-told-of-a-burst)), again with no new route and no migration. `POST /api/surveys/first-draft`, which has a text model write a survey's first draft for its editor, was added the same day, on `develop/survey`, with no migration ([surveys](../features/surveys.md#start-a-survey-from-a-first-draft)); the counts in section 1 include it, and the entry for a survey's editor names the card that calls it. The v1 API's four survey addresses, `GET /api/v1/surveys`, `GET /api/v1/surveys/{survey_id}`, `GET /api/v1/surveys/{survey_id}/responses` and `GET /api/v1/surveys/{survey_id}/responses/{response_id}`, were added on 2026-12-02, on `develop/survey`, under a new scope, `surveys:read`, with no migration ([surveys](../features/surveys.md#read-surveys-through-the-api)); the counts in section 1 include them. Two webhook events about a survey response, `survey_response.completed` and `survey_response.cohort_assigned`, were added the same day, on `develop/survey`, with no new route and no migration: an endpoint subscribes to them through the webhook addresses there already were, and a key needs `surveys:read` for them ([surveys](../features/surveys.md#send-a-response-to-another-system-when-it-ends)). Eight more v1 survey addresses, which add a survey and change it, were added the same day, on `develop/survey`, under a second new scope, `surveys:write`, with no migration: `POST /api/v1/surveys`, `PATCH` and `DELETE /api/v1/surveys/{survey_id}`, and `POST /api/v1/surveys/{survey_id}/publish`, `/pause`, `/resume`, `/archive` and `/restore` ([surveys](../features/surveys.md#change-a-survey-through-the-api)); five route files came with them, and the counts in section 1 include them. Since fork PR #273, on 2026-12-04, every survey page and route of `develop/survey` is on `develop/r3` too, and the three survey pages answer 404 there and on `develop/survey` unless `SURVEY_ENABLED` is on. Since fork PR #279, on 2026-12-05, on `develop/r3`, `/embed.js` and `/embed/{key}` also draw the Talk button (`mode=talk`), a second snippet that puts only a call button on a website ([website widget](../features/website-widget.md#put-only-a-talk-button-on-a-page)); `/profile/{slug}` and its receptionist pages show the chat or only the Talk button, as the page's settings say in a new `widgetMode` (`widget_mode` in `GET` and `PATCH /api/v1/public-profile`; migration 0166; [public profile](../features/public-profile-and-qr.md#show-the-chat-or-only-the-talk-button)); and a website call no longer needs the business to have a phone number (`GET /api/widget/config`, `POST /api/voice/live/session`). No route was added, so the counts in section 1 are unchanged. Since fork PR #282, on 2026-12-05, on `develop/r3`, `/embed.js` sends an `ETag` and answers 304 to a browser that already has its loader, and `/embed/{key}` draws both widgets for phones, with providers and a stylesheet of its own ([website widget](../features/website-widget.md#know-how-it-behaves-on-phones)); no route was added. On `develop/autoresponder`, the v1 API's five info package addresses, `GET /api/v1/packages`, `GET /api/v1/packages/{package_id}`, `POST /api/v1/packages/{package_id}/send`, `GET /api/v1/package-emails` and `GET /api/v1/package-emails/{email_id}`, were added on 2026-12-07 under two new scopes, `packages:read` and `packages:write`, with an `info_package.sent` webhook event and no migration ([info packages](../features/info-packages.md#the-api)); the counts in section 1 include them. The Sent tab's **Export CSV**, the same day, reads `GET /api/package-deliveries` and adds no route. On 2026-12-08, on `develop/calendars` (merged into `develop/autoresponder` on 2026-12-12, not into `develop/r3` yet), Outlook added `GET /api/calendar/microsoft/start`, `/connect` and `/callback` and `POST /api/v1/calendars/microsoft/connect`; Cal.com and Calendly added `GET /api/calendar/calcom/start` and `/callback`, the same for `calendly`, `GET /api/schedulers`, `DELETE /api/schedulers/{connectionId}`, `GET` and `PUT /api/schedulers/{connectionId}/links`, and the webhooks `POST /api/webhooks/calcom/{businessId}/{connectionId}` and `POST /api/webhooks/calendly/{businessId}/{connectionId}` (migration `0172`, [calendar integrations](../features/calendar-integrations.md)). The Integrations page, `POST /api/v1/appointments` and `GET /api/v1/availability` changed with them. The counts in section 1 include them. On 2026-12-12, on `develop/autoresponder`, fork PR #304 has a website chat show a package's download link in the chat instead of emailing it (migration `0173`, [info packages](../features/info-packages.md#share-a-link-in-a-chat)): `POST /api/widget/chat` puts the link under the reply and `/embed/{key}` shows it as a card; the Sent log, its routes, a package's editor, `/d/{token}` and `GET /api/v1/packages/{package_id}` changed with it. No route was added, so the counts in section 1 are unchanged. On 2026-12-13, on `develop/autoresponder`, fork PR #307 has a call from the website chat's call button show a package's download link in the chat window too (migration `0174`, [info packages](../features/info-packages.md#show-a-link-during-a-website-call)): `POST /api/voice/live/session/links` was added, `POST /api/voice/live/session` takes `links` and answers with a `linksToken`, and `/embed/{key}` shows the call's links as cards under its captions. The counts in section 1 include the new route. On 2026-12-15, fork PR #311, opened into `develop/autoresponder` and on `develop/locations` since 2026-12-19, has the first onboarding step ask for the owner's name and the business's street, postal code and country (migration `0176`, [onboarding](../features/onboarding.md#name-the-business)): `/onboarding/business`, `POST /api/businesses` and `PATCH /api/businesses` changed with it. No route was added, so the counts in section 1 are unchanged. It reached `develop/locations` on 2026-12-19, where the address also becomes the first listing's own location on RealInfoBot ([listings](../features/receptionists.md#make-each-receptionist-a-listing)). On 2026-12-16, on `develop/locations`, fork PR #315 gives each receptionist a location of its own (migration `0178`, [receptionists](../features/receptionists.md#give-each-receptionist-its-location)): it adds `GET`, `PATCH` and `DELETE /api/v1/receptionists/{receptionist_id}/location` and the `update_receptionist_location` MCP tool, and changes `GET` and `POST /api/receptionists`, `PATCH /api/receptionists/{receptionistId}` and `GET /api/receptionists/choices`, the v1 operations that return receptionists, the AI agents page, `/profile/{slug}` and its receptionist pages, and the QR code page. The counts in section 1 include the new route and tool. On 2026-12-16, on `develop/locations`, fork PR #317 adds a listing's details to the location, a receptionist's own opening hours and a stored view of the snapshot for each receptionist (migrations `0181` to `0183`, [receptionists](../features/receptionists.md#give-a-listing-its-details)): it adds `GET`, `PATCH` and `DELETE /api/v1/receptionists/{receptionist_id}/hours` and the `update_receptionist_hours` MCP tool, and changes `GET` and `POST /api/receptionists` and `PATCH /api/receptionists/{receptionistId}` (`hours`), the v1 location operations and every v1 operation that returns receptionists (the listing details, `hours`), the AI agents page, `/profile/{slug}` and its receptionist pages (the listing card, `RealEstateListing` data, a receptionist's own hours), and `GET /api/widget/config`, `POST /api/widget/chat`, `POST /api/voice/live/session`, `POST /api/test-call/greeting` and `POST /api/webhooks/openai/live`, which read the answering receptionist's stored view. The counts in section 1 include the new route and tool. On 2026-12-19, on `develop/locations`, fork PR #323 has `PATCH /api/businesses` pass on only the fields it names, and `/onboarding/business` ask for the saved details again after the browser's Back and send only what the owner changed until they arrive ([onboarding](../features/onboarding.md#name-the-business)). No route was added, so the counts in section 1 are unchanged. The same day, on `develop/locations`, fork PR #325 lets a QR link open a web address on another website, an external link, whose scans are counted before the redirect (migration `0184`, [public profile](../features/public-profile-and-qr.md#point-a-code-at-another-website)): `/settings/qrcode`, `GET` and `HEAD /q/{code}`, `GET` and `POST /api/entry-links`, `PATCH /api/entry-links/{linkId}` and the v1 `/qr-links` operations changed with it. No route was added, so the counts in section 1 are unchanged. The same day, on `develop/locations`, fork PR #328 gave `/settings/qrcode` a link of its own in the sidebar, **QR codes**, and fork PR #332 moved **Analytics** into the sidebar's **General** group: only the two entries' **Where to find it** changed, and no route was added. The same day, on `develop/locations`, fork PR #336 has `GET /api/v1/openapi.json` hold the plan wording, `PlanDisplayText`, as a component of its own, so every reference in the document resolves; no route was added. The same day, on `develop/sms`, fork PR #330 adds `GET` and `PUT /api/text-reply-settings` (migration `0186`), and fork PR #335 the screens that use them, with no new route: **Answer texts** and each receptionist's **SMS instructions** on AI settings, the take-over of texts and the mark on the receptionist's messages in Messages, and the failed text reply's alert in Notifications ([let the receptionist answer texts](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)). Fork PR #340 adds `textRepliesEnabled` to `GET /api/billing` and the replies' meter and allowance to `/settings/usage`, `/settings/plan` and `/onboarding/plan`, and fork PR #341 the replies' allowance to `GET /api/v1/billing/plans`, with no new route. On 2026-12-20, on `develop/sms`, fork PR #345 adds `GET` and `PATCH /api/v1/text-reply-settings`, which answer 404 while `AI_TEXT_REPLIES_ENABLED` is off, and the MCP tools `get_text_reply_settings` and `update_text_reply_settings`, listed only while it is on, and names the alert for a failed text reply, `text_reply_failed`, in `GET` and `PATCH /api/v1/notification-preferences` ([let the receptionist answer texts](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)). The counts in section 1 include the new route and tools. The same day, on `develop/sms`, fork PR #347 lets each receptionist's texts be switched off on their own (migration `0189`): `GET` and `PUT /api/text-reply-settings` and `GET` and `PATCH /api/v1/text-reply-settings` list and switch them, **AI settings** shows the switch, and `update_text_reply_settings` takes them. No route was added, so the counts in section 1 are unchanged. The same day, on `develop/sms`, fork PR #349 has `POST /api/webhooks/twilio/status` keep Twilio's error code beside a text's status, with no new route, and fork PR #351 adds `GET /api/v1/texts/{text_id}` under a new scope, `texts:read`, and two webhook events, `text.received` and `text.sent`, which `POST /api/webhooks/twilio/sms` and `POST /api/webhooks/twilio/status` emit ([read texts](../features/api-cli-integrations.md#read-texts)). The counts in section 1 include the new route. The same day, on `develop/sms`, fork PR #357 shows the team the pictures and files customers text ([see the pictures people text](../features/sms.md#see-the-pictures-people-text)): it adds `GET /api/messages/{messageId}/media/{index}`, which passes one on from Twilio, and changes Messages, `GET /api/messages` (`media` on a thread's messages, `mediaType` on the list's rows), `POST /api/webhooks/twilio/sms`, which saves each file's SID and type, and `GET /api/v1/texts/{text_id}` with its events (`media`, the files' types). The counts in section 1 include the new route. The same day, on `develop/sms`, the counts in section 1 and section 8's own were counted again from the files, which they had fallen behind before `develop/sms`: the browser calls' `POST /api/voice/live/session/links` (fork PR #307), two dashboard route files and four pairs, one v1 operation, and the info packages' layout. The same day, on `develop/sms`, fork PR #363, an independent code review, limits `GET /api/messages/{messageId}/media/{index}` to 600 fetches a person and 3,000 a business an hour and stops the browser keeping its answer, and has `GET /api/v1/ai-traces` and `GET /api/v1/ai-traces/{trace_id}` give the traces of replies to texts only to a key with `texts:read` as well; no route was added. |
| How it was made | Read from the code, including every entry file and the files it calls. No route was tried against the live site. |
| What runs at the base URL | `apps/admin`: the dashboard, sign-in pages, public business pages, the website widget, every HTTP API and the MCP server |
| Also listed | The worker's internal routes (section 14), the control panel's pages (section 15) and the marketing site's pages (section 16). None of them is served at demo.alloplace.com. |

This catalog was written in the project's notes and moved into the repository on 2026-10-24. Change it in the same pull request as a route, and see section 17 for where each list comes from.

## Contents

- [1. Counts](#1-counts)
- [2. How to read this catalog](#2-how-to-read-this-catalog)
- [3. Dashboard pages](#3-dashboard-pages)
- [4. Onboarding pages](#4-onboarding-pages)
- [5. Sign-in, account and help pages](#5-sign-in-account-and-help-pages)
- [6. Public business page and website widget](#6-public-business-page-and-website-widget)
- [7. Browser calls](#7-browser-calls)
- [8. Dashboard API](#8-dashboard-api)
- [9. Public API (v1)](#9-public-api-v1)
- [10. MCP server and OAuth discovery](#10-mcp-server-and-oauth-discovery)
- [11. Sign-in service (Better Auth)](#11-sign-in-service-better-auth)
- [12. Inbound webhooks](#12-inbound-webhooks)
- [13. Health, operations and static files](#13-health-operations-and-static-files)
- [14. Worker (internal)](#14-worker-internal)
- [15. Control panel (separate)](#15-control-panel-separate)
- [16. Marketing site (separate)](#16-marketing-site-separate)
- [17. Keeping this catalog current](#17-keeping-this-catalog-current)
- [18. Things that look unintended](#18-things-that-look-unintended)

## 1. Counts

| Area | Route files | Method and path pairs | Section |
|---|---|---|---|
| Dashboard pages | 41 pages |  | 3 |
| Onboarding pages | 11 pages |  | 4 |
| Sign-in, account and help pages | 15 pages, each in 4 languages (help in English only), 1 route | 1 | 5 |
| Public business page, receptionist pages, QR links, widget chat window and loader | 3 pages, 2 routes | 3 | 6 |
| Info package email links, on `develop/autoresponder` | 4 routes | 7 | 6 |
| Website widget API | 7 | 8 | 7 |
| Browser calls | 5 | 7 | 7 |
| Dashboard API | 132 | 210 | 8 |
| Public API (v1) | 120 (one catches unknown paths) | 165: 164 operations and the OpenAPI document | 9 |
| MCP server | 1 | 3 (25 tools) | 10 |
| OAuth discovery and redirects | 6 | 10 | 10 |
| Sign-in service (Better Auth) | 2 | 20 in use, 21 served but unused, 20 turned off | 11 |
| Inbound webhooks | 9 | 9 | 12 |
| Health and operations | 4 | 4 | 13 |
| Worker (internal, not at the base URL) | 1 server | 5 | 14 |
| Control panel (its own address, not the base URL) | 7 pages, 1 route | 8 | 15 |

In all, `apps/admin` has 70 page files and 293 route files, which answer 430 method and path pairs (Better Auth's endpoints counted once, as its catch-all route).

Every table also names the **entry file** of each route, the file that receives the request, and a summary of each entry file follows its table: 293 route files, 70 pages, 12 layouts and 1 not-found page in `apps/admin`, the widget loader script, the worker's 2 route files, and the marketing site's 31 pages and files.

## 2. How to read this catalog

- **Addresses** are full URLs on `https://demo.alloplace.com`. A name in braces is a value you fill in, such as `{callId}`. `{locale}` is one of `en`, `fr`, `es` or `sr`.
- **Which business.** Dashboard pages and the dashboard API act on the signed-in person's active business, which the workspace menu and the All businesses page switch (`POST /api/businesses/switch`). `GET /api/account/businesses` is the exception: it acts on the account and reads every business the person belongs to, whichever is active. An API call can name another business with `?businessId=` or an `x-business-id` header. Rows marked "Needs `businessId`" answer 400 unless it is named that way. Where a row says so, the request body works too, and those routes answer 500 instead of 400 when it is missing. `POST /api/knowledge` takes it only in the body.
- **Sessions.** The dashboard API works with the sign-in cookie only; a signed-out call answers 401.
- **Cross-site protection.** The dashboard API refuses POST, PUT, PATCH and DELETE whose Origin (or Referer) isn't the app's own address. These are exempt: `/api/auth`, `/api/webhooks`, `/api/health`, `/api/voice`, `/api/widget/...`, `/api/v1/...`, `/api/mcp` and `/api/storage/local`.
- **Maintenance mode.** With `LOBBYSTACK_MAINTENANCE_MODE=true`, every webhook, every API call except GET or HEAD on the two health checks, and every POST, PUT, PATCH or DELETE answers 503 with `Retry-After: 60`.
- **The access gate.** With `PROTECTION_TOKEN` set on the admin, which is for test deployments (fork PR #176 on `releases/r2`), every address the proxy handles answers 404 "Not found" unless the request carries the access cookie, or the token in an `X-Protection-Token` header. A GET or HEAD with `?access=<the token>` answers 303 to the same address without it and sets the cookie, for 30 days. These stay open, since a service or another website calls them: `/api/webhooks/...`, `/api/health/live` and `/api/health/ready`, `/embed.js`, `/embed/...`, `/api/widget/...`, `/api/voice/live/session`, `/api/voice/live/session/end`, `/api/voice/live/session/links` and `/api/voice/live/session/text`, `/api/v1/...`, `/api/mcp`, the four `/.well-known/oauth-...` addresses, `/api/auth/oauth2/token`, `register`, `revoke` and `introspect`, `/api/storage/local`, `/api/internal/finance/export` and `/api/internal/fleet`. **Who** then says who may use a route once past the gate, so "Public" means public to a browser that was let in. Without the variable nothing here applies ([close a test deployment to strangers](../features/access-gate.md)).
- **Docs today** names the page under `mintlify/` that already covers the route; `mintlify/fr/` and `mintlify/es/` hold the same pages in French and Spanish. "None yet" means nothing covers it.
- **Entry file** is the file that receives the request, written as a path from the repository root. For a page it is the `page.tsx` that Next.js renders for that address; for an API route it is the `route.ts` whose exported function (`GET`, `POST` and so on) answers the method. After each table, **Entry files** summarizes every file in it: what the file is for, then how it handles each of its routes, with the files that hold the rest of the logic.

**Who** says who may use a page or route, with these labels. The public API, the MCP server, the widget and the webhooks use keys, tokens or signatures instead, and each section says which. In the code the roles are `viewer`, `scheduler`, `business_admin` and `business_owner`, and the entry file summaries use those names.

| Label | Meaning |
|---|---|
| Public | No sign-in needed |
| Signed in | Any signed-in account |
| Member | Any member of the business, from Viewer up |
| Scheduler+ | Scheduler, Admin or Owner |
| Admin+ | Admin or Owner |
| Demo operator | Only the account whose email is in `PROSPECT_DEMO_OPERATOR_EMAIL` |

### What runs before an entry file

Every request to the admin app passes through these first, so the entry file summaries don't repeat them.

1. **`apps/admin/proxy.ts`** (the Next.js proxy, formerly middleware) runs for every address except build files, images, `locales/`, `brand/` and the logo. With `PROTECTION_TOKEN` set it asks the access gate first (`decideAccess` in `apps/admin/src/lib/access-gate.ts`, under The access gate above): a closed address answers 404 without the cookie or the header, and 303 with the cookie when it carries the token, before anything else runs; what it lets through is answered with `Cache-Control: private, no-store`, every answer with `X-Robots-Tag: noindex, nofollow`, and the header never reaches a page or route. It then answers 503 in maintenance mode, redirects (308) language-free sign-in and help addresses to a language, sends help addresses in a language without help to English (307), sets the cache and security headers, passes the chosen language and the path on to the app in request headers, and refuses with 403 a POST, PUT, PATCH or DELETE under `/api/` whose Origin or Referer isn't one of the app's own addresses (the exemptions are under Cross-site protection above).
2. **A root layout** wraps every page. Each route group has its own: `(dashboard)/layout.tsx` (sign-in and onboarding checks, then the dashboard shell), `(onboarding)/layout.tsx`, `(public)/[locale]/layout.tsx` (the prerendered sign-in pages), `(sensitive)/[locale]/layout.tsx` (pages that carry tokens, rendered per request), `(help)/[locale]/layout.tsx` (the help center, prerendered only for the languages that have help), `(profile)/layout.tsx` (the public business page) and `(app)/layout.tsx` (the widget's chat window). Sections 3 to 6 summarize them. `apps/admin/app/error.tsx` and `apps/admin/app/global-error.tsx` show the error screen when a page fails.
3. **Dashboard API helpers** in `apps/admin/src/lib/api-helpers.ts`, used by the routes in section 8:
   - `requireApiSession` reads the sign-in cookie through Better Auth: 401 without a session, 503 `auth_unavailable` when the sign-in service fails. Since fork PR #104 the 503 carries an `errorId`, also in `x-error-id`, and is reported to error tracking as `auth.session_check`.
   - `requireOperatorBusiness` adds the business the request acts on: `?businessId=` or the `x-business-id` header, else the account's active business; 400 `business_required` when there is none. It doesn't check membership by itself.
   - `withOperatorTransaction` runs both, then opens a database transaction carrying the business's row-level security context (`withBusinessTransaction` in `packages/db`) and checks membership (`requireBusinessMembership` in `packages/domain`), with an optional minimum role.
   - `requireProspectDemoOperator` lets through only the account whose email is `PROSPECT_DEMO_OPERATOR_EMAIL` (503 when that is unset, 403 for anyone else).
   - `asApiResponse` turns an error into JSON: an error with a status below 500 keeps it (`{ error, code }`); anything else answers 500 "Request failed." with an `errorId` that is sent to error tracking.
   - `parseBody(request, schema)` and `parseQuery(request, schema)` in `apps/admin/src/lib/request-input.ts`, since fork PR #191, check a body or a query string against a zod schema through the same `parseApiInput` the v1 API uses. That module holds `jsonError` and `readJson` too and reaches neither the database nor the session, so a route's tests can use the real checks; `api-helpers` passes them on, so the routes that import them from there are unchanged. A wrong field answers 400 `invalid_request` with `{ error: "field: what to fix", code, details }`, instead of the 500 the hand-written checks gave. In a query string an empty parameter counts as absent, so a cleared search box isn't a mistake.
   - **A route asks the domain, not a table.** Since fork PR #193 an ESLint rule in `apps/admin/eslint.config.mjs` keeps table imports out of `app/api`: a route may import `withBusinessTransaction`, `withDispatcherTransaction`, `enqueueOutbox`, `databaseHealthCheck` and the `DatabaseTransaction` type from `@lobbystack/db`, and nothing else. The data comes from a function in `packages/domain/src/server`, which the v1 API calls too, so one question has one answer. A function that runs inside a route's own transaction is named `…InTransaction` and takes that transaction first. Twelve routes still select for themselves and are listed in `routesStillQueryingTables` in that config; the list only gets shorter.
   - `createDomainContext()` in `apps/admin/src/lib/domain-context.ts` gives the `packages/domain` functions the app's database role and the embeddings provider; `createWorkerDomainContext()` uses the worker's database role instead.
4. **The public API wrapper.** Every `/api/v1` route file hands its methods to `v1.<operationId>` in `apps/admin/src/lib/public-api/routes.ts`, which runs `handleApiRequest` in `apps/admin/src/lib/public-api/http.ts`. That checks the key, its scope, the business, the rate limit and the `Idempotency-Key`, runs the operation, turns errors into the API's error format and logs a `public_api.request` line (section 9).

## 3. Dashboard pages

Each needs a signed-in account whose business has finished onboarding. A signed-out visitor goes to `/{locale}/login`, and a business still onboarding goes to its current step (section 4). Every member can open every page; **Who** says what each role can do there, following the API rules in section 8. The sidebar has three groups: General, Agent and Manage.

| Address | Page | Where to find it | Who | Docs today | Entry file |
|---|---|---|---|---|---|
| `https://demo.alloplace.com/` | Home: 30-day totals for calls, messages and appointments, live calls, items that need action, upcoming appointments | Sidebar > General > Home | Member | `dashboard/home.mdx` | `apps/admin/app/(dashboard)/page.tsx` |
| `https://demo.alloplace.com/calls` | Calls: every call that isn't archived, with search, and with several receptionists who answered each and a receptionist filter | Sidebar > General > Calls | Member | `dashboard/calls.mdx` | `apps/admin/app/(dashboard)/calls/page.tsx` |
| `https://demo.alloplace.com/calls/{callId}` | Call detail: transcript, recording, follow-ups, archive and restore, delete, block the caller's number | A row on Calls, a call on Home, or a call in a contact's history | Member; Scheduler+ marks follow-ups done; Admin+ archives and restores, deletes, and blocks and unblocks the caller's number | `dashboard/calls.mdx` | `apps/admin/app/(dashboard)/calls/[callId]/page.tsx` |
| `https://demo.alloplace.com/messages` | Messages: texts and website chats, replies, taking over from the AI, archiving, and with several receptionists who answered each and a receptionist filter; on `develop/sms` (fork PR #335), the receptionist's messages marked, and texts taken over and given back while it answers them, and since fork PR #357 the pictures and files customers text | Sidebar > General > Messages | Member reads; Scheduler+ replies and takes over; Admin+ archives and restores | `dashboard/messages.mdx` | `apps/admin/app/(dashboard)/messages/page.tsx` |
| `https://demo.alloplace.com/contacts` | Contacts: the people the receptionist has talked to, with search | Sidebar > General > Contacts | Member | `dashboard/contacts.mdx` | `apps/admin/app/(dashboard)/contacts/page.tsx` |
| `https://demo.alloplace.com/contacts/{contactId}` | Contact detail: history, text blocking, keypad PIN, delete | A row on Contacts | Member reads; Admin+ blocks texts, sets the PIN, deletes | `dashboard/contacts.mdx` | `apps/admin/app/(dashboard)/contacts/[contactId]/page.tsx` |
| `https://demo.alloplace.com/appointments` | Appointments: current bookings, with cancel | No link in the app; open it by address | Member; Scheduler+ cancels | `dashboard/appointments.mdx` | `apps/admin/app/(dashboard)/appointments/page.tsx` |
| `https://demo.alloplace.com/agent` | AI settings: greeting, voice, booking, language, time zone, opening hours, appointment changes; with several receptionists, the shared settings and each receptionist's own, picked in a dropdown; on `develop/sms` where `AI_TEXT_REPLIES_ENABLED` is on (fork PR #335), **Answer texts** and each receptionist's **SMS instructions**, and its **Answer its texts** (fork PR #347) | Sidebar > Agent > AI settings | Member reads; Admin+ saves | `agent/overview.mdx`, `agent/ai-settings/overview.mdx`, `agent/ai-settings/appointment-changes.mdx` | `apps/admin/app/(dashboard)/agent/page.tsx` |
| `https://demo.alloplace.com/agent/basic-settings` | The same screen as AI settings | The "no opening hours" alert links to `#opening-hours` here | Member reads; Admin+ saves | `agent/ai-settings/overview.mdx` | `apps/admin/app/(dashboard)/agent/basic-settings/page.tsx` |
| `https://demo.alloplace.com/agent/integrations` | Old address; redirects to `/agent` | Nowhere | Signed in | None yet | `apps/admin/app/(dashboard)/agent/integrations/page.tsx` |
| `https://demo.alloplace.com/agent/receptionists` | AI agents: the business's receptionists and the plan's allowance, to add, edit, pause, archive and restore them, make one the default and order them | Sidebar > Agent > AI agents, between AI settings and Knowledge | Member reads; Admin+ changes | None yet | `apps/admin/app/(dashboard)/agent/receptionists/page.tsx` |
| `https://demo.alloplace.com/agent/knowledge` | Knowledge: website imports, documents, snippets, and with several receptionists who each is available to and website rules | Sidebar > Agent > Knowledge | Member reads; Admin+ changes | `agent/knowledge.mdx` | `apps/admin/app/(dashboard)/agent/knowledge/page.tsx` |
| `https://demo.alloplace.com/agent/questions` | Questions: what the receptionist couldn't answer, to answer or dismiss, with who heard each | Sidebar > Agent > Questions, right below Knowledge, or the card on Home | Member reads; Admin+ answers and dismisses | `agent/knowledge.mdx` | `apps/admin/app/(dashboard)/agent/questions/page.tsx` |
| `https://demo.alloplace.com/agent/services` | Services: what callers can book, and which staff do it | Sidebar > Agent > Services | Member reads; Admin+ changes | `agent/services.mdx` | `apps/admin/app/(dashboard)/agent/services/page.tsx` |
| `https://demo.alloplace.com/agent/rules` | Rules: standing instructions for the receptionist | Sidebar > Agent > Rules | Member reads; Admin+ changes | `agent/rules.mdx` | `apps/admin/app/(dashboard)/agent/rules/page.tsx` |
| `https://demo.alloplace.com/agent/surveys` | Surveys: the surveys receptionists ask, with what each is doing, who asks it and what was last published | Sidebar > Agent > Surveys, right below Rules | Member reads; Admin+ adds, pauses, archives, restores and deletes | None yet | `apps/admin/app/(dashboard)/agent/surveys/page.tsx` |
| `https://demo.alloplace.com/agent/surveys/{surveyId}` | A survey's editor: what it says and asks, who asks it, saving and publishing | Surveys > a survey's name, or Edit in its row's menu | Member reads; Admin+ changes and publishes | None yet | `apps/admin/app/(dashboard)/agent/surveys/[surveyId]/page.tsx` |
| `https://demo.alloplace.com/agent/surveys/{surveyId}/results` | A survey's results: how many responses came in and how far they got, when and from where, which cohorts they are in, what each question's answers come to, and the responses themselves, with a CSV export | Surveys > Results under a survey's name, Results in its editor, or the button in a cohort alert's email, with `?cohort=<id>&response=<id>` | Member reads; Admin+ adds, changes and removes cohorts | None yet | `apps/admin/app/(dashboard)/agent/surveys/[surveyId]/results/page.tsx` |
| `https://demo.alloplace.com/agent/packages` | Autoresponders, the info packages, on `develop/autoresponder` where `PACKAGES_ENABLED` is on: the packages of files and links receptionists email to people who ask, what the plan allows and the business's sending settings | Sidebar > Agent > Autoresponders, last in the group: right below Surveys, or below Rules where surveys are off | Member reads; Admin+ adds, switches on, pauses, archives, restores and deletes packages, and saves the sending settings | None yet | `apps/admin/app/(dashboard)/agent/packages/page.tsx` |
| `https://demo.alloplace.com/agent/packages/{packageId}` | A package's editor: its name, when to offer it, whether a website chat shows its link, its files and links, its email and the same in other languages with a preview in each, how long its link works, who offers it, and a test email | Autoresponders > a package's name, or Edit in its row's menu | Member reads; Admin+ changes, switches on, pauses and sends a test | None yet | `apps/admin/app/(dashboard)/agent/packages/[packageId]/page.tsx` |
| `https://demo.alloplace.com/agent/packages/sent` | The Sent log: every package email and every download link a website chat showed, with where it was asked for, its status, its link and its downloads | Autoresponders > Sent | Member reads; Scheduler+ sends an email again and turns a link off | None yet | `apps/admin/app/(dashboard)/agent/packages/sent/page.tsx` |
| `https://demo.alloplace.com/analytics` | Analytics: calls, messages, appointments, response time, channels and outcomes over a chosen period | Sidebar > General > Analytics | Member | `dashboard/analytics.mdx` | `apps/admin/app/(dashboard)/analytics/page.tsx` |
| `https://demo.alloplace.com/integrations` | Integrations: Google Calendar, plus Twilio and Polar status, and Zapier and Make for a brand with its own Zapier integration or Make app | Sidebar > Manage > Integrations | Member reads; Admin+ connects and changes | `integrations/overview.mdx`, `integrations/google-calendar.mdx` | `apps/admin/app/(dashboard)/integrations/page.tsx` |
| `https://demo.alloplace.com/integrations/webhooks` | Webhooks: endpoints that receive events, and their deliveries | Integrations > Webhooks > Manage | Admin+ | `integrations/webhooks.mdx`, `api/webhooks.mdx` | `apps/admin/app/(dashboard)/integrations/webhooks/page.tsx` |
| `https://demo.alloplace.com/settings` | Redirects to `/settings/usage` | Nowhere | Signed in | None yet | `apps/admin/app/(dashboard)/settings/page.tsx` |
| `https://demo.alloplace.com/settings/usage` | Included usage: voice minutes, SMS alerts, transfer attempts and knowledge storage, until the monthly reset, and on `develop/sms` the receptionist's AI SMS replies where the deployment answers texts; on a prepaid pack, the packs' minutes | Sidebar > Manage > Settings (first tab, Usage) | Member | `billing/usage.mdx` | `apps/admin/app/(dashboard)/settings/usage/page.tsx` |
| `https://demo.alloplace.com/settings/plan` | Plan: current plan, checkout, prepaid packs, top-ups, spending cap, billing portal | Settings > Plan | Member reads; Admin+ changes | `billing/plans.mdx` | `apps/admin/app/(dashboard)/settings/plan/page.tsx` |
| `https://demo.alloplace.com/settings/team` | Team: the business name, members and invitations, and deleting the business or canceling the account | Settings > Team | Member reads; Admin+ renames, invites and removes (roles change only through the API); an owner deletes a business that isn't any owner's first, or asks to cancel the account on their first once it's the only business they own | `settings/team.mdx` | `apps/admin/app/(dashboard)/settings/team/page.tsx` |
| `https://demo.alloplace.com/settings/phone-number` | Phone number: the receptionist's number, replace or release it, and with several receptionists who answers it | Settings > Phone Number | Member reads; Admin+ replaces and releases | `settings/phone-number.mdx` | `apps/admin/app/(dashboard)/settings/phone-number/page.tsx` |
| `https://demo.alloplace.com/settings/appearance` | Preferences: language, time format, product analytics switch | Settings > Preferences | Member; Admin+ for the analytics switch | `settings/overview.mdx` | `apps/admin/app/(dashboard)/settings/appearance/page.tsx` |
| `https://demo.alloplace.com/settings/notifications` | Notifications: your email and SMS alerts and daily summary; on `develop/sms` where `AI_TEXT_REPLIES_ENABLED` is on (fork PR #335), the alert for a text reply that failed | Settings > Notifications | Member (each person sets their own) | `settings/notifications.mdx` | `apps/admin/app/(dashboard)/settings/notifications/page.tsx` |
| `https://demo.alloplace.com/settings/api-keys` | API keys, and the Business ID with a Copy button | Settings > API keys | Admin+ | `api/authentication.mdx` | `apps/admin/app/(dashboard)/settings/api-keys/page.tsx` |
| `https://demo.alloplace.com/settings/connected-apps` | Connected apps: AI assistants connected over OAuth (MCP) | Settings > Connected apps | Admin+ | `ai/mcp.mdx` | `apps/admin/app/(dashboard)/settings/connected-apps/page.tsx` |
| `https://demo.alloplace.com/settings/widget` | Website widget: keys, who answers each, allowed websites, look, install snippet | Sidebar > Manage > Website widget, or Settings > Website widget | Member reads; Admin+ creates and edits (creating also needs `WIDGET_KEY_ISSUANCE_ENABLED=true`) | `settings/widget.mdx` | `apps/admin/app/(dashboard)/settings/widget/page.tsx` |
| `https://demo.alloplace.com/settings/profile` | Public profile: edit and publish the `/profile/{slug}` page, and choose the receptionists it lists | Settings > Public profile | Member reads; Admin+ edits and publishes | `settings/public-profile.mdx` | `apps/admin/app/(dashboard)/settings/profile/page.tsx` |
| `https://demo.alloplace.com/settings/qrcode` | QR code: QR links with their scans, and printable signs that open the public profile or a link | Sidebar > Manage > QR codes, or Settings > QR code | Member; Admin+ adds and changes links | `settings/qr-code.mdx` | `apps/admin/app/(dashboard)/settings/qrcode/page.tsx` |
| `https://demo.alloplace.com/settings/account` | Account: your name, email, password and personal phone | User menu > Account | Signed in (your own account) | `settings/account.mdx` | `apps/admin/app/(dashboard)/(account)/settings/account/page.tsx` |
| `https://demo.alloplace.com/businesses` | All businesses: every business you belong to, each with what waits for a person, its calls, chats and minutes, with a search, filters and a button that opens it | User menu > All businesses, the workspace menu > All businesses, or All businesses at the top right of an onboarding step; each shows for an account with two or more businesses | Signed in (the businesses you belong to, in any role) | None yet | `apps/admin/app/(dashboard)/(account)/businesses/page.tsx` |
| `https://demo.alloplace.com/setup-guide` | Setup guide: read the rest of the website, add sources, hear the agent, connect a number | Sidebar "Getting started" card > Open setup guide | Admin+ | `quickstart.mdx` | `apps/admin/app/(dashboard)/setup-guide/page.tsx` |
| `https://demo.alloplace.com/affiliate` | Affiliate program: referral link, clicks, commissions, payout email | Gift icon in the top bar | Signed in (your own affiliate profile) | `billing/affiliate-program.mdx` | `apps/admin/app/(dashboard)/affiliate/page.tsx` |
| `https://demo.alloplace.com/demos` | Prospect demos: create, publish, rotate and revoke demo links | No link in the app; open it by address | Demo operator | None yet | `apps/admin/app/(dashboard)/demos/page.tsx` |

### Entry files

The three layouts the dashboard pages pass through come first, then each page in the order of the table.

**`apps/admin/app/(dashboard)/layout.tsx`**

Root layout for every signed-in dashboard page. It turns away signed-out visitors and businesses still onboarding, then renders the HTML document and `DashboardShell` (sidebar, workspace switcher, past-due banner, test-call and feedback bar, user menu) around each page.

- Every dashboard page: It reads the proxy's locale (`localeFromRequestHeaders`) and the Better Auth session (`getSession`); without a session it redirects to `/{locale}/login`. `getActiveOnboardingState` reads the onboarding stage of the user's active business, or of a fallback membership; any stage but `complete` redirects to `resolveOnboardingRoute(stage)` (`/onboarding/business` for a user with no business). It then renders `RootDocument` (branding, preloaded `DASHBOARD_NAMESPACES` translations, client providers) and `DashboardShell`. The shell's sidebar links Home, Calls, Messages, Contacts, six `/agent` pages (AI settings, Receptionists, Knowledge, Questions, Services and Rules), Analytics, Integrations, Widget and Settings. It loads `GET /api/businesses`, `GET /api/billing` and, for business_owner and business_admin, `GET /api/setup`. Since fork PR #252 the workspace menu lists every business only up to 10 (`SWITCHER_LIST_MAX`); past that it shows a search box and 8 names, the active business first (`SWITCHER_SHOWN`). For an account with two or more businesses it links All businesses to `/businesses`, with the number of businesses, and so does the user menu, above Account. The workspace menu ends with Create Business, which links to `/onboarding/business?create=true` and shows `businessLimit` as "2 of 10"; at the limit it is turned off, with a line saying why, and with `businessLimit.upgrade` a line saying a higher plan on one of the account's businesses lets it add more and a See plans link to `/settings/plan`.

Related files: `apps/admin/src/components/dashboard-shell.tsx`, `apps/admin/src/app/root-document.tsx`, `packages/domain/src/server/onboarding.ts`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/(dashboard)/agent/layout.tsx`**

Wraps every receptionist settings page (`/agent`, receptionists, knowledge, questions, services, rules) in one shared header. It has no tabs: the dashboard sidebar's agent group is the navigation between these pages.

- The pages under `/agent`: Renders `AgentShell` (`apps/admin/src/components/agent-shell.tsx`), a client component. It picks the section from the path (`/receptionists`, `/knowledge`, `/questions`, `/services`, `/rules`, otherwise basic settings) and shows a `PageHeader` with that section's translated title and description. It wraps the page in `NestedPageSurfaceProvider`, which hides each page's own `PageSurface` header so the shell's header is the only one. It checks nothing and loads no data.

Related files: `apps/admin/src/components/agent-shell.tsx`, `apps/admin/src/components/page-surface.tsx`.

**`apps/admin/app/(dashboard)/settings/layout.tsx`**

Wraps the settings pages under `apps/admin/app/(dashboard)/settings/` in a settings header and a row of tab links. `/settings/account` sits in the `(account)` route group instead, so this layout does not wrap it.

- The pages under `/settings`: Renders `SettingsShell` (`apps/admin/src/components/settings-shell.tsx`), a client component: a `PageHeader` and a scrollable pill navigation with 11 links, in English Usage, Plan (`/settings/plan`), Team (`/settings/team`), Phone Number, Preferences (`/settings/appearance`), Notifications, Public profile (`/settings/profile`), Website widget, QR code (`/settings/qrcode`), Connected apps and API keys. A link is active when the path equals it or starts with it plus `/`. The page goes inside `NestedPageSurfaceProvider`, which hides each page's own `PageSurface` header. It checks nothing and loads no data.

Related files: `apps/admin/src/components/settings-shell.tsx`, `apps/admin/src/components/page-surface.tsx`.

**`apps/admin/app/(dashboard)/page.tsx`**

Home page of the dashboard. It gives operators the current picture for the active business: headline numbers, follow-ups that need action, upcoming appointments, monthly calls and recent calls.

- `GET /`: Renders `LiveOverviewSurface` (`apps/admin/src/components/live-overview-surface.tsx`). It loads `GET /api/dashboard` (KPIs with deltas, monthly calls, recent calls without archived ones, follow-ups and taken-over conversations without archived ones, upcoming appointments) and refetches it on realtime call, message, appointment and conversation events (`subscribeRealtimeQuery`). A voice-message follow-up links to `/calls/[callId]`. `CancelAppointmentButton`, shown to scheduler and up, cancels an appointment or approves a caller's cancellation request with `POST /api/appointments/[appointmentId]/cancel`. `DashboardActivationCard` loads `GET /api/activation` and, for a cloud business without a dedicated number, offers a test call, the upgrade dialog or a link to `/settings/phone-number`. For owners and admins it also loads `GET /api/knowledge/questions`; while questions are open, a card under **Action required** links to `/agent/questions` and counts as one more action (fork PR #105; it linked to the Knowledge page until fork PR #107).

Related files: `apps/admin/src/components/live-overview-surface.tsx`, `apps/admin/src/components/dashboard-activation-card.tsx`, `apps/admin/src/components/cancel-appointment-button.tsx`, `apps/admin/app/api/dashboard/route.ts`.

**`apps/admin/app/(dashboard)/calls/page.tsx`**

The call log for the active business: phone and web calls with caller, purpose and time, a live count of calls in progress, and inline recording playback.

- `GET /calls`: Renders `LiveCallsSurface` (`apps/admin/src/components/live-calls-surface.tsx`). It loads `GET /api/calls` with `limit`, `offset` and `search` (server-side paging, 10 rows by default, search sent once typing pauses for 300 ms), which leaves out archived calls and polls `GET /api/calls/active` every 5 s for the live count, shown as unavailable when that fails or is older than 15 s. The list refetches on realtime call, recording and conversation events, the count on call events. The play button fetches `GET /api/calls/[callId]/recording` and plays it in place. Each request times out after 5 s. Clicking a row opens `/calls/[callId]`. With several receptionists (fork PR #129, from `GET /api/receptionists/choices`), each row says which receptionist answered, and a receptionist filter (`ReceptionistFilter`) keeps its choice in the address as `?receptionist=<id>`, sends it to `GET /api/calls` and starts the list on its first page.

Related files: `apps/admin/src/components/live-calls-surface.tsx`, `apps/admin/src/components/receptionists/receptionist-filter.tsx`, `apps/admin/app/api/calls/route.ts`, `apps/admin/app/api/calls/active/route.ts`, `apps/admin/src/lib/realtime-query.ts`.

**`apps/admin/app/(dashboard)/calls/[callId]/page.tsx`**

One call's detail page, opened from the call log, a contact's activity or a home-page follow-up. It shows the caller, event timeline, transcript, recording and open follow-ups.

- `GET /calls/{callId}`: The page awaits `params` and passes `callId` to `LiveCallDetailSurface` (`apps/admin/src/components/live-call-detail-surface.tsx`). It loads `GET /api/calls/[callId]` with `businessId` (call, contact, timeline, transcript, recording state, follow-ups) and refetches on realtime call, recording and conversation events. The ID field shows `legacyConvexId` when the call has one. An available recording comes from `GET /api/calls/[callId]/recording`. Mark done sends `PATCH /api/calls/[callId]` with `action: "complete_follow_up"` and `inboxItemId`, which needs scheduler or higher (`completeVoiceFollowUpTasks`). For business_owner and business_admin (client check; `setCallArchived` also requires business_admin), **Archive** opens a confirmation dialog, and **Archive call** sends `PATCH /api/calls/[callId]` with `action: "archive"`, then goes back to `/calls`; on an archived call, which shows an **Archived** badge with its date, **Restore** sends `action: "restore"` and stays. On `develop/r3`, for a phone call from a number the page can show, they also get **Block number**, which opens a confirmation dialog naming the number, whose **Block number** sends `PATCH /api/calls/[callId]` with `action: "block_caller"`; while the number is blocked, the header shows **Blocked** with the date, or **Blocked by your receptionist on** the date, and **Unblock number** sends `action: "unblock_caller"` after its own dialog. A call that was declined shows **Blocked call** whether or not the number is still blocked. On `develop/r3` they also get **Delete** (`apps/admin/src/components/call-delete.tsx`), which opens a confirmation dialog saying what goes with the call, and that a caller with no number and no email loses their contact with their only call; **Delete call** sends `DELETE /api/calls/[callId]`, drops the call from the cached Calls list and goes back to `/calls`, and 409 `call_in_progress` shows that the call is still going on. A failed load shows a not-found message; the page never calls `notFound()`. With several receptionists (fork PR #129), the call's details include **Receptionist**, the one that answered (`call.receptionist`). On `develop/r3`, the **Transcript** tab shows each turn's translation under it, a line naming the languages, **Show translations** (kept in the browser as `lobbystack:show-translations`) and, for scheduler or higher when `translation.requestable` says turns wait, **Translate**, which sends `PATCH /api/calls/[callId]` with `action: "translate"`; it also refetches on `transcript.translated` ([translations](../features/translations.md)). On `develop/autoresponder`, with `PACKAGES_ENABLED` on, the page passes `packages` to the surface, which lists the call's package emails under its events from `GET /api/package-deliveries?callId=` (`apps/admin/src/components/packages/call-package-emails.tsx`), with a link to `/agent/packages/sent`, and shows nothing for a call that emailed none ([info packages](../features/info-packages.md#offer-a-package-on-a-call-or-in-a-chat)). A package the caller asked for and didn't get shows there as **Waiting for the team**, with **Send** for everyone but viewers, and everyone but viewers also gets **Send a package** in the header; both open the team's form, which posts to `POST /api/package-deliveries` with `requestId` or with `packageId` and `callId` ([requests that weren't sent](../features/info-packages.md#requests-that-werent-sent)).

Related files: `apps/admin/src/components/live-call-detail-surface.tsx`, `apps/admin/src/components/translations/conversation-translations.tsx`, `apps/admin/app/api/calls/[callId]/route.ts`, `apps/admin/app/api/calls/[callId]/recording/route.ts`, `packages/domain/src/server/voice.ts`.

**`apps/admin/app/(dashboard)/messages/page.tsx`**

The shared inbox for text messages and website chats: conversations on one side, the open thread on the other. Operators reply, and in website chats take over from the AI or hand back to it.

- `GET /messages`: Renders `LiveMessagesSurface` (`apps/admin/src/components/live-messages-surface.tsx`). It loads conversations with `GET /api/messages` (`limit=50`, `offset`, `channel` of all, web_chat or sms, `search`; Load more fetches the next page; the **Archived** filter, since fork PR #108, adds `archived=true` with `channel=all`) and the open thread with `GET /api/messages?conversationId=` (messages, `newerConversationId`, `smsReplyHold`). Both refetch on realtime message and conversation events. Send posts `conversationId`, `body` and `channel` to `POST /api/messages`; Take over, Join chat and Resume AI send `PATCH /api/messages` with `automationState` (`human_handoff` or `ai_active`). Both writes need scheduler or higher (`appendMessage`, `setAutomationState`). A closed chat or an SMS hold disables the composer and says why. For business_owner and business_admin (client check), **Archive** in the thread's header opens a confirmation dialog, whose **Archive conversation** sends `PATCH /api/messages` with `action` `archive`, then drops the conversation from the list and closes its thread; an archived conversation's thread says when it was archived, and its **Restore** sends `action` `restore` without a dialog. With several receptionists (fork PR #129), a receptionist filter keeps its choice in the address as `?receptionist=<id>` and sends it to `GET /api/messages`, each conversation in the list names the receptionist that answered it unless the list is filtered to one, and an open thread says "Receptionist: <name>". On `develop/r3`, an open thread shows each message's translation under it, "Translating…" while one is on its way, the line naming the languages, **Show translations** and, for scheduler or higher when the thread's `translation.requestable` is true, **Translate**, which sends `PATCH /api/messages` with `action` `translate`. The thread refetches on `message.translated`, and once more two minutes after a message whose translation is still on its way ([translations](../features/translations.md)). On `develop/sms` (fork PR #335), each message the receptionist wrote (`aiGenerated`) is marked **AI receptionist**, and a text conversation whose thread has `textReplies` true gets the badge and **Take over** or **Resume AI**, as a website chat does (`AutomationControls`), with a line saying when the receptionist answers again once the team has it; someone texting who asked for a person is marked waiting, with no **Join chat**.

Related files: `apps/admin/src/components/live-messages-surface.tsx`, `apps/admin/src/components/receptionists/receptionist-filter.tsx`, `apps/admin/src/components/translations/conversation-translations.tsx`, `apps/admin/app/api/messages/route.ts`, `packages/domain/src/server/conversations.ts`, `packages/domain/src/server/conversationTranslations.ts`.

**`apps/admin/app/(dashboard)/contacts/page.tsx`**

The contact list for the active business: each contact's channels, activity counts, appointments and last interaction, or only the blocked ones. business_owner and business_admin can block or delete contacts here.

- `GET /contacts`: Renders `LiveContactsSurface` (`apps/admin/src/components/live-contacts-surface.tsx`). It loads `GET /api/contacts` with `businessId`, `limit`, `offset` and `search` (server-side paging; each change to the search box sends a request), and on `develop/r3` `blocked=true` when the **Show** filter says **Blocked**, which starts the list on its first page; it refetches on realtime `call.completed`, `message.upserted` and `conversation.updated` events. Clicking a row opens `/contacts/[contactId]`. For business_owner and business_admin (client check; the domain functions also require business_admin) the row menu blocks or unblocks the contact with `PATCH /api/contacts/[contactId]` and `smsBlocked`, which sets `operatorBlockedAt`, or deletes it with `DELETE /api/contacts/[contactId]`, each after a confirmation. On `develop/r3` the delete dialog is `ContactDeleteDialog` (`apps/admin/src/components/contact-delete-dialog.tsx`): it says the contact's calls go with it when the contact has no number and no email and no appointment, asks plainly when nothing points at it, and otherwise only says why it can't be deleted, with **Close** and no request. A refusal it couldn't foresee shows a message for its code (`contact_has_history` or `call_in_progress`) and keeps the dialog open.

Related files: `apps/admin/src/components/live-contacts-surface.tsx`, `apps/admin/app/api/contacts/[contactId]/route.ts`, `packages/domain/src/server/sms.ts`, `packages/domain/src/server/contacts.ts`.

**`apps/admin/app/(dashboard)/contacts/[contactId]/page.tsx`**

One contact's profile, opened from the contact list. It shows the contact's details, channels, SMS consent, calls, messages and appointments, and lets business_owner and business_admin block, delete or set a keypad passcode.

- `GET /contacts/{contactId}`: The page awaits `params` and passes `contactId` to `LiveContactDetailSurface` (`apps/admin/src/components/live-contact-detail-surface.tsx`). It loads `GET /api/contacts/[contactId]` with `businessId` (contact, channels, passcode status, calls, messages, appointments, activity counts); a failed load shows a not-found message linking back to `/contacts`. The activity tab links each call to `/calls/[callId]` and marks an archived one **Archived**. For business_owner and business_admin (client check): block or unblock with `PATCH /api/contacts/[contactId]` and `smsBlocked`, delete with `DELETE /api/contacts/[contactId]` (then back to `/contacts`) through the same `ContactDeleteDialog` as the list, counting from `activityCounts`, and set or clear the keypad passcode callers type to change appointments with `PUT` or `DELETE /api/contacts/[contactId]/passcode`. On `develop/autoresponder`, with `PACKAGES_ENABLED` on, the page passes `packages` to the surface, and everyone but viewers gets **Send a package**, which opens the team's form (`apps/admin/src/components/packages/send-package-dialog.tsx`), loads the packages that are on from `GET /api/packages` and posts to `POST /api/package-deliveries` with `contactId` ([info packages](../features/info-packages.md#sending-by-hand)).

Related files: `apps/admin/src/components/live-contact-detail-surface.tsx`, `apps/admin/src/components/contact-passcode-section.tsx`, `apps/admin/app/api/contacts/[contactId]/route.ts`, `apps/admin/app/api/contacts/[contactId]/passcode/route.ts`.

**`apps/admin/app/(dashboard)/appointments/page.tsx`**

A table of the business's appointments with time, customer, service, staff, status and calendar sync state, with a cancel action for scheduler and up. No navigation link points here.

- `GET /appointments`: Renders `LiveAppointmentsSurface` (`apps/admin/src/components/live-appointments-surface.tsx`). It loads `GET /api/appointments` with `businessId`, refetches on realtime `appointment.updated` events and on the Refresh button, and shows each time in the appointment's own time zone. `CancelAppointmentButton`, shown to scheduler and up (client check; `cancelAppointment` also requires scheduler), confirms and sends `POST /api/appointments/[appointmentId]/cancel`; an `already_cancelled` answer counts as success. The appointment list and the home page data then reload.

Related files: `apps/admin/src/components/live-appointments-surface.tsx`, `apps/admin/src/components/cancel-appointment-button.tsx`, `apps/admin/app/api/appointments/route.ts`, `packages/domain/src/server/booking.ts`.

**`apps/admin/app/(dashboard)/agent/page.tsx`**

The receptionist's basic settings, the first page of the sidebar's agent group. Operators set how the AI receptionist greets callers, describes the business, transfers calls, books and changes appointments, and when the business is open.

- `GET /agent`: Renders `LiveAgentBasicSettingsSurface` (`apps/admin/src/components/live-agent-basic-settings-surface.tsx`), the same component as `/agent/basic-settings`. It loads `GET /api/agent` (default caller language, time zone, receptionist profile) and `GET /api/hours`. Each setting saves on its own with `PATCH /api/agent`: greeting, whether calls say they're with an AI and recorded (`recordingNotice`, since fork PR #84), business summary (typed, or `regenerateSummary`), `locale`, time zone, transfer number, booking mode and appointment change policy (cancel, reschedule, verification mode). Opening hours save with `PUT /api/hours`. Only business_owner and business_admin can edit (client check); both APIs require business_admin. An alert warns when instant booking has no opening hours. With several receptionists (fork PR #129), the page splits into **Each AI agent's own**, first, whose **AI agent** dropdown (`ReceptionistSelect`, from `GET /api/receptionists/choices`) keeps its choice in the address as `?receptionist=<id>` and sends it to `GET` and `PATCH /api/agent`, so the greeting, language, transfer and booking saved are that receptionist's, and, below a line, **Shared by every AI agent** (the summary, the AI and recording notice, the business's language and time zone, opening hours and the appointment change rules). There the alert shows under the chosen receptionist's booking unless it has opening hours of its own (`ownHours`), and links to the hours editor at the page's own address, so the receptionist stays chosen. On `develop/r3`, **Translate conversations into**, right after the business's language, loads `GET /api/translation-settings` once for the page and saves with `PUT /api/translation-settings`, for owners and admins ([translations](../features/translations.md#choose-the-language)). On `develop/sms`, where `AI_TEXT_REPLIES_ENABLED` is on, the page loads `GET /api/text-reply-settings` once and saves its switches with `PUT /api/text-reply-settings` (`apps/admin/src/components/agent-settings/text-settings.tsx`): **Answer texts** among the shared settings (fork PR #335), and each receptionist's **Answer its texts** (fork PR #347) and **SMS instructions** among its own; with one receptionist they make a **Texts** section, where **Answer its texts** shows only while that receptionist's texts are off ([let the receptionist answer texts](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)).

Related files: `apps/admin/src/components/live-agent-basic-settings-surface.tsx`, its settings in `apps/admin/src/components/agent-settings/` (`business-settings.tsx`, `receptionist-settings.tsx`, `settings-kit.ts`), `apps/admin/src/components/business-hours-section.tsx`, `apps/admin/app/api/agent/route.ts`, `apps/admin/app/api/hours/route.ts`, `apps/admin/app/api/translation-settings/route.ts`.

**`apps/admin/app/(dashboard)/agent/basic-settings/page.tsx`**

A second address for the receptionist's basic settings, rendering the same page as `/agent`. The dashboard's link to the opening-hours editor points here (`/agent/basic-settings#opening-hours`).

- `GET /agent/basic-settings`: Renders `LiveAgentBasicSettingsSurface` (`apps/admin/src/components/live-agent-basic-settings-surface.tsx`), exactly like `GET /agent`. It loads `GET /api/agent` (default caller language, time zone, receptionist profile) and `GET /api/hours`. Each setting saves on its own with `PATCH /api/agent`: greeting, whether calls say they're with an AI and recorded (`recordingNotice`, since fork PR #84), business summary (typed, or `regenerateSummary`), `locale`, time zone, transfer number, booking mode and appointment change policy (cancel, reschedule, verification mode). Opening hours save with `PUT /api/hours`. Only business_owner and business_admin can edit (client check); both APIs require business_admin. An alert warns when instant booking has no opening hours. With several receptionists (fork PR #129), the page splits into **Each AI agent's own**, first, whose **AI agent** dropdown (`ReceptionistSelect`, from `GET /api/receptionists/choices`) keeps its choice in the address as `?receptionist=<id>` and sends it to `GET` and `PATCH /api/agent`, so the greeting, language, transfer and booking saved are that receptionist's, and, below a line, **Shared by every AI agent** (the summary, the AI and recording notice, the business's language and time zone, opening hours and the appointment change rules). There the alert shows under the chosen receptionist's booking unless it has opening hours of its own (`ownHours`), and links to the hours editor at the page's own address, so the receptionist stays chosen. On `develop/r3`, **Translate conversations into**, right after the business's language, loads `GET /api/translation-settings` once for the page and saves with `PUT /api/translation-settings`, for owners and admins ([translations](../features/translations.md#choose-the-language)). On `develop/sms`, where `AI_TEXT_REPLIES_ENABLED` is on, the page loads `GET /api/text-reply-settings` once and saves its switches with `PUT /api/text-reply-settings` (`apps/admin/src/components/agent-settings/text-settings.tsx`): **Answer texts** among the shared settings (fork PR #335), and each receptionist's **Answer its texts** (fork PR #347) and **SMS instructions** among its own; with one receptionist they make a **Texts** section, where **Answer its texts** shows only while that receptionist's texts are off ([let the receptionist answer texts](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)). The setup guide's alert for booking without opening hours, and the default receptionist's **Change them in AI settings** in its **Edit details**, link here (`HOURS_EDITOR_HREF`).

Related files: `apps/admin/src/components/live-agent-basic-settings-surface.tsx`, its settings in `apps/admin/src/components/agent-settings/` (`business-settings.tsx`, `receptionist-settings.tsx`, `settings-kit.ts`), `apps/admin/src/components/business-hours-section.tsx`, `apps/admin/app/api/agent/route.ts`, `apps/admin/app/api/hours/route.ts`, `apps/admin/app/api/translation-settings/route.ts`.

**`apps/admin/app/(dashboard)/agent/integrations/page.tsx`**

An address with no content of its own: it sends the visitor to the receptionist's basic settings at `/agent`. Nothing in the admin app links here.

- `GET /agent/integrations`: The page calls `redirect("/agent")` from `next/navigation` while rendering, so the visitor lands on the receptionist's basic settings at `/agent`. It reads nothing from the request and loads no data. Google Calendar and webhook settings are on the `/integrations` pages.

Related files: `apps/admin/app/(dashboard)/agent/page.tsx`, `apps/admin/src/components/live-integrations-surface.tsx`.

**`apps/admin/app/(dashboard)/agent/knowledge/page.tsx`**

The receptionist's knowledge base: uploaded documents, imported website pages and typed text entries, listed together. business_owner and business_admin add, pause and delete sources here, and cancel a running website import.

- `GET /agent/knowledge`: Renders `LiveKnowledgeSurface` (`apps/admin/src/components/live-knowledge-surface.tsx`). It loads `GET /api/knowledge` (polled every 1.5 s while a document is pending or processing) and `GET /api/knowledge/snippets`; opening a document row loads its text with `GET /api/knowledge/[documentId]`. business_owner and business_admin (client check; the domain functions also require business_admin) can upload a file (`uploadKnowledgeDocument`: `POST /api/uploads`, a PUT to the returned storage URL, `PUT /api/uploads`), import a website (`POST /api/knowledge`, `sourceType: "website"`), add text (`POST /api/knowledge/snippets`), edit, pause or delete it (`PATCH`, `DELETE /api/knowledge/snippets/[snippetId]`), pause or delete a document (`PATCH`, `DELETE /api/knowledge/[documentId]`), and cancel a running import (`action: "cancel"`). `?setup=upload`, `website` or `text` opens that form. Since fork PR #107 the questions the receptionist couldn't answer have their own page, `/agent/questions`, and this page no longer loads them. With several receptionists (fork PR #129), it also loads `GET /api/knowledge/audience` for who each chosen article is for and shows it in an **Available to** column; a receptionist filter keeps what that receptionist can use; adding a file (`PUT /api/uploads`), a website (`POST /api/knowledge`, with `websiteRules`) or text (`POST /api/knowledge/snippets`), and editing text (`PATCH /api/knowledge/snippets/[snippetId]`), can choose its receptionists in the same save; selected rows, up to 500, change with `POST /api/knowledge/audience`; and **Website rules** (`GET` and `POST /api/knowledge/website-rules`, `DELETE /api/knowledge/website-rules/[ruleId]`) give a site's pages under a path to one receptionist.

Related files: `apps/admin/src/components/live-knowledge-surface.tsx`, `apps/admin/src/components/knowledge-audience.tsx`, `apps/admin/src/components/knowledge-website-rules.tsx`, `apps/admin/src/lib/storage-upload.ts`, `apps/admin/app/api/knowledge/[documentId]/route.ts`, `packages/domain/src/server/knowledge.ts`.

**`apps/admin/app/(dashboard)/agent/questions/page.tsx`**

The questions the receptionist couldn't answer, on their own page since fork PR #107 (before, a section at the bottom of the Knowledge page). business_owner and business_admin answer or dismiss them here.

- `GET /agent/questions`: Renders `LiveQuestionsSurface` (`apps/admin/src/components/live-questions-surface.tsx`), which shows `UnansweredQuestionsSection` (`apps/admin/src/components/unanswered-questions-section.tsx`) for the active business. It loads `GET /api/knowledge/questions` a page at a time, 10 questions by default (`limit` and `offset`), with the tables' pagination under the list once more than 10 are open: the open questions, most asked first, and how many are open. business_owner and business_admin (client check; the domain functions also require business_admin) answer a question, which adds a text entry titled with it, or dismiss it (`PATCH /api/knowledge/questions/[questionId]`); after an answer the list and the Knowledge page's text entries reload. A question someone else resolved first shows a notice and reloads the list. Schedulers and viewers see the list without the buttons. Without a business, the page shows the receptionist pages' empty message. With several receptionists (fork PR #129), each question says who heard it, a receptionist filter sends `receptionist=<id>` to `GET /api/knowledge/questions`, and an answer asks **Who uses this answer**, sent as `audience` (`everyone`, `asked`, or `chosen` with `receptionistIds`).

Related files: `apps/admin/src/components/unanswered-questions-section.tsx`, `apps/admin/src/components/agent-shell.tsx` (the page title), `apps/admin/src/components/dashboard-shell.tsx` (the sidebar item), `apps/admin/app/api/knowledge/questions/route.ts`, `packages/domain/src/server/unansweredQuestions.ts`.

**`apps/admin/app/(dashboard)/agent/services/page.tsx`**

The receptionist's service catalog: the services callers can ask about and book, with durations and descriptions. business_owner and business_admin add, edit, pause and delete services here.

- `GET /agent/services`: Renders `LiveServicesSurface` (`apps/admin/src/components/live-services-surface.tsx`). It loads `GET /api/catalog` with `limit=100`, then searches and pages the result in the browser. business_owner and business_admin (client check; the domain functions also require business_admin) get the editing controls: add a service with `POST /api/catalog` (`name`, a slug made from the name, `durationMinutes`, `description`, `active`), edit it with `PATCH /api/catalog/[serviceId]`, pause or resume it with `PATCH` and `active`, and delete it with `DELETE /api/catalog/[serviceId]` after a confirmation. `?setup=service` opens the add dialog (`useSetupAction`).

Related files: `apps/admin/src/components/live-services-surface.tsx`, `apps/admin/app/api/catalog/route.ts`, `packages/domain/src/server/catalog.ts`, `apps/admin/src/lib/use-setup-action.ts`.

**`apps/admin/app/(dashboard)/agent/rules/page.tsx`**

Business rules for the receptionist, kept as an ordered list of titled instructions; the receptionist's instructions list them in that priority order. business_owner and business_admin write, reorder, pause and delete them.

- `GET /agent/rules`: Renders `RulesSurface` (`apps/admin/src/components/rules-surface.tsx`). It loads `GET /api/rules` and lists rules by `sortOrder`, with search and pages of 10 in the browser. business_owner and business_admin (client check; the domain functions also require business_admin) can add a rule with `POST /api/rules` (`title`, `content`), edit or pause it with `PATCH /api/rules` (`ruleId` plus the changed fields or `active`), move it up or down with `PATCH /api/rules` and the full `ruleIds` order, and delete it with `DELETE /api/rules` and a JSON body holding `ruleId`. `?setup=rule` opens the add dialog.

Related files: `apps/admin/src/components/rules-surface.tsx`, `apps/admin/app/api/rules/route.ts`, `packages/domain/src/server/rules.ts`, `packages/agent-core/src/instructions.ts`.

**`apps/admin/app/(dashboard)/agent/surveys/page.tsx`**

The business's surveys, on `develop/r3` since fork PR #273, where `SURVEY_ENABLED` is on ([surveys](../features/surveys.md#write-a-survey-in-the-dashboard)): the ones in use or the archived ones, each with what it is doing, who asks it and what was last published. business_owner and business_admin add, pause, resume, archive, restore and delete them.

- `GET /agent/surveys`: Renders `LiveSurveysSurface` (`apps/admin/src/components/live-surveys-surface.tsx`). It loads `GET /api/surveys`, with `view=archived` when **Show** is on **Archived**, and `GET /api/receptionists/choices` for the receptionists' names. A survey's name links to its editor, and **Results** under the name of a survey that was ever published, an archived one too, to its results. business_owner and business_admin (client check; the routes require business_admin) get **New survey**, which sends `POST /api/surveys` with the name and opens the editor on the new draft, and a menu on each row: **Pause**, **Resume**, **Archive** after a confirmation and **Restore** send `POST /api/surveys/[surveyId]` with the `action`, and **Delete**, offered only for a survey that was never published, sends `DELETE /api/surveys/[surveyId]` after a confirmation. A refusal shows as a toast in the dashboard's language, by the code the route sent (`survey-errors.ts`). Where `SURVEY_TEMPLATES_ENABLED` is on, which the page reads on the server (`isSurveyTemplatesEnabled`), it also loads `GET /api/surveys/templates` and, while **Show** is on **In use** and the list holds a template, draws the template library under the table (`survey-template-library.tsx`), with **Browse templates** beside **New survey**, a link to it on the page. Everyone gets **Preview**, a dialog (`survey-template-preview.tsx`) that loads `GET /api/surveys/templates/[templateKey]`, with `locale` once another language is chosen. business_owner and business_admin get **Install** in each row and in the preview, which sends `POST /api/surveys/templates/[templateKey]`, with the preview's `locale` from the preview, and opens the editor on the new draft.

Related files: `apps/admin/src/components/live-surveys-surface.tsx`, `apps/admin/src/components/surveys/new-survey-dialog.tsx`, `apps/admin/src/components/surveys/survey-queries.ts`, `apps/admin/src/components/surveys/survey-template-library.tsx`, `apps/admin/src/components/surveys/survey-template-preview.tsx`, `apps/admin/src/components/surveys/survey-template-queries.ts`, `apps/admin/app/api/surveys/route.ts`, `packages/domain/src/server/surveys/surveys.ts`.

**`apps/admin/app/(dashboard)/agent/surveys/[surveyId]/page.tsx`**

One survey's editor, on `develop/r3` since fork PR #273, where `SURVEY_ENABLED` is on ([surveys](../features/surveys.md#write-a-survey-in-the-dashboard)): its draft in cards, top to bottom as a conversation meets it, with who asks it. business_owner and business_admin edit, save and publish; everyone else reads, and an archived survey is read-only until it is restored.

- `GET /agent/surveys/[surveyId]`: Renders `LiveSurveyEditorSurface` (`apps/admin/src/components/live-survey-editor-surface.tsx`). It loads `GET /api/surveys/[surveyId]` once each time it opens and never again behind the editor's back, `GET /api/receptionists/choices`, and `GET /api/surveys` for the receptionists that other surveys hold. A list above the cards names what the draft still needs before it can be published (`validateSurveyDefinition`, run in the browser as the draft is typed). On a survey that was never published, owners and admins have the card **Start with a first draft** above the others: its dialog sends what they wrote to `POST /api/surveys/first-draft` and puts the draft that comes back into the editor, where it waits unsaved like anything typed. **Save** sends one `PATCH /api/surveys/[surveyId]` with only what changed, the draft with the `draftRevision` it was read at. **Publish** saves first, then sends `POST` with `action: "publish"` and the saved revision. A 409 `survey_draft_conflict` shows a notice with **Reload**, which reads the survey again, under the header and again above the buttons at the end of the form. The menu's **Pause**, **Resume**, **Archive** and **Restore** send `POST` with the `action`, and **Delete** sends `DELETE` and goes back to `/agent/surveys`. A survey that isn't there shows a sentence and the link back, without trying again. The header's **Results** button, which every member has on a survey that was ever published, opens `/agent/surveys/[surveyId]/results`. The header's buttons stand again under the last card (`SurveyEditorActions` in `apps/admin/src/components/surveys/survey-editor-actions.tsx`), so a long survey is saved or published from its end. With unsaved changes, the editor's own links, **Results** among them, ask before they leave (`survey-leave-guard.tsx`, through the link's `onNavigate`) and the browser asks before a reload.

Related files: `apps/admin/src/components/live-survey-editor-surface.tsx`, `apps/admin/src/components/surveys/` (the cards, `use-survey-editor.ts`, `survey-draft.ts`, `survey-issues.tsx`, `survey-first-draft.tsx`), `apps/admin/app/api/surveys/[surveyId]/route.ts`, `apps/admin/app/api/surveys/first-draft/route.ts`, `packages/shared/src/surveys/editing.ts`, `packages/domain/src/server/surveys/surveys.ts`.

**`apps/admin/app/(dashboard)/agent/surveys/[surveyId]/results/page.tsx`**

One survey's results, on `develop/r3` since fork PR #273, where `SURVEY_ENABLED` is on ([surveys](../features/surveys.md#read-a-surveys-results)): how many responses came in and how far they got, when and from where, which of the survey's cohorts they are in, what each question's answers come to, and the responses themselves. Every member reads them. business_owner and business_admin also add, change and remove the survey's cohorts, which is all the page changes.

- `GET /agent/surveys/[surveyId]/results`: Renders `LiveSurveyResultsSurface` (`apps/admin/src/components/live-survey-results-surface.tsx`). It loads `GET /api/surveys/[surveyId]/results` with the view the row of choices at the top names: a period as `from` and `to`, counted back from the `today` the answer before gave, so never from the browser's clock, and `channel`, `receptionist`, `sign`, `language`, `cohort`, `tests=1` for the switch that counts test conversations and `repeats=1` for the one that counts repeats. The list of responses loads `GET /api/surveys/[surveyId]/responses` with the same query, 50 at a time, and **Show more** sends the `nextCursor` of the page before as `cursor`. A response opens in a panel beside the list, with a link to `/calls/[callId]` for a call's response and to `/contacts/[contactId]` for a respondent who agreed to a follow-up. The page's address can name a cohort and a response, `?cohort=<id>&response=<id>`, as the button in a cohort alert's email does: the page then starts narrowed to the cohort, loads the response by itself with `GET /api/surveys/[surveyId]/responses?response=<id>`, and opens it in the same panel whatever the view leaves out. A response the survey no longer has, or one that couldn't be loaded, gets a sentence in its place, and anything in the address that isn't an id is ignored. The address can name a QR sign too, `?sign=<id>`, as the button in the email of an alert for many responses from one sign does: the page then starts narrowed to the responses that sign brought, with the sign chosen in its list ([surveys](../features/surveys.md#know-what-the-team-is-told-of-a-burst)). **Export CSV** reads the same route to its end with `limit=200`, 20,000 responses at most, and saves the file from the browser, so the export has no route of its own. While another view loads, the figures before it stay on the page. A survey that isn't there shows a sentence and the link back, without trying again. A failure shows **Try again**, with **Clear filters** when something was chosen. **Edit survey** opens the editor. For a published survey that has cohorts, or whose reader may add one, the page also loads `GET /api/surveys/[surveyId]/cohorts` for the cohorts' rules and the questions a rule may name. The **Cohorts** card shows each cohort with its rule in words and the count the results gave, a cohort's name or the **Cohort** list narrows the view with `cohort=<id>`, and a response's panel says which conditions put it in each of its cohorts. business_owner and business_admin get **Add cohort**, which sends `POST /api/surveys/[surveyId]/cohorts`, and a menu on each cohort whose **Edit** sends `PATCH` and whose **Remove**, after a question, sends `DELETE /api/surveys/[surveyId]/cohorts/[cohortId]`. The dialog's **Alert the team** switch sends `alert` as `team` or `none`, and a cohort that has it on shows **Alerts the team** on the card. While a cohort says it is being sorted, the page loads the cohorts again every 3 seconds for a minute and every 30 seconds after that, and loads the results and the list again once none is.

Related files: `apps/admin/src/components/live-survey-results-surface.tsx`, `apps/admin/src/components/surveys/` (the `survey-results-*` files, `survey-responses-list.tsx`, `survey-response-sheet.tsx`, `survey-linked-response.tsx`, `survey-cohorts-card.tsx`, `survey-cohort-dialog.tsx`, `use-survey-cohorts.ts`), `apps/admin/app/api/surveys/[surveyId]/results/route.ts`, `apps/admin/app/api/surveys/[surveyId]/responses/route.ts`, `apps/admin/app/api/surveys/[surveyId]/cohorts/route.ts`, `packages/shared/src/surveys/results.ts`, `packages/shared/src/surveys/links.ts`, `packages/shared/src/csv.ts`.

**`apps/admin/app/(dashboard)/agent/packages/layout.tsx`**

Wraps the three Autoresponders pages, on `develop/autoresponder` ([info packages](../features/info-packages.md)): each answers the not-found page while `PACKAGES_ENABLED` is off (`packagesEnabled` in `apps/admin/src/lib/packages-setting.ts`), when the sidebar has no Autoresponders link either.

**`apps/admin/app/(dashboard)/agent/packages/page.tsx`**

The business's info packages ([info packages](../features/info-packages.md#know-what-a-package-is)): the ones in use or the archived ones, each with its status, what it holds and who offers it, what the plan allows and uses, and the sending settings. Every member reads them. business_owner and business_admin add, switch on, pause, archive, restore and delete packages and save the settings.

- `GET /agent/packages`: Renders `LivePackagesSurface` (`apps/admin/src/components/live-packages-surface.tsx`) under the **Packages** and **Sent** tabs (`packages-nav.tsx`). It loads `GET /api/packages`, with `view=archived` when **Show** is on **Archived packages**, `GET /api/receptionists/choices` for the receptionists' names, and the settings card loads `GET /api/package-settings`. **New package** posts to `POST /api/packages` and opens the new draft's editor; a row's menu posts its `action` to `POST /api/packages/[packageId]` or sends `DELETE` there, each behind a confirmation, and offers **Delete** only when the row's `everSent` is false. After an action it refreshes every query of the business's packages, the package's own page included. The card saves with `PUT /api/package-settings` and resumes a paused business with `POST /api/package-settings` (`action: "resume"`). While the settings lack a sender name, a reply-to email or a mailing address, or were never saved, a plain note at the top links to the card, whose id is `sending-settings`: opened at `#sending-settings`, the card puts the cursor in the first of the three left empty, and **Save settings** saves nothing while one is, marking each in red ([what keeps a package from sending](../features/info-packages.md#know-what-keeps-a-package-from-sending)). On `develop/sms` since fork PR #352, where `AI_TEXT_REPLIES_ENABLED` is on, the page passes `textReplies` and its first words say packages go by text too.

Related files: `apps/admin/src/components/live-packages-surface.tsx`, `apps/admin/src/components/packages/` (`new-package-dialog.tsx`, `package-settings-card.tsx`, `package-queries.ts`, `package-errors.ts`, `packages-nav.tsx`), `apps/admin/app/api/packages/route.ts`, `apps/admin/app/api/package-settings/route.ts`, `packages/domain/src/server/infoPackages/library.ts`, `packages/domain/src/server/infoPackages/settings.ts`, `packages/domain/src/server/infoPackages/limits.ts`.

**`apps/admin/app/(dashboard)/agent/packages/[packageId]/page.tsx`**

One package's editor, on `develop/autoresponder` ([info packages](../features/info-packages.md#know-what-a-package-is)), with its buttons at the top and again at the bottom. Every member reads it. business_owner and business_admin change it, switch it on or pause it, and send a test.

- `GET /agent/packages/[packageId]`: Renders `LivePackageEditor` (`apps/admin/src/components/packages/live-package-editor.tsx`). It loads `GET /api/packages/[packageId]` and `GET /api/package-settings`, and `GET /api/receptionists/choices` for the receptionists' names. Files upload through `POST` and `PUT /api/uploads` with purpose `package` (`package-items-field.tsx`). **Save** sends `PATCH /api/packages/[packageId]` with the revision its edits were made from, so a change someone else saved first answers 409 `info_package_conflict`, and with each file and link the package already has by its `id` alone. A newer copy that arrives while edits wait carries them over when only the status or revision moved, and otherwise leaves them on their own copy (`rebaseDraft`); the fields are locked while a save is under way, and a file that finishes uploading meanwhile stays for the next save (`afterSave`); **Share a download link in website chats**, on unless the team turns it off, saves `chatLink` with the rest ([share a link in a chat](../features/info-packages.md#share-a-link-in-a-chat)); **Switch on** and **Pause** post their `action`; **Send a test to me** posts to `POST /api/packages/[packageId]/test`, once the package is saved, with the `locale` **Preview in** shows when the email has other languages (`package-translations-field.tsx`; [the text in other languages](../features/info-packages.md#the-text-in-other-languages)). Nothing is red when it opens: **Save**, **Switch on** and **Send a test to me** check the draft and the settings as they are first, ask nothing of the server while what they find stops them, and show a red box under the buttons that lists what keeps the package from being sent, with each field to fix marked in red; **Open the sending settings** goes to `/agent/packages#sending-settings` ([what keeps a package from sending](../features/info-packages.md#know-what-keeps-a-package-from-sending)). On `develop/sms` since fork PR #352, where `AI_TEXT_REPLIES_ENABLED` is on, the page passes `textReplies` and the link's switch reads **Share a download link in website chats and texts** ([give a package by text](../features/info-packages.md#give-a-package-by-text)).

Related files: `apps/admin/src/components/packages/live-package-editor.tsx`, `apps/admin/src/components/packages/package-items-field.tsx`, `apps/admin/src/components/packages/package-translations-field.tsx`, `apps/admin/src/lib/storage-upload.ts`, `apps/admin/app/api/packages/[packageId]/route.ts`, `apps/admin/app/api/packages/[packageId]/test/route.ts`, `packages/domain/src/server/infoPackages/input.ts`.

**`apps/admin/app/(dashboard)/agent/packages/sent/page.tsx`**

The Sent log, on `develop/autoresponder` ([info packages](../features/info-packages.md#the-sent-log)): the business's package emails and the download links website chats showed, newest first. Every member reads it; everyone but viewers sends an email again or turns a link off.

- `GET /agent/packages/sent`: Renders `LivePackageSentSurface` (`apps/admin/src/components/packages/live-package-sent-surface.tsx`). It loads `GET /api/package-deliveries`, 50 at a time, and **Show more** sends the page before's `nextCursor` as `cursor`; **Show** on **Waiting for the team** adds `status=requested`, and **Links shared in chats and calls** `status=shared`. On `develop/sms` since fork PR #352, where `AI_TEXT_REPLIES_ENABLED` is on, the page passes `textReplies` and the tab's words, that option included, name texts too. Dates are in the business's time zone; a call's row links to `/calls/[callId]` and each package to its editor. A row's menu, which viewers don't get, posts `action: "resend"` or `action: "turnLinkOff"` to `POST /api/package-deliveries/[deliveryId]`, each behind a confirmation. A chat's or a website call's link, **Link shared** and **Shown in the chat** where an email has its address, has only **Turn link off** ([share a link in a chat](../features/info-packages.md#share-a-link-in-a-chat)), and so does a texted one, with **Sent by text** ([give a package by text](../features/info-packages.md#give-a-package-by-text)). A request's menu has **Send**, which opens the team's form and posts `requestId` to `POST /api/package-deliveries`, and **Dismiss**, which posts `action: "dismiss"` behind a confirmation. The **Sent** tab's count, on both views, comes from `GET /api/package-deliveries?status=requested&limit=1` (`waiting`).

Related files: `apps/admin/src/components/packages/live-package-sent-surface.tsx`, `apps/admin/src/components/packages/package-queries.ts`, `apps/admin/app/api/package-deliveries/route.ts`, `apps/admin/app/api/package-deliveries/[deliveryId]/route.ts`, `packages/domain/src/server/infoPackages/deliveries.ts`.

**`apps/admin/app/(dashboard)/analytics/page.tsx`**

Analytics for the active business over a chosen date range: calls, messages, appointments and agent response time against the previous period, plus call outcomes and channel shares.

- `GET /analytics`: Renders `LiveAnalyticsSurface` (`apps/admin/src/components/live-analytics-surface.tsx`). It loads `GET /api/analytics` with `businessId`, `from`, `to` and `granularity`, sending the picked calendar days as UTC days. The range comes from presets (last 30 days by default) or a calendar. Granularity defaults to weekly and drops to a coarser one when the range is longer than the API serves (hourly up to 20 days, daily up to a year). It refetches on realtime call, message and appointment events. The page shows an overview chart, four metric cards with deltas, an outcomes list and channel percentages.

Related files: `apps/admin/src/components/live-analytics-surface.tsx`, `apps/admin/app/api/analytics/route.ts`, `apps/admin/src/lib/analytics-channels.ts`.

**`apps/admin/app/(dashboard)/integrations/page.tsx`**

The Integrations page: the Google Calendar connection for appointment sync, the way in to webhooks, and, for a brand with its own Zapier integration or Make app, how to connect Zapier or Make. Only business_owner and business_admin can use it (client check).

- `GET /integrations`: Renders `LiveIntegrationsSurface` (`apps/admin/src/components/live-integrations-surface.tsx`). The page reads on the server whether the admin has `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` (`googleCalendarConfigured`, `apps/admin/src/lib/google-calendar-config.ts`; `dynamic = "force-dynamic"`, so never at build time) and passes it as `googleCalendar`. For business_owner and business_admin it loads `GET /api/integrations` (calendar connections and options; polled every 2 s while syncing, never without the Google variables); other roles see disabled buttons and nothing loads. Connect or Reconnect calls `GET /api/calendar/google/start` and sends the browser to the returned Google URL. A return with `?calendar=google&status=success` shows a toast and opens the calendar dialog; `status=unavailable` shows "Google Calendar isn't set up for <app>, so it can't be connected."; any other status shows an error toast. In the dialog, picking a calendar sends `PATCH /api/integrations` (requires business_admin), Refresh calendars sends `POST`, and Disconnect sends `DELETE` with `connectionId`. `?setup=calendar` opens the dialog. Without the Google variables (fork PR #291) there is no Google Calendar card, and so no Connect, unless the business has a connection from before: then the card's button says **Unavailable** and opens a dialog that says the connection can't sync, and, when a calendar was chosen, that the receptionist takes callers' details instead of booking. It offers only Disconnect: no warning banner, calendar list, Refresh or Reconnect, and `?setup=calendar` opens nothing. When the brand file has `links.zapier` (`brandLinks().zapierUrl`), a Zapier card opens a dialog that loads nothing: it links to that invite in a new tab and to `/settings/api-keys?setup=zapier`, and names this page's origin as the address the Zapier connection needs; `?setup=zapier` opens it, and the Zapier integration's help link comes here (fork PR #94). When the brand file has `links.make` (`brandLinks().makeUrl`), a Make card does the same for the brand's Make app, with `/settings/api-keys?setup=make` and `?setup=make`, and the Make app's help link comes here (fork PR #95). On `develop/calendars` the page also passes `outlookCalendar`, `calcom` and `calendly`, each true only with its three variables (`calendarIntegrationConfigured`, `apps/admin/src/lib/calendar-integration-config.ts`). An Outlook card works as Google's, through `GET /api/calendar/microsoft/start`, and `?setup=outlook` opens its dialog. Owners and admins also load `GET /api/schedulers`; a Cal.com or Calendly card shows when its variables are set or the business has a connection, with **Unavailable** and only **Disconnect** when they're gone. Its dialog loads `GET /api/schedulers/{connectionId}/links`, saves changed choices with `PUT`, and disconnects with `DELETE /api/schedulers/{connectionId}` ([calendar integrations](../features/calendar-integrations.md)).

Related files: `apps/admin/src/components/live-integrations-surface.tsx`, `apps/admin/app/(dashboard)/integrations/page.tsx`, `apps/admin/src/lib/google-calendar-config.ts`, `apps/admin/app/api/integrations/route.ts`, `apps/admin/app/api/calendar/google/start/route.ts`.

**`apps/admin/app/(dashboard)/integrations/webhooks/page.tsx`**

Outgoing webhook endpoints for the business: where events go, which events, signing secrets and the delivery log. Only business_owner and business_admin can manage them.

- `GET /integrations/webhooks`: Renders `LiveWebhooksSurface` (`apps/admin/src/components/live-webhooks-surface.tsx`). Other roles see a restricted notice and nothing loads (client check; the domain functions also require business_admin). Otherwise it loads `GET /api/webhook-endpoints`. Create sends `POST /api/webhook-endpoints` (`url`, `description`, `events`, all preselected) and shows the signing secret once. Per endpoint, the switch and Edit send `PATCH /api/webhook-endpoints/[endpointId]` and Delete sends `DELETE`; Rotate secret posts to `/api/webhook-endpoints/[endpointId]/rotate-secret` and shows the new secret; Send test posts to `/api/webhook-endpoints/[endpointId]/test`. The open log polls `/api/webhook-endpoints/[endpointId]/deliveries` every 10 s, and Resend posts to `/api/webhook-deliveries/[deliveryId]/resend`.

Related files: `apps/admin/src/components/live-webhooks-surface.tsx`, `apps/admin/app/api/webhook-endpoints/route.ts`, `packages/domain/src/server/publicApi/webhooks.ts`.

**`apps/admin/app/(dashboard)/settings/page.tsx`**

The bare settings address. It has no content of its own and sends the visitor to the usage tab, the first tab of the settings navigation.

- `GET /settings`: The page calls `redirect("/settings/usage")` from `next/navigation` while rendering. It reads nothing from the request and loads no data. The sidebar's Settings item links to `/settings/usage` directly.

Related files: `apps/admin/app/(dashboard)/settings/usage/page.tsx`, `apps/admin/src/components/settings-shell.tsx`.

**`apps/admin/app/(dashboard)/settings/usage/page.tsx`**

The Usage tab, where `/settings` and the sidebar's Settings link land. It shows this billing period's voice minutes, outbound call attempts, alert SMS segments and knowledge storage against the plan's allowance.

- `GET /settings/usage`: Renders `LiveUsageSurface` (`apps/admin/src/components/live-usage-surface.tsx`). It loads `GET /api/billing` and reads `effectivePlan`, `limits`, `usageStatus` and `knowledgeStorageBytesUsed`, and on `develop/sms` `textRepliesEnabled`, which adds the **AI SMS replies** meter (fork PR #340). Allowances come from `limits`, the plan in force as the billing catalog has it (a promo plan's own allowances included); a meter turns red with a notice when that usage is blocked. The reset date is the account's `currentPeriodEnd`, or else the last day of the current month. On the prepaid tier, with `usageStatus.pack`, the voice meter shows the live packs' minutes used out of their total instead, the description says the minutes last until each pack ends rather than naming a reset date, and at zero minutes left the meter turns red with a notice that calls get a busy signal until another pack is bought. Under the voice, transfer and SMS meters, `usageStatus.topUp` adds a line with what the live top-ups have left of that kind (`billing.usage.topUpLeft`), except on Enterprise, and a meter isn't red while a top-up still holds some of its kind ([top-ups](../features/top-ups.md)). Since migration `0155`, a **Buy a top-up** button beside the title links to `/settings/plan#top-ups` when a top-up on sale has `checkoutAvailable`. A self-hosted plan shows a notice instead of meters. A failed load offers a Retry button. On `develop/autoresponder`, with `PACKAGES_ENABLED` on, the page also loads `GET /api/packages` and adds **Info package emails**, the month's against the plan's (`usage.emailsThisMonth` and `usage.limits.emailsPerMonth`), red with a notice once they are used up; a plan without package emails shows no such line, and on a pack a line says they reset with the calendar month ([info packages](../features/info-packages.md#plan-limits)). The page is rendered on each request, so it reads the switch at run time.

Related files: `apps/admin/src/components/live-usage-surface.tsx`, `apps/admin/app/api/billing/route.ts`.

**`apps/admin/app/(dashboard)/settings/plan/page.tsx`**

The Plan tab: the current plan and what it includes, upgrade and subscription management, prepaid packs, the overage spending cap, and recent transactions.

- `GET /settings/plan`: Renders `LivePlanSurface` (`apps/admin/src/components/live-plan-surface.tsx`). It loads `GET /api/billing` (account, effective plan, usage status, transactions, and `permissions` from `billingAccess`, all of which need business_admin and up). Returning from checkout with `?checkout=success&requestId=` polls `GET /api/billing/checkout` every 1.5 s until `synced`, then reloads billing and clears the query. The plan card shows a promo plan by its own name, discount and ending date when the business has one, and its **What's included** list names the plan's receptionists after its voice minutes. With `hasCheckoutAccess`, or a pack the business may buy now (an offer's `checkoutAvailable`), Upgrade opens the upgrade dialog (`POST /api/billing/checkout`, then polling for the checkout URL, or, for a Starter business moving to Pro, until the `changed` request has synced; a refused change shows its reason, and a refusal about the payer's email opens `BillingEmailForm` to try again with a billing email). The dialog shows a card for each pack on sale (`packOffers`, none when `packCheckout.refusal` is `managed_plan` or `pack_not_sold_on_plan`), drawn as a plan's card, its price followed by its length: among the plans' cards where `planDisplay` gives packs cards of their own, and otherwise after them under Prepaid plans, with a tab for each length. Its button buys it through `POST` and `GET /api/billing/packs/checkout`, after `PackEndsPlanDialog` when `packCheckout.endsSubscription` says the payment ends a Starter or Pro plan; the provider returns to `/settings/plan?pack=success&packCheckoutId=` (`live-upgrade-plan-provider.tsx`). **Have a promo code?** (`PromoCodeEntry`) checks a code with `POST /api/billing/promo` and buys its plan through the same checkout; for a top-up code it shows what the code adds (`TopUpCodeOffer`), and **Add to my plan** sends `POST /api/billing/top-ups`. Under the plan, `HeldTopUps` (`apps/admin/src/components/billing-top-ups.tsx`) lists `topUps` that count now or start later, everywhere but on a self-hosted plan. With `hasCustomerPortalAccess`, Manage subscription sends `POST /api/billing/portal` and follows the returned `url`. On a provider that does them in the app (Stripe, `planActions`), Cancel plan (after a confirmation that names the period's end), Resume and Keep my plan send `POST /api/billing/subscription` and follow `GET /api/billing/checkout` until the change has synced, and the plan card says overage comes on its own invoice on the 1st; an upgrade waiting for the bank shows **Complete payment**, which opens the invoice's page. On starter and pro, `SpendingCapSection` sets or removes the cap with `POST /api/billing` and `capCents` when `hasBillingManagementAccess`.
- Prepaid packs on `GET /settings/plan`: A pack shows as a plan, and is bought from the upgrade dialog's cards, not from this page. On the prepaid tier with one pack held (`packs`, the live and frozen ones with time left), the plan card names it, with its price followed by its length (`packPriceSuffix` in `apps/admin/src/lib/plan-display.ts`) and when it ends, or that it never does. With several it reads Prepaid Plan, and `HeldPacks` (`apps/admin/src/components/billing-packs.tsx`) lists them under the card, each with its price and length, its minutes left of its total, its end date, and a frozen pack's hold during a dispute, as it lists a frozen pack held beside Free. Upgrade reads Upgrade to Pro where a plan is on sale and Upgrade plan where only packs are, and nothing about packs shows on enterprise and self_host, so a deployment without packs shows the page as before. When a pack would end a live subscription (`packCheckout.endsSubscription`), a confirmation (`PackEndsPlanDialog`) first names the plan, the rest of its month that isn't refunded, a promo code that is lost, and on Pro the receptionists that are paused. A pack card's button sends `POST /api/billing/packs/checkout`, polls `GET /api/billing/packs/checkout` every 1.5 s and opens `checkoutUrl` once (`use-pack-checkout.ts`); a refusal's `code` picks the toast, and a refusal about the payer's email opens `BillingEmailForm`. Back with `?pack=success&packCheckoutId=`, the page follows that checkout for up to 90 s (`PLAN_CHANGE_SYNC_MS`), reloads billing, says whether the pack was added, failed or is still processing, or that the payment arrived but its pack ended at once (`packStatus`): `replaced` when a plan the business bought started first, so the pack gave way to it, and `refunded` when the payment went back first. A return on a checkout a plan's start closed (`closedForPlan`) is followed the same way, and when its payment hasn't arrived within the 90 s it says the pack gave way rather than that it is processing, since a payment on that page ends its pack as it arrives. Then it clears the query. A checkout found paid while the page waits for its payment page, paid in another tab, says the same, and one a plan closed while it was open (`closedForPlan`) says so instead of failed. On the prepaid tier the plan card's **What's included** list gives the minutes, alert texts and transfers the live packs hold for their whole length (`usageStatus.pack`) and the packs' limits, it shows no renewal or scheduled change, and the upgrade dialog offers Starter and Pro where they're sold, saying a plan ends the packs and the minutes left on them, with Free's button reading When your packs end. The dialog adds up the minutes on every pack in `packs`, live and frozen, and shows the warning on a checkout from Free too, when the business holds only a frozen pack; a plan changed in place shows none. **Have a promo code?** shows on the prepaid tier too, and a code's plan, from Free or a pack, gives the same warning above its prices (`billing.upgradeDialog.endsPacks`).
- Top-ups on `GET /settings/plan` (since migration `0155` for buying): under the plan, `HeldTopUps` (`apps/admin/src/components/billing-top-ups.tsx`) lists the active, scheduled and frozen top-ups, a bought one by its name, and `TopUpOffers` (`id="top-ups"`) shows a card for each top-up on sale with `checkoutAvailable`, with its name, price, what it adds, its days and **Buy**, which sends `POST /api/billing/top-ups/checkout`, polls `GET /api/billing/top-ups/checkout` and opens `checkoutUrl` once (`use-pack-checkout.ts`, with the kind `top_up`); a refusal about the payer's email opens `BillingEmailForm`. Back with `?topUp=success&packCheckoutId=`, the page follows that checkout as it follows a pack's, reloads billing, says whether the top-up was added, failed, is still processing, or was refunded before it arrived (`topUpStatus` `refunded`), and clears the query.

Related files: `apps/admin/src/components/live-plan-surface.tsx`, `apps/admin/src/components/billing-packs.tsx`, `apps/admin/src/hooks/use-pack-checkout.ts`, `apps/admin/src/components/billing-spending-cap.tsx`, `apps/admin/src/components/live-upgrade-plan-provider.tsx`, `packages/domain/src/server/billingAccess.ts`.

**`apps/admin/app/(dashboard)/settings/team/page.tsx`**

The Team tab of settings: the workspace name, its members and pending invitations. business_owner and business_admin rename the business, invite people as admin or viewer, and remove members or cancel invitations.

- `GET /settings/team`: Renders `LiveTeamSurface` (`apps/admin/src/components/live-team-surface.tsx`). It loads `GET /api/team` with `businessId` (members and invitations; only pending invitations show) and takes the business name from `GET /api/businesses`. For business_owner and business_admin (client check): rename with `PATCH /api/businesses` and `name`; invite with `POST /api/team` (`businessId`, lowercased `email`, `role` of `business_admin` or `viewer`); remove a member or cancel an invitation with `DELETE /api/team` and a JSON body holding `membershipId` or `invitationId`. A business_owner member has no remove action. For a business_owner only (client check), a last section. Since fork PR #102, on the person's own first business (`isAccountRoot`) when it's the only one `GET /api/businesses` lists them owning, it's **Cancel account**: its dialog says that nothing is deleted or changes yet and asks for the business's name, and **Request cancellation** sends `POST /api/businesses/cancellation?businessId=` with `confirmName`, then shows the address the link went to; a refusal's `code` picks the message shown in the dialog. Otherwise it's **Delete business**, since fork PR #101: when the business has `isAccountRoot` or `isRoot`, or the person owns only one business, it says why it can't be deleted and has no button; otherwise **Delete business** opens a dialog with the permanent-removal warning, the business's name to type and the person's password, and **Delete permanently** sends `DELETE /api/businesses?businessId=` with `confirmName` and `password`. On success it drops the cached queries other than `businesses`, reloads that list, and goes to `/`; a refusal's `code` picks the message shown in the dialog, and `invalid_password` clears the password.

Related files: `apps/admin/src/components/live-team-surface.tsx`, `apps/admin/app/api/team/route.ts`, `apps/admin/app/api/businesses/route.ts`.

**`apps/admin/app/(dashboard)/settings/phone-number/page.tsx`**

The Phone number tab: the business's dedicated receptionist number. business_owner and business_admin get a first number or make their one allowed change, or are sent to upgrade when the plan includes no number.

- `GET /settings/phone-number`: Renders `LivePhoneNumberSettingsSurface` (`apps/admin/src/components/live-phone-number-settings-surface.tsx`). It loads `GET /api/phone-numbers` (polled every second while a claim runs) and `GET /api/billing` for the plan's included numbers. A number scheduled for reclaim shows a banner. When it's scheduled because the business's last pack ended (`reclaimReason` `pack_ended`), the banner says so and offers business_owner and business_admin **Buy a pack**, a link to `/settings/plan`, and **Choose a plan**, which opens the upgrade dialog. For business_owner and business_admin (client check) the action opens `PhoneNumberChooser`: a first number uses `GET /api/onboarding/phone-numbers/suggestion`, `POST /api/onboarding/phone-numbers/search` and `POST /api/onboarding/phone-numbers/claim`; a change uses `POST /api/phone-numbers/replacement/search` and `POST /api/phone-numbers/replacement/claim`. Either polls its `claim/[claimId]` route every second for up to two minutes. Change is disabled once `replacement.usedAt` is set; a plan without numbers gets an upgrade button instead. With several receptionists (fork PR #129), **Answered by** under the number, and a dropdown for each of the business's other active numbers under **Other numbers**, save who answers it at once with `PATCH /api/phone-numbers/[phoneNumberId]`, for business_owner and business_admin.

Related files: `apps/admin/src/components/live-phone-number-settings-surface.tsx`, `apps/admin/src/components/receptionists/entry-point-receptionist.tsx`, `apps/admin/src/components/phone-number-chooser.tsx`, `apps/admin/app/api/phone-numbers/route.ts`.

**`apps/admin/app/(dashboard)/settings/appearance/page.tsx`**

The Preferences tab: the operator's interface language and time format, and the business's product-analytics switch. Unlike most dashboard pages, the page file is itself the client component.

- `GET /settings/appearance`: The page file is a client component. Language goes through `setLocale` (`LocaleProvider` in `apps/admin/src/components/replacement-locale-provider.tsx`): it stores the choice in local storage and the locale cookie, switches the interface, and saves it with `PATCH /api/preferences/locale`, rolling back with an error toast on failure. Time format (24-hour or AM/PM) stays in browser local storage (`AppearanceProvider`). The telemetry switch loads `GET /api/preferences/appearance` and saves the business's `telemetryEnabled` with `PATCH /api/preferences/appearance`, optimistically, restoring the old value on error. It is disabled unless the API reports `canManageTenant` (business_admin and up), and the PATCH requires business_admin.

Related files: `apps/admin/src/components/replacement-locale-provider.tsx`, `apps/admin/src/components/appearance-provider.tsx`, `apps/admin/app/api/preferences/appearance/route.ts`, `apps/admin/app/api/preferences/locale/route.ts`.

**`apps/admin/app/(dashboard)/settings/notifications/page.tsx`**

The Notifications tab: how the signed-in operator hears about events in this business, by email and SMS, event by event.

- `GET /settings/notifications`: Renders `LiveNotificationSettingsSurface` (`apps/admin/src/components/live-notification-settings-surface.tsx`). It loads `GET /api/notification-preferences` with `businessId`: the user's own preferences for this business. Every switch or checkbox saves the whole object with `PUT /api/notification-preferences`. Rows cover voice messages, paused SMS and, since fork PR #84, the email after each call (`callTranscript`: email only, named **Call summary** or **Call transcript** for what it holds, and showing why when the business doesn't send it to this person, who then can't tick it), plus system issues (SMS failures, calendar sync, failed transfers, disabled webhooks); a channel's column shows only while that channel is on. Since fork PR #273, on `develop/r3`, the first table also has **Survey response joined a cohort** (`surveyCohort`), the alert a survey's cohort sends for each new response that joins it once an owner or an admin turned its **Alert the team** on ([surveys](../features/surveys.md#know-what-the-team-is-told-of-a-cohort)). After it comes **Many survey responses from one QR sign** (`surveyBurst`), the alert for 10 responses to one survey from the same QR sign within an hour, sent at most once a day for a sign ([surveys](../features/surveys.md#know-what-the-team-is-told-of-a-burst)). Owners and admins also get **Emails after each call** (`CallTranscriptSettingsCard`), which saves who can get it and what it holds with `PUT /api/call-transcript-settings`. Turning SMS on without a verified phone or recorded consent opens `SmsPhoneVerificationDialog` (`POST /api/account/phone-verification`, then `POST /api/account/phone-verification/check`). The SMS switch is disabled when no sender is configured. On `develop/autoresponder`, with `PACKAGES_ENABLED` on, the system issues end with **Info package emails paused or at their limit** (`infoPackages`), the alert sent when a business's package emails pause on bounces or complaints, and once a day when the plan's limit stops the receptionist ([info packages](../features/info-packages.md#know-who-is-told)); the page is rendered on each request, so it reads the switch at run time.

Related files: `apps/admin/src/components/live-notification-settings-surface.tsx`, `apps/admin/src/components/call-transcript-settings-card.tsx`, `apps/admin/src/components/sms-phone-verification-dialog.tsx`, `apps/admin/app/api/notification-preferences/route.ts`, `apps/admin/app/api/call-transcript-settings/route.ts`.

**`apps/admin/app/(dashboard)/settings/api-keys/page.tsx`**

The API keys tab, where business_owner and business_admin create and revoke keys for the public API and copy the business ID that API requests send.

- `GET /settings/api-keys`: Renders `LiveApiKeysSurface` (`apps/admin/src/components/live-api-keys-surface.tsx`). Other roles see a restricted notice and nothing loads (client check; the domain functions also require business_admin). For business_owner and business_admin it loads `GET /api/api-keys` with `businessId` (name, prefix, scopes, creator, last use, revocation). A panel shows the business ID with a copy button and names the `LobbyStack-Business` header (`BUSINESS_HEADER`). Create sends `POST /api/api-keys` with `name` and `scopes` chosen from `offeredApiKeyScopes` (five read scopes preselected) and shows the full key once (`SecretReveal`). In the Create dialog, **Set up for Zapier** ticks `zapierApiKeyScopes`, the nine scopes of the operations the Zapier integration calls, and names the key Zapier when it has no name yet; `?setup=zapier` opens the dialog that way (fork PR #94). **Set up for Make** does the same with `makeApiKeyScopes`, the scopes of the operations and webhook events the Make app uses, and the name Make; `?setup=make` opens the dialog that way (fork PR #95). Revoke confirms, then sends `DELETE /api/api-keys/[apiKeyId]`.

Related files: `apps/admin/src/components/live-api-keys-surface.tsx`, `apps/admin/app/api/api-keys/route.ts`, `packages/domain/src/server/publicApi/apiKeys.ts`.

**`apps/admin/app/(dashboard)/settings/connected-apps/page.tsx`**

The Connected apps tab: MCP clients the business authorized through OAuth, with their access scopes and last use. business_owner and business_admin can revoke them.

- `GET /settings/connected-apps`: Renders `LiveConnectedAppsSurface` (`apps/admin/src/components/live-connected-apps-surface.tsx`). Roles other than business_owner and business_admin see a restricted notice and nothing loads (client check; the domain functions also require business_admin). Otherwise it loads `GET /api/oauth-grants` with `businessId` and lists each app's name and client ID, scopes, who granted it and when, and last use. Revoke asks for confirmation, then sends `DELETE /api/oauth-grants/[grantId]` (`revokeOAuthGrant`) and reloads the list.

Related files: `apps/admin/src/components/live-connected-apps-surface.tsx`, `apps/admin/app/api/oauth-grants/route.ts`, `packages/domain/src/server/oauth/grants.ts`.

**`apps/admin/app/(dashboard)/settings/widget/page.tsx`**

The Website widget page, linked from both the sidebar and the settings tabs: website chat widget keys with their allowed sites, look and lead-form options, the embed snippet, and widget chat alert preferences.

- `GET /settings/widget`: Renders `LiveWidgetSettingsSurface` (`apps/admin/src/components/live-widget-settings-surface.tsx`). It loads `GET /api/billing` (for `widgetIssuanceEnabled`) and `GET /api/widget-keys`. When issuance is enabled, a form creates a key with `POST /api/widget-keys` (`label`, `allowedOrigins`, `config`: color, position, title, subtitle, greeting, `localeOverride`, `leadForm`, `liveChat`), then shows the key and its embed snippet (`widgetEmbedSnippet`) to copy; since fork PR #161 on `releases/r2`, the form's allowed origins start with `APP_BASE_URL`'s origin, which the page reads on the server (`defaultWidgetKeyOrigin`) and the owner can change; otherwise a notice says new widgets are not available yet. Each key's edits, pause, resume and revoke go to `PATCH /api/widget-keys` with `id`. Both writes require business_admin. With several receptionists (fork PR #129), the form and each key choose who answers its chats, sent as `receptionistId`, and a key whose receptionist is paused or archived says the default one answers for now. Below, notification preferences show only the widget chat and live chat request events.

Related files: `apps/admin/src/components/live-widget-settings-surface.tsx`, `apps/admin/app/api/widget-keys/route.ts`, `apps/admin/src/components/live-notification-settings-surface.tsx`.

**`apps/admin/app/(dashboard)/settings/profile/page.tsx`**

The Public profile tab: the business's public profile at `/profile/<slug>`, what it shows and whether it is published. Every member can view the settings; business_admin and up change and publish them.

- `GET /settings/profile`: Renders `LivePublicProfileSettingsSurface` (`apps/admin/src/components/live-public-profile-settings-surface.tsx`). It loads `GET /api/business-profile` (slug, settings, active widget keys, public `url`, `canEdit`) without refetching on window focus. The form covers publishing, category, description, public email, address, the phone, hours, services and map toggles, and which widget key the page embeds; since fork PR #279, on `develop/r3`, **Show on the page** picks that key's **Chat** or only its **Talk button** (`widgetMode`), and can be changed once a key is chosen. Saving validates with `publicProfileSettingsSchema` in the browser, then sends `PUT /api/business-profile`, which requires business_admin; errors show by field or under the form. The form is read-only when `canEdit` is false. Buttons copy the public link or open it in a new tab. With several receptionists (fork PR #129), the **Receptionists on your page** card chooses which ones the page lists, saved at once with `PUT /api/receptionists/listed`, and their **Order**, **Alphabetical** or **Custom**, with `PUT /api/receptionists/order`.

Related files: `apps/admin/src/components/live-public-profile-settings-surface.tsx`, `apps/admin/src/components/receptionists/business-page-receptionists.tsx`, `apps/admin/app/api/business-profile/route.ts`.

**`apps/admin/app/(dashboard)/settings/qrcode/page.tsx`**

The QR code page, linked from both the sidebar, as **QR codes**, and the settings tabs: the business's QR links with their scans, and printable signs with a QR code that opens the business's public page or a link, built in the browser.

- `GET /settings/qrcode`: Renders `LiveQrCodeSettingsSurface` (`apps/admin/src/components/live-qr-code-settings-surface.tsx`). It loads `GET /api/business-profile` for the public `url`, slug, business name, publish state and linked chat widget. The operator picks a template, sheet size, mark, sign language (its `settings` translations load from `/locales/`) and an optional message, then prints with `window.print()` or downloads a PNG or SVG drawn in the browser (`qrCodePng`, `qrCodeSvgFile`). When the public page is unpublished, an alert says so and, for users with `canEdit`, links to `/settings/profile`. Since fork PR #129 the page starts with **Your QR codes** (`QrLinks`): the business page's address, then the links from `GET /api/entry-links` (10 to a page, with a search past 10 links and, with several receptionists, a receptionist filter), each with its scans over 30 days. business_owner and business_admin add a link (`POST /api/entry-links`) and change its label, receptionist or status (`PATCH /api/entry-links/[linkId]`). The sign is made for the address its **Link** dropdown picks; a link's sign opens with its receptionist's name, and `GET /api/entry-links/[linkId]` charts its scans per day under it. The sign's settings themselves aren't saved. Since fork PR #325, on `develop/locations`, **New external link**, beside **New link**, adds a link with a web address on another website instead of a receptionist (`POST /api/entry-links` with `externalUrl`), checked in the dialog with the server's rules (`readExternalLinkUrl`), the dashboard's own host names among those refused; its row shows the address and **Another website**, and its sign has plain words and **Open page** goes straight to the address ([point a code at another website](../features/public-profile-and-qr.md#point-a-code-at-another-website)).

Related files: `apps/admin/src/components/live-qr-code-settings-surface.tsx`, `apps/admin/src/components/qr-code/qr-links.tsx`, `apps/admin/src/components/qr-code/scans-chart.tsx`, `apps/admin/src/lib/qr-code-files.ts`, `apps/admin/src/lib/qr-code.ts`.

**`apps/admin/app/(dashboard)/(account)/settings/account/page.tsx`**

The signed-in user's account security page, opened from the user menu: change the sign-in email or password. It sits in the `(account)` route group, so the settings tabs do not wrap it.

- `GET /settings/account`: Renders `LiveAccountSurface` (`apps/admin/src/components/live-account-surface.tsx`). It loads `GET /api/account` and passes the user's email to `AccountSecurityForms` (`apps/admin/src/components/account-security-forms.tsx`). Change email posts `newEmail` and a `callbackURL` of `/settings/account?emailChanged=true` to Better Auth at `POST /api/auth/change-email`, which queues a confirmation email. Change password first checks that the two new entries match, then posts `currentPassword`, `newPassword` and `revokeOtherSessions: true` to `POST /api/auth/change-password`. Better Auth's error message shows in the dialog.

Related files: `apps/admin/src/components/live-account-surface.tsx`, `apps/admin/src/components/account-security-forms.tsx`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/(dashboard)/(account)/businesses/page.tsx`**

The All businesses page, since fork PR #252 on `develop/r3` ([all businesses](../features/all-businesses.md)): every business the signed-in account belongs to on one screen, for an account with up to 500 of them. It sits in the `(account)` route group, so the settings tabs do not wrap it.

- `GET /businesses`: Renders `LiveAllBusinessesSurface` (`apps/admin/src/components/live-all-businesses-surface.tsx`). It reads the view from the address (`q`, `filter`, `sort` and `limit`; what is missing or wrong is the default) and writes it back with `history.replaceState`, so the address follows the view without a visit to the server. It loads `GET /api/account/businesses` for the view's page, again every 60 seconds and when the tab gets the focus, and keeps the page before on screen, dimmed, while the next loads; a search waits 250 ms after the last keystroke. It shows the totals, a notice while businesses are still being counted or once the oldest count is over two hours old, the search box, five filters with their counts, five orders, a table where the content area is at least 1,024 px wide and cards below that, and Previous and Next by the answer's cursors. Open, a business's name, a chip and the row menu call `useSwitchBusiness` (`apps/admin/src/hooks/use-switch-business.ts`): `POST /api/businesses/switch`, the business's cached queries dropped, then its Home or the page asked for. A business whose onboarding isn't finished opens with a full load of `/`, which the dashboard's layout sends to its step. Create business links to `/onboarding/business?create=true` and is turned off at `businessLimit` from `GET /api/businesses`. The page itself changes nothing.

Related files: `apps/admin/src/components/live-all-businesses-surface.tsx`, `apps/admin/src/components/all-businesses/` (the totals, the toolbar, the table, the cards, their cells and the footer), `apps/admin/src/lib/all-businesses.ts`, `apps/admin/src/hooks/use-switch-business.ts`, `apps/admin/src/lib/help/articles/en/all-businesses.ts`.

**`apps/admin/app/(dashboard)/setup-guide/page.tsx`**

The setup checklist that follows onboarding, opened from the sidebar card: a deeper website scan, more knowledge sources, a test call and a phone number. Only business_owner and business_admin can use it.

- `GET /setup-guide`: Renders `LiveSetupGuideSurface` (`apps/admin/src/components/live-setup-guide-surface.tsx`). The browser sends roles other than business_owner and business_admin to `/`, and everyone once every step is complete or skipped. It loads `GET /api/setup` (steps; polled every 2 s for a minute after a test call ends; requires business_admin), `GET /api/billing` and `GET /api/hours`. Step actions: the full scan sends `PATCH /api/knowledge/[documentId]` with `action: "expand"`, then opens `/agent/knowledge`; sources opens `/agent/knowledge?setup=upload`; the test call starts a browser call (`startTestCall`); phone number opens `/settings/phone-number`, or the upgrade dialog when the plan includes no number. Skip sends `PATCH /api/setup` with `stepId` and `skipped: true`; Skip setup skips every open step, then goes to `/`.

Related files: `apps/admin/src/components/live-setup-guide-surface.tsx`, `apps/admin/app/api/setup/route.ts`, `apps/admin/src/components/dashboard-setup-guide-card.tsx`.

**`apps/admin/app/(dashboard)/affiliate/page.tsx`**

The signed-in user's affiliate program page, opened from the gift icon in the dashboard's utility bar. It shows the referral link, program terms, earnings and payouts, and lets the user set a PayPal payout email.

- `GET /affiliate`: Renders `LiveAffiliateSurface` (`apps/admin/src/components/live-affiliate-surface.tsx`). It loads `GET /api/affiliate`, which belongs to the signed-in user rather than a business and creates the user's affiliate profile on first visit. It answers the profile (referral code and link, payout email), stats, clicks, attributions, commissions and payouts. The browser works out eligible commissions (pending, not voided, past `clearsAt`) for six stat cards, beside commissions and payouts tables. Copy puts the referral link on the clipboard. The settings tab saves the PayPal address with `PATCH /api/affiliate` and `payoutEmail`, then reloads.

Related files: `apps/admin/src/components/live-affiliate-surface.tsx`, `apps/admin/app/api/affiliate/route.ts`.

**`apps/admin/app/(dashboard)/demos/page.tsx`**

An internal tool for preparing prospect demos: the operator builds a demo receptionist from a business's website and shares a private demo link. Nothing links here, and every call it makes needs the prospect-demo operator account.

- `GET /demos`: Renders `LiveDemosSurface` (`apps/admin/src/components/live-demos-surface.tsx`). It loads `GET /api/demos` on mount and on Refresh. The form creates a demo with `POST /api/demos` (`name`, `websiteUrl`, `greeting`, `locale` as `fr` or `en` from the interface language, `suggestedPrompts` one per line). Each demo card sends `POST /api/demos/[demoId]` with `action` `rotate` (returns a new token), `publish` (enabled once the token is known and the website import, snapshot, greeting and prompts are ready) or `revoke`. Tokens live only in page memory; Open link opens `/demo#prospect_demo_token=...` in a new tab. The API admits only the `PROSPECT_DEMO_OPERATOR_EMAIL` user (`requireProspectDemoOperator`: 503 when unset, 403 for anyone else).

Related files: `apps/admin/src/components/live-demos-surface.tsx`, `apps/admin/app/api/demos/route.ts`, `apps/admin/app/api/demos/[demoId]/route.ts`, `apps/admin/src/lib/api-helpers.ts`.

## 4. Onboarding pages

A new account lands here, and the dashboard keeps sending it back until its business finishes onboarding. Earlier steps can be reopened; an address past the current step sends you to the current step. Since fork PR #224 the plan step comes right after the name, and only on a deployment that takes payments: elsewhere onboarding has no plan step and `/onboarding/plan` sends you to your current step ([onboarding](../features/onboarding.md#choose-the-plan-right-after-the-name)). A business stored on the number step whose plan includes no number, such as Free, is shown the plan step instead. The quoted titles are the English ones, and `{{appName}}` is the deployment's name (AlloPlace on demo.alloplace.com).

| Address | Page | Onboarding stage | Who | Docs today | Entry file |
|---|---|---|---|---|---|
| `https://demo.alloplace.com/onboarding/brand` | "Make this app your own": the app's name and logo | Before the first business, only where no brand file applies. demo.alloplace.com has one (AlloPlace). Since fork PR #112 the code has two brands besides LobbyStack, AlloPlace and RealInfoBot, so it shows only on an address no brand claims, such as `localhost` or Railway's, while `BRAND_PRESET` is empty. | The deployment's first owner | None yet | `apps/admin/app/(onboarding)/onboarding/brand/page.tsx` |
| `https://demo.alloplace.com/onboarding/business` | "First, what is the name of your business?" | `create_business`. `?create=true` starts another business (workspace menu > Create Business, off at the account's business limit). | Signed in | `getting-started/account-setup.mdx` | `apps/admin/app/(onboarding)/onboarding/business/page.tsx` |
| `https://demo.alloplace.com/onboarding/plan` | "Choose your plan" | `plan`. Only on a deployment that takes payments. | Signed in; saving needs Admin+ | `billing/plans.mdx` | `apps/admin/app/(onboarding)/onboarding/plan/page.tsx` |
| `https://demo.alloplace.com/onboarding/website` | "What is your business's website?" (since fork PR #128) | `website` | Signed in; saving needs Admin+ | `getting-started/account-setup.mdx` | `apps/admin/app/(onboarding)/onboarding/website/page.tsx` |
| `https://demo.alloplace.com/onboarding/knowledge` | "Add training documents" | `knowledge` | Signed in; saving needs Admin+ | `getting-started/account-setup.mdx` | `apps/admin/app/(onboarding)/onboarding/knowledge/page.tsx` |
| `https://demo.alloplace.com/onboarding/greeting` | "How should we greet your callers?" | `greeting` | Signed in; saving needs Admin+ | `getting-started/account-setup.mdx` | `apps/admin/app/(onboarding)/onboarding/greeting/page.tsx` |
| `https://demo.alloplace.com/onboarding/number` | "Pick your AI's phone number" | `phone_number` and `phone_number_claiming` | Signed in; saving needs Admin+ | `getting-started/claim-your-number.mdx` | `apps/admin/app/(onboarding)/onboarding/number/page.tsx` |
| `https://demo.alloplace.com/onboarding/attribution` | "How did you hear about {{appName}}?" Answering it finishes onboarding. Where `STARTER_KNOWLEDGE_ENABLED` is on, it sends you to `/onboarding/industry` | `attribution`, then `complete` (the dashboard) | Signed in; saving needs Admin+ | `getting-started/account-setup.mdx` | `apps/admin/app/(onboarding)/onboarding/attribution/page.tsx` |
| `https://demo.alloplace.com/onboarding/industry` | "What kind of business is {{name}}?": the industries the deployment offers, two cards to a row with a line on what each covers, and whether to add the one picked's starter knowledge. It doesn't ask how you heard about the app. Finish or Skip finishes onboarding. Only where `STARTER_KNOWLEDGE_ENABLED` is on; elsewhere it sends you to `/onboarding/attribution` (fork PR #265, on `develop/r3`; the cards and the choice of industries, fork PR #266; without the attribution step's list, fork PR #271) | `attribution`, then `complete` (the dashboard) | Signed in; saving needs Admin+ | None yet | `apps/admin/app/(onboarding)/onboarding/industry/page.tsx` |
| `https://demo.alloplace.com/onboarding/verify-phone` | Old address; sends you to your current step | None (phone verification left onboarding) | Signed in | None yet | `apps/admin/app/(onboarding)/onboarding/verify-phone/page.tsx` |
| `https://demo.alloplace.com/onboarding/verify-phone/code` | Old address; sends you to your current step | None | Signed in | None yet | `apps/admin/app/(onboarding)/onboarding/verify-phone/code/page.tsx` |

### Entry files

The two onboarding layouts come first, then each page in the order of the table.

**`apps/admin/app/(onboarding)/layout.tsx`**

Root layout of the `(onboarding)` route group, which holds only the `/onboarding/...` pages. It keeps signed-out visitors out of onboarding and renders the HTML document in the request's language with the deployment's current name and logo.

- Every onboarding page (the root layout): Rendered per request (`force-dynamic`). It reads the language the proxy negotiated from the request headers (`localeFromRequestHeaders`) and the Better Auth session (`getSession` in `apps/admin/src/lib/auth.ts`). Without a session it redirects to the localized login page, for example `/en/login`, with no `returnTo`. Otherwise it renders `RootDocument` (`apps/admin/src/app/root-document.tsx`): `<html lang>`, the shared providers, the current branding from `loadBranding`, and the `common`, `onboarding`, `auth`, `settings` and `nav` translations that `routeNamespaces` picks for onboarding paths. Metadata comes from `generateBrandingMetadata`.

Related files: `apps/admin/src/app/root-document.tsx`, `apps/admin/src/lib/auth.ts`, `apps/admin/src/lib/locale-request.ts`, `apps/admin/src/lib/route-namespaces.ts`.

**`apps/admin/app/(onboarding)/onboarding/layout.tsx`**

Wraps every onboarding step in the shared onboarding frame (step title, sign-out button and progress dots), so all steps share one look and the same navigation.

- Every onboarding page (the step shell): Renders the client component `OnboardingRouteShell` (`apps/admin/src/components/onboarding-route-shell.tsx`) around the page. It picks the step from the path, shows its title and description from the `onboarding` translations, and offers Sign out (`useSignOut`: `POST /api/auth/sign-out`, then the localized `/login`). Since fork PR #252, for an account with two or more businesses of which one has finished onboarding, it offers All businesses before Sign out: `businessForAllBusinesses` picks the business to open the page under (the active one if it has finished, else the account's own first business, else any that has), `useSwitchBusiness` makes it the active one with `POST /api/businesses/switch`, and the browser loads `/businesses` afresh ([all businesses](../features/all-businesses.md#leave-an-unfinished-setup)). It loads workspaces with `GET /api/businesses` and draws the progress dots (step 1 is sign-up) that link to steps up to the active business's stored stage: eight, or seven on a deployment without a plan step, which the layout tells it from `onboardingHasPlanStep` (`apps/admin/src/lib/onboarding-steps.ts`); on `/onboarding/number` it also reads `GET /api/phone-numbers?businessId=` to pick the title. It makes no server-side check: each page enforces the step order.

Related files: `apps/admin/src/components/onboarding-route-shell.tsx`, `apps/admin/src/components/replacement-onboarding-shell.tsx`, `apps/admin/src/lib/onboarding-steps.ts`, `apps/admin/src/hooks/use-sign-out.ts`, `apps/admin/src/hooks/use-active-business.ts`, `apps/admin/src/hooks/use-switch-business.ts`.

**`apps/admin/app/(onboarding)/onboarding/brand/page.tsx`**

Asks a fresh deployment's first owner, before they name their business, for the product name and logo shown across the deployment. Everyone else is sent on to their current step.

- `GET /onboarding/brand`: It does not call `requireOnboardingStage`. Signed out, it redirects to `/login`. It then calls `asksInitialBranding` (`apps/admin/src/lib/onboarding-branding.ts`): false when a brand file sets the branding, picked by the domain, `BRAND_PRESET` or as the only brand besides the default (`brandFileMatched`), else `canSaveInitialBranding`, true only while nothing is saved and the user is an active `business_owner` of every business. When false it redirects to the user's current step. `OnboardingBrandSurface` posts the name and a base64 logo to `POST /api/branding/initial`, or `{}` on Skip to keep the default and end the choice, then goes to `/onboarding/business`. On `branding_already_saved` or `branding_not_allowed` it reloads `GET /api/branding` and offers Continue.

Related files: `apps/admin/src/components/onboarding-brand-surface.tsx`, `apps/admin/src/lib/onboarding-branding.ts`, `packages/domain/src/server/branding.ts`, `apps/admin/app/api/branding/initial/route.ts`.

**`apps/admin/app/(onboarding)/onboarding/business/page.tsx`**

Step 2: the owner names their business. It creates the first workspace for a new signup, renames the workspace of a claimed prospect demo, and with `?create=true` creates another workspace.

- `GET /onboarding/business`: `requireOnboardingStage` admits every signed-in user, since this is the earliest step (signed out: `/login`). A user with no business whom `asksInitialBranding` selects is redirected to `/onboarding/brand`. `OnboardingBusinessSurface` loads `GET /api/businesses`. Since fork PR #311, on `develop/locations` since 2026-12-19, the page reads the active business's owner's name and page address with `getBusinessDetails` (`packages/domain/src/server/businessDetails.ts`, any member) unless `?create=true`, and the step shows **Owner's name**, **Street address**, **Postal code** and **Country** under the name, all optional, the country preset from the browser's time zone, else Canada (`apps/admin/src/components/onboarding-business-details.tsx`). With a business and no `?create=true`, it prefills the active business's name, then calls `PATCH /api/businesses?businessId=` with the name and the details (since fork PR #323, while the step shows none of the saved details, as the browser's Back right after **Continue** draws it, only those the owner changed, and the step asks the server for the saved ones once with `router.refresh()`) and `POST /api/onboarding/stage?businessId=` with `{ to: "plan" }`, which moves nothing when the business is already further along and answers with the step to open: `plan`, or `website` on a deployment without a plan step. Otherwise it calls `POST /api/businesses` with the name, the browser's time zone, `businessType: "service_company"`, the stored referral code and, since fork PR #311, the owner's name and the address (`ownerName`, and `address` with `line1`, `postalCode` and `countryCode`, empty ones as `null`); the new business starts on `plan`, or on `website` without a plan step, as the active business, and the answer's `onboardingStage` says which. Either way it then goes to that step's page, `/onboarding/plan` or `/onboarding/website`. With `?create=true` and `businessLimit.owned` at `businessLimit.max`, it says the account owns the most businesses it may, or with `businessLimit.upgrade` the most its plans allow and that a higher plan on one of them allows more, and turns Continue off; a 409 `business_limit` shows the same words and reloads the list.

Related files: `apps/admin/src/components/onboarding-business-surface.tsx`, `apps/admin/src/lib/onboarding-route.ts`, `apps/admin/app/api/businesses/route.ts`, `packages/domain/src/server/tenancy.ts`.

**`apps/admin/app/(onboarding)/onboarding/plan/page.tsx`**

Step 3, right after the name, on a deployment that takes payments: the owner picks a plan. Free goes on at once, Starter and Pro go through the provider's checkout, Enterprise opens an email to sales, and a business already on a paid plan just continues. They all go on to the website step. A deployment that takes none has no such step.

- `GET /onboarding/plan`: `requireOnboardingStage` sends signed-out visitors to `/login`, businesses before `plan` back to their step, and on a deployment without a plan step (`onboardingHasPlanStep` false) everyone to their current step. `OnboardingPlanSurface` reads `GET /api/billing?businessId=`. Every way of leaving the step goes through `leavePlanStep`, by the stage the business is stored on in `GET /api/businesses`: on `plan`, it posts `{ to: "website" }` to `POST /api/onboarding/stage` and goes to `/onboarding/website`; on `website`, `knowledge` or `greeting`, reached again from the third dot, it returns to that step's page and posts nothing; on the number step or later, it posts `{ to: "attribution" }` for Free and `{ to: "phone_number" }` otherwise, and goes to the page of the stage the server answers with. Free leaves that way at once. The plan cards and the comparison come from `plans` in the billing answer, the billing catalog's once a `billing.json` is applied, and before that the brand's `billing.json` as the build carries it (fork PR #88), in the file's currency either way. Each card, and a **Receptionists** row in the comparison, says how many receptionists the plan includes (`included.receptionists`), Enterprise's as custom. Which plans and packs get a card, their order, the popular one and its badge, the opening tab, the cards' words and bullets, the comparison and the Prepaid plans section's words come from `planDisplay`, the `display` section of the brand's `billing.json`, where it has one, and otherwise are the built-in Free, Starter, Pro (popular) and Enterprise, opening on Annual; a tab shows only where a plan with a card has a price for it (`apps/admin/src/lib/plan-display.ts`). On the Annual tab a paid card shows the year's price over twelve months, rounded to whole units of the currency (`monthlyAmountCents`), and the tab's badge says the months a year leaves free, or else the percent it saves (`annualBadge` in `apps/admin/src/lib/billing-plans.ts`; fork PR #89); the upgrade dialog does the same. A promo link's code waits from sign-up in `PromoCodeEntry`, which checks it with `POST /api/billing/promo`. Starter or Pro calls `POST /api/billing/checkout` (the worker's `billing.createCheckout` job makes the Polar checkout), polls `GET /api/billing/checkout?requestId=` every 1.5 seconds and opens the returned `checkoutUrl`; when Polar already has the payer's email for another business, `BillingEmailForm` asks for a billing email and starts again with it (fork PR #72). Polar returns to `?checkout=success&requestId=`; once that request is `synced`, the page leaves the step as above, to `/onboarding/website` for a business on the plan step. Where packs are on sale (`packOffers`, unless `packCheckout.refusal` is `managed_plan` or `pack_not_sold_on_plan`), each is a card drawn as a plan's, priced from `packOffers` with its length after the price: among the plans' cards where `planDisplay` gives packs cards of their own, and otherwise after them under Prepaid plans, with a tab for each length (`packLengths` in `apps/admin/src/lib/plan-display.ts`). A pack card's button buys it through `POST /api/billing/packs/checkout` and `GET /api/billing/packs/checkout`, as the upgrade dialog does. The provider returns to `?pack=success&packCheckoutId=`; once that checkout is `paid`, the page has `GET /api/billing?businessId=` read again, since what it holds was read before the payment, and leaves the step as above; whether a number step follows is the server's to say, from the plan in force. A failed payment shows the plans again with a notice, and a payment not seen within 90 s (`PLAN_CHANGE_SYNC_MS`) is shown as processing, with **Check again**, except on a checkout a plan's start closed (`closedForPlan`), which reads as the pack having given way. A paid checkout whose pack gave way to a plan the business bought meanwhile (`packStatus` `replaced`), or that closed checkout, says so in a toast and moves on as a paid one does, on that plan; one whose payment went back before it arrived (`refunded`) shows the plans again with its own notice. A business already on a paid plan, or on a pack (effective plan `prepaid`), sees one Continue button, which leaves the step the same way. Enterprise opens a `mailto:` to the brand's sales address (`contactEmailFor(brandLinks(), "sales")`).

Related files: `apps/admin/src/components/onboarding-plan-surface.tsx`, `apps/admin/src/components/billing-packs.tsx`, `apps/admin/src/hooks/use-pack-checkout.ts`, `apps/admin/src/lib/onboarding-route.ts`, `apps/admin/app/api/billing/checkout/route.ts`, `apps/worker/src/handlers.ts`.

**`apps/admin/app/(onboarding)/onboarding/website/page.tsx`**

Step 4, or step 3 on a deployment without a plan step: the owner gives the business's website, or skips. Since fork PR #127 the step only saves the address: onboarding reads no website and queues no crawl ([onboarding](../features/onboarding.md#know-what-the-website-step-saves)).

- `GET /onboarding/website`: `requireOnboardingStage` sends signed-out visitors to `/login` and businesses before `website` back to their step, so a claimed prospect demo still on `create_business` returns to `/onboarding/business`. `OnboardingWebsiteSurface` prefills the saved `websiteUrl` from `GET /api/businesses`. Continue calls `POST /api/onboarding/website?businessId=` with `{ websiteUrl }`, which saves it as the business website and moves a business still on `website` to `knowledge`, with no knowledge source, website import or `knowledge.crawlWebsite` message. Skip calls `POST /api/onboarding/stage?businessId=` with `{ to: "knowledge" }`. Both go to `/onboarding/knowledge`.

Related files: `apps/admin/src/components/onboarding-website-surface.tsx`, `apps/admin/src/lib/onboarding-route.ts`, `apps/admin/app/api/onboarding/website/route.ts`, `packages/domain/src/server/onboarding.ts`.

**`apps/admin/app/(onboarding)/onboarding/knowledge/page.tsx`**

Step 5, or step 4 without a plan step: the owner gives the AI receptionist something to learn from by uploading documents or pasting text.

- `GET /onboarding/knowledge`: `requireOnboardingStage` sends signed-out visitors to `/login` and businesses before `knowledge` back to their step. `OnboardingKnowledgeSurface` lists uploads from `GET /api/knowledge?businessId=`, polling every 2 seconds while a website import runs; onboarding starts none since fork PR #127, so only one added another way, such as through the API, shows here. Each file up to 25 MB goes through `uploadKnowledgeDocument` (`apps/admin/src/lib/storage-upload.ts`): `POST /api/uploads`, a PUT to the returned storage URL, then `PUT /api/uploads` to finalize it. Continue saves pasted text with `POST /api/knowledge/snippets?businessId=`, then calls `POST /api/onboarding/stage?businessId=` with `{ to: "greeting" }`; Skip makes only the stage call. Both go to `/onboarding/greeting`.

Related files: `apps/admin/src/components/onboarding-knowledge-surface.tsx`, `apps/admin/src/lib/storage-upload.ts`, `apps/admin/src/lib/onboarding-route.ts`, `apps/admin/app/api/uploads/route.ts`.

**`apps/admin/app/(onboarding)/onboarding/greeting/page.tsx`**

Step 6, or step 5 without a plan step: the owner writes the AI receptionist's greeting. The page also shows the progress of a website import, when one runs; onboarding starts none since fork PR #127.

- `GET /onboarding/greeting`: `requireOnboardingStage` sends a signed-out visitor to `/login` and a business whose stage comes before `greeting` back to its step; later stages may revisit. `OnboardingGreetingSurface` prefills the greeting from `GET /api/agent` and polls `GET /api/knowledge?businessId=` every 2 seconds while a website import runs. Continue calls `PATCH /api/agent` with the greeting and a `locale`: the interface language when calls can open in it (`en`, `fr` or `es`, since fork PR #82), else `en` (this also sets the business's `defaultLocale`), then `POST /api/onboarding/stage?businessId=` with `{ to: "phone_number" }`, and goes to the page of the stage the server answers with: `/onboarding/number` when the plan in force is a paid one or a pack that includes a number, else `/onboarding/attribution`.

Related files: `apps/admin/src/components/onboarding-greeting-surface.tsx`, `apps/admin/src/lib/onboarding-route.ts`, `apps/admin/app/api/agent/route.ts`, `apps/admin/app/api/onboarding/stage/route.ts`.

**`apps/admin/app/(onboarding)/onboarding/number/page.tsx`**

Step 7, or step 6 without a plan step: the owner picks and claims the business's phone number, or skips it for later. Only a business whose plan includes a number comes here from the greeting; one stored here on a plan without a number, such as Free, is shown the plan step instead, or stays here, where it can skip, on a deployment without a plan step.

- `GET /onboarding/number`: `requireOnboardingStage` sends signed-out visitors to `/login` and businesses before `phone_number` back to their step; for a business whose plan in force includes no number (Free, a lapsed subscription, or a promo plan without one) the number stages count as `plan` on a deployment with a plan step. A search works only from the number step on (`numberMarketInTransaction`), never from the plan step, which now comes long before it. `OnboardingNumberSurface` reads `GET /api/phone-numbers?businessId=`, every second during a claim. A business that already has a number goes on to `/onboarding/attribution`. Otherwise `PhoneNumberChooser` loads `GET /api/onboarding/phone-numbers/suggestion`, searches with `POST /api/onboarding/phone-numbers/search`, claims with `POST /api/onboarding/phone-numbers/claim` and polls `GET /api/onboarding/phone-numbers/claim/[claimId]` for up to two minutes, then goes to `/onboarding/attribution` (`/settings/phone-number` once onboarding is complete). Skip calls `POST /api/onboarding/phone-numbers/skip`, which moves a business on `phone_number` to `attribution`, and goes there.

Related files: `apps/admin/src/components/onboarding-number-surface.tsx`, `apps/admin/src/components/phone-number-chooser.tsx`, `apps/admin/src/lib/onboarding-route.ts`, `packages/domain/src/server/phoneNumbers.ts`.

**`apps/admin/app/(onboarding)/onboarding/attribution/page.tsx`**

Step 8, or step 7 without a plan step, the last onboarding step: the owner says how they heard about the product. Submitting or skipping records the answer, credits a stored affiliate referral, and marks onboarding complete.

- `GET /onboarding/attribution`: `requireOnboardingStage` (`apps/admin/src/lib/onboarding-route.ts`) sends a signed-out visitor to `/login` and a business whose stage (`getActiveOnboardingState` in `packages/domain/src/server/onboarding.ts`) comes before `attribution` back to its step; finished businesses may return. `OnboardingAttributionSurface` offers 15 sources. Finish, or Skip with a null source, posts the source and the referral code saved at sign-up to `POST /api/onboarding/attribution?businessId=`. There `submitOnboardingAttribution` credits the referral while the stage is `attribution`, saves the source, sets the stage to `complete` and queues a check-in email for a day later. The surface then clears the saved code and goes to `/`.

Related files: `apps/admin/src/components/onboarding-attribution-surface.tsx`, `apps/admin/src/lib/onboarding-route.ts`, `packages/domain/src/server/onboarding.ts`, `apps/admin/app/api/onboarding/attribution/route.ts`.

**`apps/admin/app/(onboarding)/onboarding/industry/page.tsx`**

The last onboarding step in the attribution step's place where industry starter knowledge is on (fork PR #265, on `develop/r3`): the owner picks what kind of business it is, and the worker adds that industry's starter knowledge ([starter knowledge](../features/starter-knowledge.md#pick-the-industry)).

- `GET /onboarding/industry`: Where `isStarterKnowledgeEnabled` is false it redirects to `/onboarding/attribution`. Otherwise `requireOnboardingStage` treats the path as the `attribution` stage, sending a signed-out visitor to `/login` and a business before it back to its step; `onboardingRoutes` gives it the attribution step's dot. The page reads `offeredStarterIndustryKeys` (`packages/domain/src/server/starterKnowledgeOffer.ts`), the industries the brand's `starterKnowledge` lists and the admin's `STARTER_KNOWLEDGE_INCLUDE` and `STARTER_KNOWLEDGE_EXCLUDE` leave, and hands them to `OnboardingIndustrySurface`, which shows them in `StarterIndustryGrid`, one grid of two cards to a row with each industry's name and a line on what it covers, strata property management first where every industry is offered, with no group headings, and the last card across the whole row when their number is odd (fork PR #271), then the **Add starter answers for this industry** box, ticked, on a card as wide as the two columns of cards. Since fork PR #271 the step has nothing else to answer: the attribution step's list, which it kept as optional, is gone. `onboardingRoutes` makes the step 768 pixels wide at most, and its title, its description, **Finish** and **Skip** keep the other steps' width. **Finish**, once an industry is picked, and **Skip** call `POST /api/onboarding/industry` with the stored referral code, then open the dashboard. It sends `web.onboarding.industry_selected` or `web.onboarding.industry_skipped`.

Related files: `apps/admin/src/components/onboarding-industry-surface.tsx`, `apps/admin/src/components/starter-industry-grid.tsx`, `apps/admin/src/components/replacement-onboarding-shell.tsx`, `apps/admin/src/lib/onboarding-route.ts`, `apps/admin/src/lib/onboarding-steps.ts`, `apps/admin/app/api/onboarding/industry/route.ts`, `packages/domain/src/server/starterKnowledgeOffer.ts`.

**`apps/admin/app/(onboarding)/onboarding/verify-phone/page.tsx`**

Leftover address from the removed personal phone verification step. It renders nothing and forwards the visitor to their current onboarding step, so old links keep working.

- `GET /onboarding/verify-phone`: Calls `requireOnboardingStage("/onboarding/verify-phone")` from `apps/admin/src/lib/onboarding-route.ts`. A signed-out visitor goes to `/login`. The path has no stage in the helper's route map, so every signed-in visitor is redirected to the step for their active business's stage (`resolveOnboardingRoute` in `packages/domain/src/server/onboarding.ts`), or to `/` once onboarding is complete. Businesses still stored on the old `verify_phone` or `verify_phone_code` stages count as `plan`, or as `website` on a deployment without a plan step. The page returns `null` and calls no API.

Related files: `apps/admin/src/lib/onboarding-route.ts`, `packages/domain/src/server/onboarding.ts`.

**`apps/admin/app/(onboarding)/onboarding/verify-phone/code/page.tsx`**

Leftover address from the removed phone verification code step. Like `/onboarding/verify-phone`, it renders nothing and forwards the visitor to their current onboarding step.

- `GET /onboarding/verify-phone/code`: Calls `requireOnboardingStage("/onboarding/verify-phone/code")` from `apps/admin/src/lib/onboarding-route.ts`. A signed-out visitor goes to `/login`. The path has no stage in the helper's route map, so every signed-in visitor is redirected to the step for their active business's stage (`resolveOnboardingRoute` in `packages/domain/src/server/onboarding.ts`), or to `/` once onboarding is complete. Businesses still stored on the old `verify_phone` or `verify_phone_code` stages count as `plan`, or as `website` on a deployment without a plan step. The page returns `null` and calls no API.

Related files: `apps/admin/src/lib/onboarding-route.ts`, `packages/domain/src/server/onboarding.ts`.

## 5. Sign-in, account and help pages

Public pages, each in four languages except the help pages. An address without a language, such as `https://demo.alloplace.com/login`, answers 308 and redirects to the language chosen by `?lng=`, then the language cookie, then the browser's Accept-Language. Adding `?lng=` to an address with a language redirects to that language and remembers it in a cookie. Pages that carry a token are never cached.

Help pages exist only in the languages that have help, English for now. A help address in another language answers 307 (`private, no-store`) to the English page, and one without a language answers 308 to English, whatever `?lng=`, the cookie or Accept-Language say. `?lng=` never changes a help page's language and is never remembered.

| Address | Page | Who | Docs today | Entry file |
|---|---|---|---|---|
| `https://demo.alloplace.com/{locale}/login` | Sign in. `?returnTo=` says where to go afterwards. | Public | `getting-started/account-setup.mdx` | `apps/admin/app/(public)/[locale]/login/page.tsx` |
| `https://demo.alloplace.com/{locale}/signup` | Create an account. Sign-up needs a Cloudflare Turnstile check (`TURNSTILE_SECRET_KEY`; only a local app skips it). `?returnTo=`; `?ref=` or `?via=` records an affiliate referral. | Public | `getting-started/account-setup.mdx`, `billing/affiliate-program.mdx` | `apps/admin/app/(public)/[locale]/signup/page.tsx` |
| `https://demo.alloplace.com/{locale}/forgot-password` | Get a reset code by email, then choose a new password with it | Public | `settings/account.mdx` | `apps/admin/app/(public)/[locale]/forgot-password/page.tsx` |
| `https://demo.alloplace.com/{locale}/reset-password` | Choose a new password from an emailed reset link (`?token=`). Since fork PR #105 turned the link reset off, every token gets the invalid-code message. | Public (with a reset token) | `settings/account.mdx` | `apps/admin/app/(public)/[locale]/reset-password/page.tsx` |
| `https://demo.alloplace.com/{locale}/reset-password/{token}` | The same, with the token in the path | Public (with a reset token) | `settings/account.mdx` | `apps/admin/app/(sensitive)/[locale]/reset-password/[token]/page.tsx` |
| `https://demo.alloplace.com/{locale}/verify-email` | Confirm your email with the code sent to it. With `?token=` (an emailed link) it forwards to `/api/auth/verify-email`. | Public | `quickstart.mdx` | `apps/admin/app/(sensitive)/[locale]/verify-email/page.tsx` |
| `https://demo.alloplace.com/{locale}/confirm-email-change` | Confirm a new sign-in email (`?token=` and `?email=`) | Public (with the emailed link) | `settings/account.mdx` | `apps/admin/app/(public)/[locale]/confirm-email-change/page.tsx` |
| `https://demo.alloplace.com/{locale}/accept-invite` | Join a business from an invitation (`?token=`) | Public; joining needs the invited, verified email signed in | `settings/team.mdx` | `apps/admin/app/(public)/[locale]/accept-invite/page.tsx` |
| `https://demo.alloplace.com/{locale}/cancel-account` | Confirm canceling your account from the emailed link (`?token=`), since fork PR #102 | Public; canceling needs the owner who asked, signed in, and their password | None yet | `apps/admin/app/(public)/[locale]/cancel-account/page.tsx` |
| `https://demo.alloplace.com/{locale}/demo` | A prospect demo: try a receptionist built from a business's website. The token travels after `#prospect_demo_token=`, so it never reaches the server log. | Public (with a demo token) | None yet | `apps/admin/app/(public)/[locale]/demo/page.tsx` |
| `https://demo.alloplace.com/{locale}/demo/{token}` | Old demo link; moves the token after `#` and opens `/{locale}/demo` | Public (with a demo token) | None yet | `apps/admin/app/(sensitive)/[locale]/demo/[token]/page.tsx` |
| `https://demo.alloplace.com/{locale}/claim-demo` | Turn a prospect demo into your own business | Public page; claiming needs sign-in | None yet | `apps/admin/app/(public)/[locale]/claim-demo/page.tsx` |
| `https://demo.alloplace.com/{locale}/oauth/consent` | Connect an AI assistant (MCP client): pick the business and the permissions it gets | Signed in; approving needs Admin+ of the chosen business | `ai/mcp.mdx`, `ai/connect-claude.mdx` | `apps/admin/app/(sensitive)/[locale]/oauth/consent/page.tsx` |
| `https://demo.alloplace.com/{locale}/help` | The help center: every screen's help page, by section. Help is in English only so far: `/fr/help`, `/es/help` and `/sr/help` answer 307 to `/en/help`. | Public | None yet | `apps/admin/app/(help)/[locale]/help/page.tsx` |
| `https://demo.alloplace.com/{locale}/help/{screen}` | One screen's help page, such as `/en/help/rules`, which the question mark at the top right of each screen also opens in a panel. An unknown `{screen}` answers 404. | Public | None yet | `apps/admin/app/(help)/[locale]/help/[screen]/page.tsx` |
| `https://demo.alloplace.com/{locale}/help.md` | `GET`: every help page in one Markdown file (`text/markdown`), for AI assistants and knowledge bases | Public | None yet | `apps/admin/app/(help)/[locale]/help.md/route.ts` |

`/{locale}/oauth/consent` is the one page here with no language-free address: `/oauth/consent` is a redirect route instead (section 10).

### Entry files

The three layouts come first: `(public)` for pages that are the same for everyone, `(sensitive)` for pages that carry a token, `(help)` for the help center. Then each page in the order of the table.

**`apps/admin/app/(public)/[locale]/layout.tsx`**

Root layout of the `(public)` route group: the language-prefixed login, sign-up, password, email-change, invitation and demo pages, prerendered at build time for each interface language so shared caches can serve them.

- The pages under `/{locale}` that are the same for everyone: Static only (`dynamic = "error"`): `generateStaticParams` builds `en`, `fr`, `es` and `sr`, `dynamicParams = false` returns 404 for other values, and an unsupported `locale` also gets `notFound()`. Metadata and branding come from `buildTimeBrandingSnapshot()` (`apps/admin/src/lib/branding.ts`), the build's brand file; when none matched, `BrandingProvider` asks `GET /api/branding` in the browser. It renders `RootDocument` with the path locale and the public namespaces (`common`, `auth`, `onboarding`, `demos`, `widget`). Its pages read tokens and the session in the browser. The proxy lets shared caches keep these pages (`s-maxage=300`) unless the address carries a token.

Related files: `apps/admin/src/app/root-document.tsx`, `apps/admin/src/lib/branding.ts`, `apps/admin/src/components/branding-provider.tsx`, `apps/admin/proxy.ts`.

**`apps/admin/app/(sensitive)/[locale]/layout.tsx`**

Root layout of the `(sensitive)` route group: language-prefixed pages that must read the request (a token, a signed query or the session), so they render per request with the deployment's current name and logo.

- The pages under `/{locale}` that carry a token: Rendered per request (`force-dynamic`). It reuses the public layout's `generateStaticParams` (`en`, `fr`, `es`, `sr`) with `dynamicParams = false`, so other locales get 404, and calls `notFound()` for an unsupported `locale` as well. It renders `RootDocument` (`apps/admin/src/app/root-document.tsx`) with the path locale, the public translation namespaces (`common`, `auth`, `onboarding`, `demos`, `widget`) and no build-time branding, so `loadBranding` runs per request; metadata comes from `generateBrandingMetadata`. Its pages are `/[locale]/oauth/consent`, `/[locale]/reset-password/[token]`, `/[locale]/demo/[token]` and `/[locale]/verify-email`.

Related files: `apps/admin/src/app/root-document.tsx`, `apps/admin/app/(public)/[locale]/layout.tsx`, `apps/admin/src/lib/branding.ts`, `apps/admin/src/lib/route-namespaces.ts`.

**`apps/admin/app/(help)/[locale]/layout.tsx`**

Root layout of the `(help)` route group: the help center, prerendered for each language that has help ([help pages](../features/help-pages.md)). It has a route group of its own because a language without help would otherwise leave the whole help route with no page built.

- The help pages under `/{locale}`: Static only (`dynamic = "error"`): `generateStaticParams` builds the help languages (`HELP_LOCALES` in `apps/admin/src/lib/help/locales.ts`, `en` for now), `dynamicParams = false` returns 404 for other values, and a language without help also gets `notFound()`. Metadata and branding come from `buildTimeBrandingSnapshot()`, as in the `(public)` layout. It renders `RootDocument` with the path locale and only the `common` namespace (`routeNamespaces("/help")`), since the pages carry their own words. Reading a help page never saves or changes the reader's interface language (`LocaleProvider` skips help addresses, and the proxy sets no language cookie for them). The proxy sends help addresses in other languages to English and lets shared caches keep the pages (`s-maxage=300`).

Related files: `apps/admin/src/lib/help/locales.ts`, `apps/admin/src/app/root-document.tsx`, `apps/admin/src/components/replacement-locale-provider.tsx`, `apps/admin/proxy.ts`.

**`apps/admin/app/(public)/[locale]/login/page.tsx`**

Email and password sign-in for operators. It also finishes email verification for an unverified account and sends the person back to a safe `returnTo`, which the invitation, demo-claim and MCP OAuth flows set.

- `GET /{locale}/login`: Prerendered. `GuestAuthCard` (`apps/admin/src/components/guest-auth-card.tsx`) calls `GET /api/auth/get-session` (10-second timeout); a signed-in visitor goes to `returnTo` if `getSafeReturnTo` accepts it, else `/` (also when it points at login or signup). `AuthCard` posts `{ email, password }` to Better Auth's `POST /api/auth/sign-in/email`. An `EMAIL_NOT_VERIFIED` answer opens the code form: `POST /api/auth/email-otp/verify-email`, then sign-in again; resending uses `POST /api/auth/email-otp/send-verification-otp`, with Turnstile after `CHALLENGE_FAILED`. Success records `web.auth.login_succeeded` and loads `returnTo` (same-origin path) or `/`. Links to sign-up keep `returnTo`.

Related files: `apps/admin/src/components/guest-auth-card.tsx`, `apps/admin/src/components/auth-card.tsx`, `apps/admin/src/components/auth-shell.tsx`, `apps/admin/src/lib/auth-return-to.ts`, `apps/admin/src/lib/oauth-pages.ts`.

**`apps/admin/app/(public)/[locale]/signup/page.tsx`**

Account creation, step 1 of onboarding: email and password sign-up behind Cloudflare Turnstile when configured, email verification with a six-digit code, then sign-in. It also records affiliate referral links and honors `returnTo`.

- `GET /{locale}/signup`: Prerendered. `GuestAuthCard` first calls `GET /api/auth/get-session` and sends a signed-in visitor to the safe `returnTo` or `/`. `AuthCard` (`apps/admin/src/components/auth-card.tsx`) stores a `?ref=` or `?via=` referral code and reports it to `POST /api/affiliate/click`. Submit waits for a Turnstile token when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set, then calls `POST /api/auth/sign-up/email` (the sign-up hook in `apps/admin/src/lib/auth.ts` verifies the token). A null `token` in the answer opens the code form: `POST /api/auth/email-otp/verify-email`, then `POST /api/auth/sign-in/email`; resending uses the app's `POST /api/auth/email-otp/send-verification-otp`, with Turnstile after a `CHALLENGE_FAILED`. Success goes to `returnTo` (same-origin local paths only) or `/`.

Related files: `apps/admin/src/components/guest-auth-card.tsx`, `apps/admin/src/components/auth-card.tsx`, `apps/admin/src/components/auth-shell.tsx`, `apps/admin/app/api/auth/email-otp/send-verification-otp/route.ts`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/(public)/[locale]/forgot-password/page.tsx`**

Password recovery by emailed code, the current reset flow: the person asks for a code, enters it with a new password, and is signed in.

- `GET /{locale}/forgot-password`: Prerendered; the page file is itself a client component and renders `ForgotPasswordForm` in two steps. Request posts the lowercased email to Better Auth's `POST /api/auth/email-otp/request-password-reset`. Verify posts `{ email, otp, password }` to `POST /api/auth/email-otp/reset-password`; error codes map to invalid-password or invalid-code messages. After a reset it signs in with `POST /api/auth/sign-in/email` and replaces to `/`, or to the localized `/login` if that sign-in fails. It uses no Turnstile and ignores `returnTo`.

Related files: `apps/admin/src/components/forgot-password-form.tsx`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/(public)/[locale]/reset-password/page.tsx`**

Sets a new password from an older reset link that carries its token as `?token=`. Current resets use the emailed code on `/[locale]/forgot-password`. Since fork PR #105, Better Auth's `POST /api/auth/reset-password` is turned off and answers 404, so every token ends on the invalid-code message.

- `GET /{locale}/reset-password`: Prerendered; the page file is a client component that reads `token` from the query with `useSearchParams` inside `Suspense` and renders `PasswordResetForm`. Without a token the form shows the invalid-code message and disables submit. With one it checks the password with `meetsPasswordRequirements` and calls Better Auth's `POST /api/auth/reset-password` with `{ newPassword, token }`; success shows a confirmation, any refusal the invalid-code message. It links back to the localized `/login` and does not sign the user in. The proxy sends `Cache-Control: private, no-store` for `?token=` addresses.

Related files: `apps/admin/src/components/password-reset-form.tsx`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/(sensitive)/[locale]/reset-password/[token]/page.tsx`**

Sets a new password from an older reset link that carries its token in the path. Current resets use the emailed code on `/[locale]/forgot-password`; the component keeps this for links issued before that flow returned. Since fork PR #105, Better Auth's `POST /api/auth/reset-password` is turned off and answers 404, so every token ends on the invalid-code message.

- `GET /{locale}/reset-password/{token}`: Rendered per request. The page passes the `token` path segment to `PasswordResetForm` (`apps/admin/src/components/password-reset-form.tsx`). The form checks the new password with `meetsPasswordRequirements`, then calls Better Auth's `POST /api/auth/reset-password` with `{ newPassword, token }`. Success shows a confirmation; any refusal shows the invalid-code message. A link leads back to the localized `/login`; the page never signs the user in. The proxy sends `Cache-Control: private, no-store` for this address.

Related files: `apps/admin/src/components/password-reset-form.tsx`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/(sensitive)/[locale]/verify-email/page.tsx`**

Landing page for email verification links. With a token it hands the request to Better Auth's verification endpoint; without one it says the link is invalid.

- `GET /{locale}/verify-email`: Rendered per request. When `?token=` is present, the page redirects on the server to Better Auth's `GET /api/auth/verify-email` with the token and a `callbackURL`: the request's own `callbackURL` if `getSafeReturnTo` (`apps/admin/src/lib/auth-return-to.ts`) accepts it as a local path, else `/[locale]/login?verified=true`. Without a token it renders `VerifyEmailStatus`, a missing-token message with a link to the localized `/login`. The proxy sends `Cache-Control: private, no-store` when the address carries a token.

Related files: `apps/admin/src/components/verify-email-status.tsx`, `apps/admin/src/lib/auth-return-to.ts`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/(public)/[locale]/confirm-email-change/page.tsx`**

Confirms a new email address. `apps/admin/src/lib/auth.ts` points Better Auth's email-change verification link here with `token` and `email`, and the change completes only when the person presses Confirm.

- `GET /{locale}/confirm-email-change`: Prerendered; `ConfirmEmailChangeSurface` reads `token` and `email` from the query in the browser and checks the session with `GET /api/auth/get-session` (retried after a 429) only to choose the back link: `/settings/usage` when signed in, else the localized `/login`. Nothing is confirmed on load. Confirm calls Better Auth's `GET /api/auth/verify-email?token=`; an answer with `status` and `user.email` shows success with that address, anything else the invalid-link message. Without both parameters the button stays disabled. The proxy sends `Cache-Control: private, no-store` because of the token.

Related files: `apps/admin/src/components/confirm-email-change-surface.tsx`, `apps/admin/src/lib/public-auth-session.ts`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/(public)/[locale]/accept-invite/page.tsx`**

Lets an invited person join a business team from the emailed link: it previews the invitation, asks them to sign in or sign up, then accepts it.

- `GET /{locale}/accept-invite`: Prerendered. `AcceptInviteSurface` reads `?token=` in the browser, checks the session with `GET /api/auth/get-session` (retried after a 429), and previews the invitation with `GET /api/team/accept?token=` (business name, email, expiry and status). Signed-out visitors get login and sign-up links whose `returnTo` is this page with its token. Signed in, Accept calls `POST /api/team/accept` with `{ token }`. A 403 (wrong or unverified account) shows a message and a Switch account button that signs out with `POST /api/auth/sign-out` and opens the login link. A 409 `business_limit` says the account owns the most businesses it may, reading `GET /api/businesses` to say, when `businessLimit.upgrade` is true, that a higher plan on one of its businesses would let it take the link. Success shows toasts, including handover notes about turned-off webhooks and calendars, and replaces to `/settings/team`.

Related files: `apps/admin/src/components/accept-invite-surface.tsx`, `apps/admin/app/api/team/accept/route.ts`, `apps/admin/src/lib/auth-return-to.ts`.

**`apps/admin/app/(public)/[locale]/cancel-account/page.tsx`**

Since fork PR #102. Where the email an owner gets after asking to cancel their account leads: it asks them to sign in as that owner, then for their password, and cancels the business.

- `GET /{locale}/cancel-account`: Prerendered. `CancelAccountSurface` reads `?token=` in the browser, checks the session with `GET /api/auth/get-session` (retried after a 429), and previews the link with `GET /api/businesses/cancellation?token=` (business name, the address the link went to, its expiry and its state: `pending`, `expired`, `replaced` or `canceled`). Without a token, or for one that matches nothing, it says the link isn't valid. Signed out, a pending link shows a sign-in link whose `returnTo` is this page with its token. Signed in, it lists what canceling does and asks for the password; **Cancel account** calls `POST /api/businesses/cancellation/confirm` with `{ token, password }`. A refusal's `code` picks the message, `invalid_password` clears the password, and `wrong_account` shows a button that signs out with `POST /api/auth/sign-out` and opens the sign-in link. Success says the account is canceled, and **Start a new business** replaces to `/`, which starts onboarding.

Related files: `apps/admin/src/components/cancel-account-surface.tsx`, `apps/admin/app/api/businesses/cancellation/route.ts`, `apps/admin/app/api/businesses/cancellation/confirm/route.ts`.

**`apps/admin/app/(public)/[locale]/demo/page.tsx`**

Public page where a prospect talks in the browser to the AI receptionist of a demo business an operator set up for them, then claims it by signing up. The demo token travels in the address fragment.

- `GET /{locale}/demo`: Prerendered, with `noindex` and `no-referrer` metadata. `DemoSurface` (`apps/admin/src/components/demo-surface.tsx`) reads `prospect_demo_token` from the fragment (none: invalid state), switches to the light theme, and polls `POST /api/demo/preview` every 1.5 seconds while `preparing`. An `active` demo shows suggested prompts and `DemoVoiceClient`, which starts a WebRTC call with `POST /api/voice/live/session` carrying `prospectDemoToken`. The claim button saves the token in `sessionStorage` and links to `/[locale]/signup?returnTo=/[locale]/claim-demo`. Other states (`preparing`, `claimed`, `revoked`, `expired`, `invalid`) show a message. Text follows the demo's `locale`.

Related files: `apps/admin/src/components/demo-surface.tsx`, `apps/admin/src/components/demo-voice-client.tsx`, `packages/domain/src/server/demos.ts`, `apps/admin/app/api/demo/preview/route.ts`.

**`apps/admin/app/(sensitive)/[locale]/demo/[token]/page.tsx`**

Compatibility address for prospect demo links that carry the token in the path. It moves the token into the address fragment and opens the demo page, so the token is not sent to the server again.

- `GET /{locale}/demo/{token}`: Rendered per request, with `robots: noindex, nofollow` and `referrer: no-referrer` metadata. `DemoTokenCompatibilityRoute` (`apps/admin/src/components/demo-token-compatibility-route.tsx`) reads `locale` and `token` from the route and calls `window.location.replace` with `secureDemoRedirect` (`apps/admin/src/lib/demo-token.ts`), which builds `/[locale]/demo#prospect_demo_token=<token>`; replacing also drops the token address from history. It calls no API. The proxy sends `Cache-Control: private, no-store` for this address.

Related files: `apps/admin/src/components/demo-token-compatibility-route.tsx`, `apps/admin/src/lib/demo-token.ts`, `apps/admin/src/components/demo-surface.tsx`.

**`apps/admin/app/(public)/[locale]/claim-demo/page.tsx`**

Turns a prospect demo into the signed-in user's own workspace, then starts onboarding at the business step. The demo page's claim button reaches it through sign-up.

- `GET /{locale}/claim-demo`: Prerendered, with `noindex` and `no-referrer` metadata. `ClaimDemoSurface` takes the token from `#prospect_demo_token`, `?token=` or `sessionStorage`, keeps it in `sessionStorage` and strips it from the address. It polls `POST /api/demo/preview` every 1.5 seconds while the demo is `preparing`. For an `active` or `claimed` demo it calls `POST /api/demo/claim` once: 401 replaces to the localized login with `returnTo=/[locale]/claim-demo`; success clears the stored token and replaces to `/onboarding/business` (`claimProspectDemo` makes the user owner, sets the stage to `create_business` and makes it the active business). Other states, or another user's claim, show an unavailable message; a 409 `business_limit` says the account owns the most businesses it may, or, reading `GET /api/businesses` and finding `businessLimit.upgrade`, that a higher plan on one of its businesses would let it claim the demo, keeps the stored token and offers Retry; other errors offer Retry.

Related files: `apps/admin/src/components/claim-demo-surface.tsx`, `packages/domain/src/server/demos.ts`, `apps/admin/app/api/demo/claim/route.ts`.

**`apps/admin/app/(sensitive)/[locale]/oauth/consent/page.tsx`**

Consent screen for MCP clients authorizing through Better Auth's OAuth provider: the signed-in user picks the business the app may use and which requested permissions it gets, or denies. Better Auth's consent hop `/oauth/consent` redirects here in the person's language.

- `GET /{locale}/oauth/consent`: The page needs `client_id` and Better Auth's `sig` in the query, else it shows an invalid-request screen. A signed-out visitor goes to `/oauth/sign-in` with the same query, which redirects to the localized login with `returnTo` set to the original `/api/auth/oauth2/authorize` request. It loads the client name through Better Auth's `getOAuthClientPublic` (failure: invalid), the businesses where the user is business_admin or business_owner (`listGrantableBusinesses`) and the requested grantable scopes. `OAuthConsentSurface` posts the choice, business and scopes to `POST /api/oauth/consent` and follows the returned `url`; with no grantable business only Deny is offered.

Related files: `apps/admin/src/components/oauth-consent-surface.tsx`, `apps/admin/src/lib/oauth-pages.ts`, `packages/domain/src/server/oauth/grants.ts`, `apps/admin/app/api/oauth/consent/route.ts`.

**`apps/admin/app/(help)/[locale]/help/page.tsx`**

The help center's index: every help page by section, with a link to the Markdown file.

- `GET /{locale}/help`: Prerendered. `HelpPageShell` and `HelpIndexView` render the sections and pages from the article registry (`apps/admin/src/lib/help/registry.ts`); title and description come from the language's help words. It calls no API.

Related files: `apps/admin/src/components/help/help-page-shell.tsx`, `apps/admin/src/components/help/help-index-view.tsx`, `apps/admin/src/lib/help/registry.ts`.

**`apps/admin/app/(help)/[locale]/help/[screen]/page.tsx`**

One screen's help page: what the screen is for, what it shows, its fields, how to do the common jobs, notes, troubleshooting and related help. The question mark at the top right of each screen opens the same article in a panel (`apps/admin/src/components/screen-help-button.tsx`).

- `GET /{locale}/help/{screen}`: Prerendered for every article of each help language; `dynamicParams = false`, so an unknown `{screen}` answers 404. Title, description and keywords come from the article. `HelpArticleView` renders it inside `HelpPageShell`. It calls no API.

Related files: `apps/admin/src/components/help/help-article-view.tsx`, `apps/admin/src/components/help/help-article-body.tsx`, `apps/admin/src/lib/help/articles/en/`, `apps/admin/src/lib/help/validate.ts`.

**`apps/admin/app/(help)/[locale]/help.md/route.ts`**

Every help page in one Markdown file, for AI assistants and knowledge bases.

- `GET /{locale}/help.md`: Built once per help language (`force-static`). Answers `helpMarkdown(locale)` as `text/markdown; charset=utf-8`, with each page's own address; another language answers 404 here, though the proxy sends it to English first. The proxy's public cache headers apply.

Related files: `apps/admin/src/lib/help/markdown.ts`, `apps/admin/src/lib/help/registry.ts`.

## 6. Public business page and website widget

| Method | Address | What it is | Who | Docs today | Entry file |
|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/profile/{slug}` | The business's public page: name, hours, services, call and chat buttons, or since fork PR #279 (on `develop/r3`) a Talk button in place of the chat. A published page is public. An unpublished one shows only to signed-in members of the business, as a preview; anyone else gets 404. Slugs are at most 120 characters. With several receptionists (fork PR #129), the default one answers it and a **You're talking to** dropdown lists the others the business chose. | Public | `settings/public-profile.mdx` | `apps/admin/app/(profile)/profile/[slug]/page.tsx` |
| GET | `https://demo.alloplace.com/profile/{slug}/{handle}` | A receptionist's page (fork PR #129): the business's page, answered by the receptionist whose page address is `{handle}`, listed or not. A paused or archived receptionist's handle, and the default one's, redirect to `/profile/{slug}`; an unknown handle gets 404. Since fork PR #273, on `develop/r3`, `?via={code}` names the QR sign that opened the page, for a survey's response. | Public, like the business page | None yet | `apps/admin/app/(profile)/profile/[slug]/[handle]/page.tsx` |
| GET | `https://demo.alloplace.com/q/{code}` | A QR link (fork PR #129): counts the scan and redirects (307, never cached) to the page of the link's receptionist, or to the business page when the link or its receptionist is paused or archived. A code that opens nothing, or any code while the business page isn't published, gets a 404 page and counts nothing. Since fork PR #273, on `develop/r3`, the address it opens ends with `?via={code}` when the link's receptionist runs a survey. Since fork PR #325, on `develop/locations`, an active external link redirects to its web address on another website after counting the scan. | Public | None yet | `apps/admin/app/q/[code]/route.ts` |
| HEAD | `https://demo.alloplace.com/q/{code}` | The same redirect without counting a scan, for link previews and checkers | Public | None yet | `apps/admin/app/q/[code]/route.ts` |
| GET | `https://demo.alloplace.com/embed.js` | The widget loader that goes on a website. `?key=<widget key>` adds the look saved in the dashboard (cached 60 s); without a key it is cached for 10 minutes. Since fork PR #282, on `develop/r3`, it sends an `ETag`, and a browser asking again for the loader it has gets 304 with no loader. With `&mode=talk`, or `data-mode="talk"` on its tag (fork PR #279, on `develop/r3`), it puts only the Talk button on the page; with `&layout=card`, or `data-layout="card"`, and `data-inline-target`, the call's card instead, from the start (fork PR #280). | Public | `settings/widget.mdx` | `apps/admin/app/embed.js/route.ts` |
| GET | `https://demo.alloplace.com/embed/embed.js` | The same loader as a static file, without the saved look | Public | `settings/widget.mdx` | `apps/admin/public/embed/embed.js` (built from `packages/embed`) |
| GET | `https://demo.alloplace.com/embed/{key}` | The chat window the loader opens in an iframe. `?color=` paints it before its settings load; `?locale=` sets its language. With `?mode=talk` (fork PR #279, on `develop/r3`) it is the Talk button and its call card instead, in a corner (`?position=`) or, with `?layout=inline`, in an element of the page, or with `?layout=card` (fork PR #280) the call's card in that element from the start. | Public (the key must be active) | `settings/widget.mdx` | `apps/admin/app/(app)/embed/[key]/page.tsx` |

### Entry files for the pages and the loader

**`apps/admin/app/(profile)/layout.tsx`**

Root layout of the `(profile)` route group, whose pages are a business's public page at `/profile/[slug]` and, since fork PR #129, its receptionists' pages at `/profile/[slug]/[handle]`. It gives those server-rendered pages a bare document, without the dashboard's providers, translations or analytics.

- `/profile/{slug}` and `/profile/{slug}/{handle}`: Public. It renders per request (`force-dynamic`). It reads the locale the proxy negotiated with `localeFromRequestHeaders` (`apps/admin/src/lib/locale-request.ts`), sets it as the document's `lang` through `localeTag`, and renders the page in a plain `body` with the global stylesheet. It loads no data, calls no API and writes nothing.

Related files: `apps/admin/src/lib/locale-request.ts`, `apps/admin/src/lib/locale.ts`.

**`apps/admin/app/(profile)/profile/[slug]/page.tsx`**

The public page visitors and search engines reach at `/profile/<slug>`: a business's name, open status, hours, services, contact details, map and, when set up, its website chat inline. Members of the business also see an unpublished page as a preview.

- `GET /profile/{slug}`: Public. Since fork PR #129 the page calls `renderProfileRoute(slug, null)` and its metadata `profileRouteMetadata` (`apps/admin/src/components/public-profile/profile-route.tsx`), which the receptionist pages share. `loadProfilePage` (memoized with React `cache`, shared with the metadata) rejects slugs over 120 characters and calls `getPublicProfilePage` (`packages/domain/src/server/publicProfiles.ts`) as the worker. A published page resolves through `app.resolve_public_profile`; an unpublished one shows only to a signed-in active member (`getSession`) as a preview, kept out of search results. Otherwise it calls `notFound()`. `ProfilePage` (`apps/admin/src/components/public-profile/profile-page.tsx`) renders it, answered by the default receptionist; with more than one listed, `ReceptionistPicker` shows **You're talking to** under the business's name, with a link to each other listed receptionist's page and, from 8, a search box. With an active widget key, a published page loads `/embed.js?key=<key>` into its chat panel, which then uses the widget API, with `data-receptionist-token`, a token signed by `createReceptionistPageToken` (`apps/admin/src/lib/widget-keys.ts`) naming the page's receptionist for 30 days; a token that can't be signed logs `public_profile.receptionist_token_failed` and leaves the chat to the key's receptionist. Since fork PR #279, on `develop/r3`, a page whose `widgetMode` is `talk` shows the Talk button's call card instead of the chat panel: it loads `/embed.js?key=<key>&mode=talk&layout=card` with `data-layout="card"`, `data-inline-target="#profile-talk"` and the same token, and the card's outline holds the place until the card is ready (fork PR #280; before, a **Talk to** panel held only the button); an unpublished page's preview shows the outline with a note. Without a key, a business with a phone number shows a call panel. Nothing is written.

Related files: `packages/domain/src/server/publicProfiles.ts`, `apps/admin/src/components/public-profile/profile-route.tsx`, `apps/admin/src/components/public-profile/profile-page.tsx`, `apps/admin/src/components/public-profile/receptionist-picker.tsx`, `apps/admin/src/lib/public-profile-page.ts`, `packages/embed/src/index.ts`.

**`apps/admin/app/(profile)/profile/[slug]/not-found.tsx`**

What `/profile/<slug>` shows when the page finds no profile the visitor may see, such as an unknown slug or a page that isn't published (unless a signed-in member previews it). It shows a short translated message and the deployment's brand.

- `/profile/{slug}` when there is no page to show: Public. Next.js renders it when `page.tsx` calls `notFound()`. It reads the negotiated locale (`localeFromRequestHeaders`) and the deployment's branding (`loadBranding`), then shows the `profile` namespace's `notFound.title` and `notFound.body` through `serverTranslator`, above a footer linking the brand logo and name to `brandLinks().siteUrl`. It reads no business data and writes nothing. For this case the page's `generateMetadata` sets the not-found title and keeps the page out of search results.

Related files: `apps/admin/src/lib/server-translation.ts`, `apps/admin/src/lib/branding.ts`, `apps/admin/app/(profile)/profile/[slug]/page.tsx`.

**`apps/admin/app/(profile)/profile/[slug]/[handle]/page.tsx`**

A receptionist's own page (fork PR #129): the business's page at `/profile/<slug>/<handle>`, answered by that receptionist, which QR links and the business page's dropdown open.

- `GET /profile/{slug}/{handle}`: Public, under the same rules as the business page: published, or a preview for a signed-in member. It calls `renderProfileRoute(slug, handle)` and `profileRouteMetadata(slug, handle)` (`apps/admin/src/components/public-profile/profile-route.tsx`). A handle that isn't a receptionist handle's shape, or that no receptionist of the business has, calls `notFound()`; a paused or archived receptionist's, or the default one's, redirects to `/profile/{slug}` (`getPublicProfilePage` answers `businessPage`). Otherwise `ProfilePage` renders the business page with `receptionistPage`: the receptionist's name in the title and the description, and the chat's token naming it. An unlisted receptionist's page, a preview, and every page of a deployment that isn't indexed stay out of search results. Since fork PR #273, on `develop/r3`, the page reads `?via=<code>`, the code of the QR sign that opened it ([surveys](../features/surveys.md#know-which-qr-sign-a-response-came-from)): on a published page with a chat, `pageSign` looks the code up with `followEntryLink` without counting a scan, and when it is a link of this business that opens this page's receptionist, the chat's token names the link too and the page's language links keep the code. Any other code is left out, and a lookup that fails is logged as `public_profile.entry_link_failed` while the page is shown all the same. Nothing is written. On `develop/locations` since fork PR #316, where receptionists are listings, a paused or archived listing's handle redirects to `/profile/{slug}?from=<handle>`, and the business page reads `?from=` (`inactiveReceptionistByHandle`, newest by that handle) and `?via=`, so its chat's token names the inactive listing someone came from and the chat says that listing isn't taking questions ([listings](../features/receptionists.md#make-each-receptionist-a-listing)); a listing's page shows its own location or none.

Related files: `apps/admin/src/components/public-profile/profile-route.tsx`, `packages/domain/src/server/publicProfiles.ts`, `apps/admin/src/lib/public-profile-page.ts`.

**`apps/admin/app/q/[code]/route.ts`**

A printed sign's QR link (fork PR #129): a short address that counts the scan and opens the page of the receptionist the link names. Links are made on the QR code page ([use QR links](../features/receptionists.md#use-qr-links)).

- `GET /q/{code}`: Public; Node runtime, rendered per request. `followEntryLink` (`packages/domain/src/server/entryLinks.ts`) runs as the worker: `app.resolve_entry_link` finds the code, and the scan is added to `entry_link_daily_scans` for the link and the UTC day, with nothing about the visitor. It answers 307 to a relative address, `/profile/<slug>/<handle>` for the link's receptionist or `/profile/<slug>` for the default one, a paused link or a paused or archived receptionist, keeping a two-letter `?lng=`, with `cache-control: private, no-store`, since a link can be pointed elsewhere at any time, and `referrer-policy: no-referrer`, which the proxy and `next.config.ts` send for `/q/<code>` (`entryLinkSecurityHeaders` in `apps/admin/security-headers.ts`), since their security headers replace a route's own. A code that opens nothing answers 404 with a small HTML page, "This QR code doesn't open a page", in the visitor's language (the `profile` namespace's `entryLink.notFound`). So does every code while the business page isn't published (`business_public_profiles.published`, which `app.resolve_public_profile` needs too), and the scan isn't counted. A failure answers 503 with `retry-after: 5` and is reported as `entry_link.follow`. Since fork PR #273, on `develop/r3`, the address also gets `via=<code>`, the link's code as it is stored, after `lng` when both are there, when the receptionist the link opens runs a survey now (`receptionistRunsSurveyInTransaction` in `packages/domain/src/server/surveys/surveySnapshot.ts`), so a response to the survey can name the sign ([surveys](../features/surveys.md#know-which-qr-sign-a-response-came-from)). The default receptionist never runs one, so every address that opens it is as before.
- On `develop/locations` since fork PR #316, where receptionists are listings, a scan of a link whose listing is paused or archived, the link paused too or not, opens the business page with `via=<code>`, which the page signs, so the default listing's chat names the listing the sign was for ([listings](../features/receptionists.md#make-each-receptionist-a-listing)).
- On `develop/locations` since fork PR #325, an external link (`entry_links.external_url`, migration `0184`) names no receptionist: `followEntryLink` counts its scan in the same transaction and, while it's active, answers `{ kind: "external", url }`, and the route redirects (307) to that absolute address as it was saved, with nothing added (no `lng`, no `via`), with `cache-control: private, no-store` and `referrer-policy: no-referrer`. A paused one opens the business page, as `app.resolve_entry_link` gives the default receptionist for a link that names none, and while the business page isn't published it answers 404 and counts nothing, like every link ([point a code at another website](../features/public-profile-and-qr.md#point-a-code-at-another-website)).
- `HEAD /q/{code}`: The same, without counting the scan, so a link preview or a checker isn't a scan.

Related files: `packages/domain/src/server/entryLinks.ts`, `packages/db/migrations/0140_entry_links.sql`, `apps/admin/src/lib/server-translation.ts`.

**`apps/admin/app/(app)/layout.tsx`**

Root layout of the `(app)` route group, whose only page is the website widget's chat at `/embed/[key]`, which is also the Talk button's frame. It gives the chat iframe a light document: translations, without the saved language preference or product analytics. Since fork PR #282, on `develop/r3`, it also leaves out the query client, the toasts, the theme and the branding provider, which only the chat's query client comes back from, and uses the widget's own stylesheet, `app/widget.css`, instead of the dashboard's.

- `/embed/{key}`: Public. It renders per request (`force-dynamic`). It reads the locale the proxy negotiated (under `/embed/` the proxy takes it from `?locale=`) and the pathname header, then renders `WidgetDocument` (`apps/admin/src/app/widget-document.tsx`): `<html lang class="widget-document">` around `WidgetProviders` (`apps/admin/src/app/widget-providers.tsx`) with the deployment's name from `loadBranding`, i18next and the route's translation namespaces from `routeNamespaces` (`common` and `widget` for `/embed/`), which `RouteTranslations` loads (`apps/admin/src/app/route-translations.tsx`). Before fork PR #282 it was `BaseProviders`, with React Query, the branding, the theme and the toasts. Its `generateMetadata` is `generateBrandingMetadata`: the deployment's name and logo. It loads no business data and writes nothing.

Related files: `apps/admin/src/app/widget-document.tsx`, `apps/admin/src/app/widget-providers.tsx`, `apps/admin/src/app/route-translations.tsx`, `apps/admin/app/widget.css`, `apps/admin/src/lib/route-namespaces.ts`.

**`apps/admin/app/(app)/embed/[key]/page.tsx`**

The website widget's chat, which the loader (`/embed.js`) opens in an iframe on a customer's site or on a business's profile page. It holds the chat, the lead form and, when enabled, the voice call button. Since fork PR #279, on `develop/r3`, the Talk button's snippet opens it with `?mode=talk`, and it then holds only that button and its call.

- `GET /embed/{key}`: Public; the proxy's headers let any site frame it. It reads the `key` segment and a `?color=` hex value (the bubble's color), then renders `WidgetChatClient` (`apps/admin/src/components/widget/widget-chat-client.tsx`) with the decoded key; an empty key renders nothing. Since fork PR #281 it does so through `WidgetFrame` (`widget-frame.tsx`), which imports the chat's or the Talk button's client on demand, so the frame downloads only the one it shows. Since fork PR #282, on `develop/r3`, the chat comes as `WidgetChatFrame` (`widget-chat-frame.tsx`), with the query client it reads its settings through, and its header has an **X** (`WidgetChatClose` in `widget-chat-close.tsx`), shown once the loader's `panel` message says the panel can close; the **X**, or Escape, sends the loader a `close` message. The app's error page, in a frame, sends `widget-error`, and the loader brings the bubble back. The client waits for the loader's `session` message (token, parent origin, visitor ID), accepted only from the parent window at that origin, then calls `/api/widget/config`, `/api/widget/history`, `/api/widget/stream`, `/api/widget/chat` and `/api/widget/lead` with `Authorization: Bearer <token>` and `X-Widget-Parent-Origin`, and, when `voiceEnabled`, starts calls through `/api/voice/live/session`. Messages render through `renderSafeMarkdown`, which escapes HTML first (`WidgetMessageBody` in `widget-message-body.tsx`). On `develop/autoresponder`, the lines that end a receptionist's reply with a Markdown link to this origin's `/d/{token}` show as download cards that open in a new tab, and a link anywhere else stays a link (`splitPackageLinks` in `apps/admin/src/lib/widget-package-links.ts`; [share a link in a chat](../features/info-packages.md#share-a-link-in-a-chat)). Since fork PR #307, its call button (`VoiceButton` in `widget-chat-call.tsx`, with the call's captions) starts a call with `links: "chat"`, and the links such a call showed, read from `/api/voice/live/session/links`, show as the same cards under the call's captions ([show a link during a website call](../features/info-packages.md#show-a-link-during-a-website-call)). With `?mode=talk` (fork PR #279, on `develop/r3`) it renders `WidgetTalkClient` (`apps/admin/src/components/widget/widget-talk-client.tsx`) instead, with `?layout=` (`float`, `inline` or, since fork PR #280, `card`) and `?position=` (a bottom corner or the middle): the button, and once pressed a call card with the receptionist's orb, what's happening and **Hang up**, and since fork PR #281 no captions; with `card`, that card from the start, with **Talk to us**. It reports its size to the loader in `talk-layout` messages (`loading` while the card waits for its settings), asks it for a session with `talk-session` only when the visitor presses the button, or with `card` also as it loads, for the widget's name (`useTalkSession` in `widget-talk-session.ts`; 20 seconds before it gives up), then calls `/api/widget/config` and starts the call through `/api/voice/live/session` as the chat's call button does; it never calls the chat routes. Since fork PR #273, on `develop/r3`, a chat whose settings have `survey` shows a card that says what the survey is and the survey's opening before the visitor's first message, in place of the welcome and the greeting (`WidgetChatStart` in `apps/admin/src/components/widget/widget-chat-start.tsx`; [surveys](../features/surveys.md#know-what-the-widget-shows-before-a-survey-starts)).

Related files: `apps/admin/src/components/widget/widget-chat-client.tsx`, `packages/embed/src/index.ts`, `apps/admin/src/lib/widget-markdown.ts`, `packages/web-voice/src/useWebVoiceCall.ts`.

**`apps/admin/app/embed.js/route.ts`**

Serves the widget loader script that customers paste onto their sites and profile pages load. With `?key=`, it prepends the bubble color, position and chat language saved in the dashboard, so a change there reaches sites without a new snippet.

- `GET /embed.js`: Public. The proxy leaves caching to the route. It reads `public/embed/embed.js`, which the build copies from `packages/embed` with `scripts/copy-widget-embed.mjs`. For a `?key=` of up to 200 base64url characters, `loadWidgetAppearance` (`apps/admin/src/lib/widget-keys.ts`) resolves the active key by hash and reads its saved `color` and `position` plus the chat language (`localeOverride`, else the business default); the route prepends a line storing them in `window.__lobbyStackWidgetAppearance[key]`. A failed lookup serves the plain loader. The route ignores `mode=talk`, which the loader reads from its own address (fork PR #279, on `develop/r3`). Answers 200 JavaScript with `nosniff`, cached 60 seconds when keyed and longer otherwise; `next.config.ts` sends the same `Cache-Control`, and on a production server its value is the one that counts. Since fork PR #282, on `develop/r3`, the answer has a weak `ETag` from the script's SHA-256, and a request whose `If-None-Match` names it gets 304 with no body; a production server reads the file once. The saved look is read for every request, so a change reaches the next one. Without the file it serves a stub comment.

Related files: `packages/embed/src/index.ts`, `apps/admin/src/lib/widget-keys.ts`, `scripts/copy-widget-embed.mjs`.

**`apps/admin/public/embed/embed.js`**

The website widget's loader as a plain static file. It is a build output, not source: Vite compiles `packages/embed/src/index.ts` and `scripts/copy-widget-embed.mjs` copies `packages/embed/dist/embed.js` here (both `pnpm widget:embed:build` and `pnpm build` run it).

- `GET /embed/embed.js`: Next.js serves the file straight from `apps/admin/public/` with no route code, and `apps/admin/next.config.ts` marks it `Cache-Control: public, max-age=31536000, immutable`. The proxy runs on `/embed/` addresses too and sets `private, no-store`, which most likely wins (section 17). On a website, the script reads its own tag (`data-widget-key` or a `key` in its `src`, `data-position`, `data-color`, `data-locale`, `data-inline-target`, and since fork PR #129 `data-receptionist-token`, which a business or receptionist page sets and the script sends to `POST /api/widget/session` as `receptionistToken`), adds the chat bubble and an iframe that opens `/embed/{key}`, talks to that iframe with `postMessage`, and exposes `window.LobbyStack` with `open`, `close` and `toggle`. Since fork PR #279, on `develop/r3`, `data-mode="talk"` or `mode=talk` in its `src` runs `startTalkWidget` (`packages/embed/src/talk.ts`) instead: no bubble, and an iframe that opens `/embed/{key}?mode=talk` after the page has loaded, or in a `data-inline-target` element once it is near the screen, sized to what the frame reports; it asks for a session (`POST /api/widget/session`) only when the frame asks, as the visitor presses the button, and `window.LobbyStack`'s `open` starts a call (or shows the one under way), `close` ends it and `toggle` does whichever fits. `/embed.js` (`apps/admin/app/embed.js/route.ts`) serves this same file with the key's saved look added in front.

Related files: `packages/embed/src/index.ts`, `scripts/copy-widget-embed.mjs`, `apps/admin/next.config.ts`.

### Widget API

The chat window calls these. **Widget session** means `Authorization: Bearer <token from POST /api/widget/session>` plus `X-Widget-Parent-Origin: <the website's origin>`, which must match the website the session started on. Docs today: `settings/widget.mdx`.

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| OPTIONS | `https://demo.alloplace.com/api/widget/session` | Cross-site preflight for the call below | Public | `apps/admin/app/api/widget/session/route.ts` |
| POST | `https://demo.alloplace.com/api/widget/session` | Start a widget session: send `widgetKey` and `visitorId`, get a session token. The browser's Origin must be one of the key's allowed websites. Limited per business, key, visitor and IP. | Public (allowed websites only) | `apps/admin/app/api/widget/session/route.ts` |
| POST | `https://demo.alloplace.com/api/widget/session/verify` | Send Turnstile's token with the session, and get the same session back, signed as checked, which the chat route wants on a deployment with Turnstile's keys (fork PR #174) | Widget session | `apps/admin/app/api/widget/session/verify/route.ts` |
| GET | `https://demo.alloplace.com/api/widget/config` | The widget's settings, and whether its call button shows | Widget session | `apps/admin/app/api/widget/config/route.ts` |
| POST | `https://demo.alloplace.com/api/widget/chat` | Send the visitor's message and get the receptionist's reply. Answers 402 once the month's chat limit is reached, and since fork PR #174 429 once the business's daily limit is, and 403 for a session that didn't pass Turnstile's check. Since fork PR #309, on `develop/autoresponder`, a message holds up to 1,000 characters, and a longer one gets 400 `chat_message_too_long`. | Widget session (checked, with Turnstile's keys) | `apps/admin/app/api/widget/chat/route.ts` |
| GET | `https://demo.alloplace.com/api/widget/history` | The visitor's chat so far (`?chat=` keeps a chat that went quiet open) | Widget session | `apps/admin/app/api/widget/history/route.ts` |
| POST | `https://demo.alloplace.com/api/widget/lead` | Save the visitor's name, email or phone | Widget session | `apps/admin/app/api/widget/lead/route.ts` |
| GET | `https://demo.alloplace.com/api/widget/stream` | Live updates for the open chat (a team member's reply, a hand-off), as Server-Sent Events | Widget session | `apps/admin/app/api/widget/stream/route.ts` |

#### Entry files

**`apps/admin/app/api/widget/session/route.ts`**

Issues the website widget's session token. The loader script on a customer's site, or on a business's profile page, posts the widget key and visitor ID here and passes the token to the chat iframe, which sends it to the other widget routes.

- `POST /api/widget/session`: No login. `readJson` and `widgetSessionRequestSchema` (`widgetKey`, GUID `visitorId`; 400 `widget_session_input_invalid`); a request without an Origin header gets 403 `widget_origin_required`. `resolveWidgetAccess` (`apps/admin/src/lib/widget-access.ts`) hashes the key and resolves it with `app.resolve_business_by_widget_key`, which returns only active keys of active businesses (404 `widget_key_invalid`). The Origin must be one of the key's websites exactly (no implicit localhost or dashboard origin), or the deployment's own origin when the business's published profile page uses this key (403 `widget_origin_denied`). `enforceWidgetRateLimits` (`session`, plus 60 per minute per business; 429/503). `registerWidgetVisitor` upserts `widget_visitors` and `touchWidgetKeyLastUsed` sets `last_used_at`. Since fork PR #129 an optional `receptionistToken` (up to 2,048 characters, else 400) is checked by `receptionistFromPageToken` (`apps/admin/src/lib/widget-receptionist.ts`): signed for this business and key, unexpired, and naming one of the business's receptionists, else it is ignored and logged as `widget.receptionist_token_rejected`, or `widget.receptionist_token_archived` for an archived one. `createWidgetSessionToken` signs a one-hour HMAC-SHA256 token (`WIDGET_SESSION_SECRET`, else `BETTER_AUTH_SECRET`) holding key, business, visitor and origin, and the page's receptionist when the token named one. Since fork PR #273, on `develop/r3`, the page's token can also name the QR link whose sign opened the page, and the session's token then holds it with the receptionist, never without ([surveys](../features/surveys.md#know-which-qr-sign-a-response-came-from)). Answers 200 `{ token, expiresAt, expiresIn, visitorId }`, where `expiresIn` (fork PR #174) is the token's seconds left, by which the loader times its renewal; unexpected errors get 500 `widget_session_failed` with `errorId`.
- `OPTIONS /api/widget/session`: Answers 204 with CORS headers for any Origin: it echoes the Origin in `access-control-allow-origin` and allows `POST, OPTIONS` and `content-type`, with `cache-control: no-store`. POST responses carry the same headers, refusals included, so the loader on the customer's site can read the error `code` and show why the widget can't load.

Related files: `apps/admin/src/lib/widget-access.ts`, `apps/admin/src/lib/widget-keys.ts`, `apps/admin/src/lib/widget-policy.ts`, `packages/embed/src/index.ts`.

**`apps/admin/app/api/widget/session/verify/route.ts`**

The website chat's Turnstile check (fork PR #174, AUDIT-004). The chat window, on the deployment's own address, runs Turnstile as soon as the loader's session arrives and sends its token here; the chat route answers only the session this returns.

- `POST /api/widget/session/verify`: Widget session. Answers 404 `widget_challenge_off` when the deployment lacks a Turnstile key or `WIDGET_TURNSTILE` is `false` (`widgetChallengeRequired`, `apps/admin/src/lib/widget-challenge.ts`). `widgetSessionVerifyRequestSchema` wants `turnstileToken`, up to 2,048 characters (400 `widget_challenge_input_invalid`). `resolveWidgetSessionAccess` checks the session as the other widget routes do, and the bearer token is verified again (401 `widget_session_invalid`). `enforceWidgetRateLimits` (`verify`, with counts of its own; 429/503). `verifyTurnstile` (`apps/admin/src/lib/turnstile.ts`) asks Cloudflare, with the visitor's address only from `TRUSTED_CLIENT_IP_HEADER`: a token Cloudflare turned down answers 403 `widget_challenge_failed`, and Cloudflare out of reach, or answering 5xx, 429 or `internal-error`, 503 `widget_challenge_unavailable`; both log `widget.verify_refused`. It then signs a new session with exactly the old one's claims, the page's receptionist included and, on `develop/r3` since fork PR #273, the QR sign that opened the page, plus `verifiedAt`, and answers 200 `{ token, expiresAt, expiresIn, visitorId }` with `cache-control: no-store`. Anything else answers 500 `widget_challenge_error` with an `errorId`. Writes nothing.

Related files: `apps/admin/src/lib/widget-challenge.ts`, `apps/admin/src/lib/turnstile.ts`, `apps/admin/src/components/widget/widget-challenge.ts`.

**`apps/admin/app/api/widget/config/route.ts`**

Gives the widget iframe its settings once it has a session: the key's chat configuration, the business's name, language and greeting, plan allowances, and whether to show the call button.

- `GET /api/widget/config`: Widget session token: `resolveWidgetSessionAccess` (`apps/admin/src/lib/widget-access.ts`) verifies the Bearer token's HMAC signature and expiry (401 `widget_session_invalid`), requires `X-Widget-Parent-Origin` equal to the token's origin (403 `widget_origin_denied`), reloads the key (403 `widget_disabled` unless active) and re-checks the origin against its websites or the published profile page. `enforceWidgetRateLimits` (`config`, 429/503). It reads `getCachedReceptionistSnapshot` (since fork PR #129: the snapshot as the session's receptionist sees it, the page's, else the key's, or the default one when that one is paused or archived), `getWidgetChatAllowance` and `getWebVoiceBillingAllowance` in parallel and writes nothing. Answers 200 `{ key, business, config, billing, greeting, snapshotPresent, businessSlug, voiceEnabled, recordingNotice }`, plus `receptionist` (`id`, `name`, `isDefault`) when the snapshot has receptionists. The key's greeting is written for the receptionist the key names, the default one when it names none, so when another receptionist answers, such as on its own page, `config` leaves `greeting` out and `greeting` is that receptionist's; `voiceEnabled` needs `LIVE_PROTOTYPE_ENABLED`, `OPENAI_API_KEY` and minutes left (on `develop/r3` since fork PR #279; before it, and on the other branches, also a phone number), and `recordingNotice` (fork PR #84) is false only when the business turned off the notice after a call's greeting, which hides the line under the call button; on `develop/r3` since fork PR #273 it is always true for a receptionist that runs a survey. On that branch the answer also has `survey` for such a receptionist (`surveyChatCard` in `packages/shared/src/surveys/chat.ts`): `purpose`, `audience`, `minutes`, `questions` (how many) and `openings`, the survey's opening with the question whether to start in each of the four interface languages, and `keptMonths` (13), the months a response is kept, unless the deployment has turned content retention off ([how long a response is kept](../features/surveys.md#know-how-long-a-response-is-kept)). It never has a question, a closing or the survey's ids.

Related files: `apps/admin/src/lib/widget-access.ts`, `apps/admin/src/lib/widget-keys.ts`, `packages/domain/src/server/billing.ts`, `packages/domain/src/server/snapshotCache.ts`.

**`apps/admin/app/api/widget/chat/route.ts`**

The website chat's message endpoint. The widget iframe posts each visitor message here; the route saves it, alerts the team, and streams the receptionist's reply unless a team member has the chat.

- `POST /api/widget/chat`: Widget session token. `widgetChatRequestSchema.safeParse` (`visitorId`, `messageId`, `content`, optional `locale`), 400 `widget_chat_input_invalid` since fork PR #79; since fork PR #309, on `develop/autoresponder`, `content` holds up to 1,000 characters (`WIDGET_CHAT_MESSAGE_MAX_LENGTH` in `packages/shared/src/widget.ts`; 4,000 before), and a longer one gets 400 `chat_message_too_long` instead, before the session is checked; `resolveWidgetSessionAccess` (`apps/admin/src/lib/widget-access.ts`) checks the Bearer token and `X-Widget-Parent-Origin` (401/403); the visitor must match the token's (403 `widget_visitor_mismatch`); since fork PR #174, on a deployment with Turnstile's keys the session must carry `verifiedAt`, which only `POST /api/widget/session/verify` signs (403 `widget_challenge_required`, before anything is saved); `enforceWidgetRateLimits` (`chat`, 429/503). `loadWidgetReceptionist` (`apps/admin/src/lib/widget-receptionist.ts`) finds the receptionist the session answers as (fork PR #129), and `getOrCreateWidgetConversation` (`packages/domain/src/server/conversations.ts`) finds or opens the visitor's `web_chat` conversation with it, closing one idle for a day; a chat that belongs to another receptionist isn't continued unless the team has it; `returnQuietTeamChat` gives the AI back a chat the team left quiet for 10 minutes. `appendMessage` saves the message and `queueOperatorAlert` queues one `widgetChat` alert per chat per day. Only after that, when the AI is to answer, can it refuse: 503 `ai_provider_unavailable` without a model, 402 `chat_ai_limit_reached` when `reserveWidgetChatUsageInTransaction` refuses the conversation, and since fork PR #174 429 `chat_daily_limit_reached` when a new conversation would pass the business's daily limit (`WIDGET_CHAT_DAILY_PERCENT` of the month's or the pack's chats, at least 10; counted under an advisory lock), which also queues one `widgetChatLimit` alert per business per UTC day. Each refusal logs `widget.chat_refused` with its status and code. The 200 stream runs `createReceptionistAgent` over the last 20 messages, with the chat's receptionist's view of the snapshot (since fork PR #317, on `develop/locations`, its stored view, `getCachedReceptionistSnapshot`; `snapshotForReceptionist` before) and the team-request tool when live chat is on, saves the reply, logs `widget.chat_reply` and ends with `automationState` metadata; a team-held chat gets no reply. A reply that fails (an error from the model provider, which arrives through `onError`, or an empty reply) isn't saved: the stream ends with an `error` part whose `errorText` is JSON with `code` `chat_reply_failed` and an `errorId`, and `reportServerError` reports it (`widget.chat_reply`) with that ID and `describeAgentFailure`'s fields (`packages/agent-core/src/failure.ts`). Any other failure answers 500 `chat_failed` with an `errorId` and `x-error-id`. Each reply, and each failed one, leaves an AI debug trace (`recordAiTrace`); a trace that can't be saved never fails the chat. Since fork PR #273, on `develop/r3`, a chat whose receptionist runs a survey is the survey ([surveys](../features/surveys.md#know-how-a-website-chat-runs-a-survey)): before the agent is built, `openChatSurvey` (`apps/admin/src/lib/survey-response.ts`) opens the chat's row in `survey_responses`, naming the QR sign of the chat's session when it has one, or finds it with the answers saved so far, and the agent gets a note with the next question and the tools `saveSurveyAnswers` and `finishSurvey`, which write `survey_answers` and the response's status as the worker's role and log `survey.chat_saved` and `survey.chat_finished`. A chat someone had already replied in opens no response and is answered as before, and so is one whose response can't be opened, which is reported with the operation `survey.chat_open`. The write that opens a response which names a sign also looks for a burst of responses from that sign, and queues the team's alert for one ([surveys](../features/surveys.md#know-what-the-team-is-told-of-a-burst)). On `develop/autoresponder`, with `PACKAGES_ENABLED` on, the agent's info package hooks (`chatPackageHooks`) count a visitor's package emails against `allowInfoPackageRequest` and the links it shows against `allowInfoPackageLinkRequest` (`apps/admin/src/lib/widget-policy.ts`), and take each link `shareInfoPackageLink` shares; the route puts each under the reply as a Markdown line to `APP_BASE_URL`'s, or else the request's, `/d/{token}`, streams it and saves it with the reply, and gives the model a note in place of an earlier reply's link lines (`packageLinkLines` and `withoutPackageLinks` in `apps/admin/src/lib/widget-package-links.ts`; [share a link in a chat](../features/info-packages.md#share-a-link-in-a-chat)).

Related files: `apps/admin/src/lib/widget-access.ts`, `packages/domain/src/server/conversations.ts`, `packages/domain/src/server/widgetLiveChat.ts`, `packages/agent-core/src/agent.ts`, `packages/agent-core/src/failure.ts`.

**`apps/admin/app/api/widget/history/route.ts`**

Loads the visitor's current website chat into the widget iframe: its messages, who has the chat, and whether the visitor waits for a team member. The widget calls it on load and whenever a live update arrives.

- `GET /api/widget/history`: Widget session token: `resolveWidgetSessionAccess` (Bearer token plus matching `X-Widget-Parent-Origin`; 401/403), then `enforceWidgetRateLimits` (`history`, 429/503). A token whose visitor ID isn't a UUID gets `{ messages: [] }`. `findCurrentWidgetChat` (`packages/domain/src/server/conversations.ts`) looks up the visitor's open `web_chat` conversation with the session's receptionist (fork PR #129; `loadWidgetReceptionist`) without creating one; none, or one idle for a day that `?chat=` doesn't name, also gets an empty list. `loadWidgetChatView` (`packages/domain/src/server/widgetLiveChat.ts`) reads the newest 200 messages and who has the chat. Answers 200 `{ conversationId, idle, automationState, waitingForTeam, teamMemberName, messages }`; team replies carry `fromTeam` and the member's first name. Read-only.

Related files: `apps/admin/src/lib/widget-access.ts`, `packages/domain/src/server/conversations.ts`, `packages/domain/src/server/widgetLiveChat.ts`.

**`apps/admin/app/api/widget/lead/route.ts`**

Saves the details a visitor enters in the widget's lead form (name, email, phone), so the business gets a contact linked to that visitor and their chats.

- `POST /api/widget/lead`: `widgetLeadRequestSchema` validates the body (400 `invalid_email`, `invalid_phone` or `widget_lead_input_invalid`); `resolveWidgetSessionAccess` checks the widget session token (401/403); the visitor must match it (403 `widget_visitor_mismatch`); `enforceWidgetRateLimits` (`lead`, 429/503). A phone is normalized to E.164 in the country of the business's active number, then the browser language's (400 `invalid_phone`). `registerWidgetVisitor` (`packages/domain/src/server/conversations.ts`) gives a visitor without a contact the one matching that email or phone, left unchanged, or a new one (emitting `contact.created`), updates `widget_visitors`, and on a first link attaches the visitor's contact-less chats. Answers 200 `{ ok, contactId, visitorId }`.

Related files: `packages/domain/src/server/conversations.ts`, `apps/admin/src/lib/widget-access.ts`, `apps/admin/src/lib/phone.ts`.

**`apps/admin/app/api/widget/stream/route.ts`**

Live updates for an open website chat. The widget iframe keeps this server-sent event stream open so it reloads its history as soon as a team member writes or the chat changes hands.

- `GET /api/widget/stream`: Widget session token: `resolveWidgetSessionAccess` (401/403); a token without a UUID visitor gets 400 `widget_visitor_required`; `enforceWidgetRateLimits` (`stream`, 429/503). Without `REDIS_URL` or past 1,000 open streams per process: 503 `widget_stream_unavailable`. `findWidgetConversationId` needs an open `web_chat` conversation with the session's receptionist (404 `widget_conversation_not_found`). The 200 `text/event-stream` subscribes through `listenToBusinessRealtime` (`apps/admin/src/lib/realtime-hub.ts`) to the business's Redis channel and sends `ready`, then `message` for an outbound message not written by the AI in this chat and `conversation` for changes to it, with empty data. Keepalives go every 15 seconds; it closes after 10 minutes or when Redis drops. Since fork PR #174, the stream takes its place among the 1,000 before its first wait, so a burst of requests can't open more, and closes between 9 and 10 minutes, at random, so streams a deploy cut off together don't all reopen together; the widget reopens one that ended after 1 to 2 seconds, and on a 401 asks the loader for a new session.

Related files: `apps/admin/src/lib/realtime-hub.ts`, `apps/admin/src/lib/widget-access.ts`, `packages/domain/src/server/conversations.ts`.

### Info package email links

On `develop/autoresponder` ([info packages](../features/info-packages.md#links-and-unsubscribing)): the addresses a package email links to. Each token carries its own proof, an HMAC keyed from `ENCRYPTION_KEY` (`packages/domain/src/server/infoPackages/tokens.ts`), so they need no sign-in, and the [access gate](../features/access-gate.md#know-what-stays-open) leaves them open. They answer whether or not `PACKAGES_ENABLED` is on, so links already sent keep working. Each answers plain HTML from the route handler, never cached or indexed and sending no referrer (`packageLinkResponse` in `apps/admin/src/lib/package-link-pages.ts`, and `isPackageLinkPath` in `apps/admin/security-headers.ts` for the headers).

| Method | Address | What it is | Who | Docs today | Entry file |
|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/d/{token}` | A package email's download page, or a website chat's link's: the package's files and links while the link works, in the email's or the chat's language. 404 for a token that opens nothing, 410 once the link is turned off or past its date | Public, by its token | None yet | `apps/admin/app/d/[token]/route.ts` |
| GET | `https://demo.alloplace.com/d/{token}/{itemId}` | One file or link of it: answers 303 to a storage address that works for 5 minutes, or to the link's address, and counts a download once that address is made; 303 back to the page when the link no longer opens it | Public, by its token | None yet | `apps/admin/app/d/[token]/[itemId]/route.ts` |
| HEAD | `https://demo.alloplace.com/d/{token}/{itemId}` | The same answer without counting a download, for link checkers | Public, by its token | None yet | `apps/admin/app/d/[token]/[itemId]/route.ts` |
| GET | `https://demo.alloplace.com/u/{token}` | The unsubscribe page, in the visitor's language: whose emails it stops, with an **Unsubscribe** button, or that the address already stopped them | Public, by its token | None yet | `apps/admin/app/u/[token]/route.ts` |
| POST | `https://demo.alloplace.com/u/{token}` | Unsubscribe the address from the business's package emails, then 303 to the page | Public, by its token | None yet | `apps/admin/app/u/[token]/route.ts` |
| POST | `https://demo.alloplace.com/u/{token}/one-click` | A mail app's one-click unsubscribing (RFC 8058): unsubscribes and answers 200 | Public, by its token | None yet | `apps/admin/app/u/[token]/one-click/route.ts` |
| GET | `https://demo.alloplace.com/u/{token}/one-click` | 303 to the unsubscribe page, which asks first | Public | None yet | `apps/admin/app/u/[token]/one-click/route.ts` |

#### Entry files

**`apps/admin/app/d/[token]/route.ts`**

- `GET /d/[token]`: `openInfoPackageLink` (`packages/domain/src/server/infoPackages/links.ts`) checks the token's HMAC, then reads the email's delivery as the worker in the business the token names. A token that fails or names nothing answers 404 in the visitor's language; a link turned off, retired by a later version or past its date answers 410 in the email's language; a failure answers 503 and reports `info_package.link_open`. Otherwise `packageDownloadPage` renders the list, each item linking to `/d/[token]/[itemId]`. For a link a website chat showed (`via: "chat"`, on `develop/autoresponder`), the pages for a link that is off or expired, or that has nothing left to download, say to ask in the website chat instead of replying to an email, and for one a text gave (`via: "text"`, on `develop/sms` since fork PR #352), to reply to the text.

**`apps/admin/app/d/[token]/[itemId]/route.ts`**

- `GET /d/[token]/[itemId]`, `HEAD /d/[token]/[itemId]`: `followInfoPackageDownload` checks the token and the item, which must be one of the package's. A file answers 303 to `createDownloadUrl` (five minutes), a link 303 to its own address, and an item the link no longer opens 303 to `/d/[token]`. Only then, and only for `GET`, a second `followInfoPackageDownload` counts the download: a failure to check the link or make the file's address answers 503 and counts nothing, and a count that fails is reported as `info_package.download_count` while the browser still goes on. An email whose call, chat or contact was deleted opens nothing, as one that never existed.

**`apps/admin/app/u/[token]/route.ts`**

- `GET /u/[token]`: `loadInfoPackageUnsubscribe` checks the token and renders `packageUnsubscribePage`; 404 when it names nothing. Not under `/api/`, so the proxy's CSRF check doesn't apply: the token is the permission.
- `POST /u/[token]`: `unsubscribeInfoPackageAddress` adds the address's keyed hash to the business's `email_suppressions`, which doing twice changes nothing, then answers 303 to `/u/[token]`; 404 or 503 otherwise, reporting `info_package.unsubscribe`.

**`apps/admin/app/u/[token]/one-click/route.ts`**

- `POST /u/[token]/one-click`: the same unsubscribing, answering 200 `Unsubscribed.` with no page, as RFC 8058 asks; 404 or 503 otherwise.
- `GET /u/[token]/one-click`: 303 to `/u/[token]`, so a person who opens the address is asked first.

Related files: `apps/admin/src/lib/package-link-pages.ts`, `apps/admin/public/locales/{en,fr,es,sr}/packageLinks.json`, `packages/domain/src/server/infoPackages/deliveries.ts`, `packages/domain/src/server/infoPackages/tokens.ts`.

## 7. Browser calls

Calls to the receptionist from a browser, over WebRTC to GPT-Live. They need `LIVE_PROTOTYPE_ENABLED=true` and `OPENAI_API_KEY` on the admin and the worker.

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| OPTIONS | `https://demo.alloplace.com/api/voice/live/session` | Cross-site preflight for the marketing site's demo call | Public | `apps/admin/app/api/voice/live/session/route.ts` |
| POST | `https://demo.alloplace.com/api/voice/live/session` | Start a browser call to the receptionist: send the WebRTC offer (`sdp`) and a `widgetId`. See the four ways in below. | Depends on the way in | `apps/admin/app/api/voice/live/session/route.ts` |
| OPTIONS | `https://demo.alloplace.com/api/voice/live/session/end` | Cross-site preflight | Public | `apps/admin/app/api/voice/live/session/end/route.ts` |
| POST | `https://demo.alloplace.com/api/voice/live/session/end` | End a call whose audio never connected: send `sessionId` and the `endToken` the start call returned | Whoever holds the end token | `apps/admin/app/api/voice/live/session/end/route.ts` |
| POST | `https://demo.alloplace.com/api/voice/live/session/links` | On `develop/autoresponder`, since fork PR #307: the info package download links a call from the website chat's call button showed, for its chat window, and on `develop/r3` since fork PR #324 the web addresses it showed: send the `token` the start call returned as `linksToken` | Whoever holds the links token | `apps/admin/app/api/voice/live/session/links/route.ts` |
| POST | `https://demo.alloplace.com/api/voice/live/session/text` | On `develop/r3`, since fork PR #319: what the caller types in the website chat's window during a call from its call button, for the call's receptionist: send the `token` the start call returned as `typingToken`, and the `text` | Whoever holds the typing token | `apps/admin/app/api/voice/live/session/text/route.ts` |
| POST | `https://demo.alloplace.com/api/test-call/greeting?businessId=…` | Since fork PR #139: say whether the dashboard's test call will open with its greeting's recording, and have the worker record a missing one | Admin+ | `apps/admin/app/api/test-call/greeting/route.ts` |

The four ways in to `POST /api/voice/live/session`:

| Way in | What the request carries | Who |
|---|---|---|
| Dashboard test call (`widgetId` = `lobbystack-dashboard-test-call`) | The sign-in cookie, from the dashboard's own origin, and since fork PR #129 an optional `receptionistId`, the receptionist to hear | Admin+ |
| Website widget | Widget session headers (section 6); the website must be one of the key's allowed sites, or the business's published profile page | A visitor on an allowed website |
| Prospect demo (`lobbystack-prospect-demo`) | `prospectDemoToken` and `businessSlug` | Whoever holds the demo link |
| Public demo (`lobbystack-landing`) | `businessSlug` equal to `WEB_CALL_PUBLIC_BUSINESS_SLUG`, from an origin listed in `WEB_CALL_ALLOWED_ORIGINS` | The marketing site's visitors |

Docs today: `quickstart.mdx` covers the test call ("Hear your agent") and `settings/widget.mdx` the widget's call button. The prospect demo and the public demo have none yet.

### Entry files

**`apps/admin/app/api/voice/live/session/route.ts`**

Starts a browser voice call on GPT-Live over WebRTC. The dashboard's test call, the website widget's call button, prospect demo pages and the landing site's demo post their SDP offer here and get OpenAI's answer, an end token and the call's time limit.

- `POST /api/voice/live/session`: `requireLivePrototype` (404 unless `LIVE_PROTOTYPE_ENABLED=true`); the body needs `sdp` and an allowed `widgetId` (400 `invalid_request`). `resolveLiveWebCallAccess` (`apps/admin/src/lib/live-web-call.ts`) accepts four callers, else 403: `lobbystack-dashboard-test-call` from a configured app Origin, Admin+ via `withOperatorTransaction`; a widget session Bearer token with matching `X-Widget-Parent-Origin`, an active key and an allowed origin; `prospectDemoToken` plus `businessSlug` (`lobbystack-prospect-demo`, unbilled, intake-only); `businessSlug` equal to `WEB_CALL_PUBLIC_BUSINESS_SLUG` from an Origin in `WEB_CALL_ALLOWED_ORIGINS`. Then rate limits (429/503), minutes (402), the snapshot (409) and, except on `develop/r3` since fork PR #279, the widget's phone number (403 `voice_unavailable`). Since fork PR #129 the call is answered by a receptionist: for a test call the one `receptionistId` names (400 `invalid_receptionist` for something that isn't an id), for the widget the one its session's page named or else its key's, never one the request names; `loadValidReceptionistSnapshot` gives that receptionist's view of the snapshot (since fork PR #317, on `develop/locations`, its stored view; `snapshotForReceptionist` before), or the default one's when it is paused or archived, and the call records it. `client.live.create` sends `buildBrowserSessionConfig` (client delegation) with the offer (refusal: 502); on `develop/autoresponder`, a prospect demo's config is built `intakeOnly`, so its instructions list no info package. `startLiveWebCall` records the call and reserves minutes; `attachWorkerToLiveSession` posts to the worker's `/internal/live/attach`, with the receptionist, and on `develop/autoresponder`, for a call from the widget or the public page, the session's `visitorId` and the caller's `ipHash`, which the worker counts the call's package emails under ([info packages](../features/info-packages.md#offer-a-package-on-a-call-or-in-a-chat)); if a later step fails, the session is ended and a recorded call finishes as `setup_failed` with OpenAI's 15-second charge. Answers 201 `{ sessionId, endToken, sdp, maxDurationMs }`, plus `greeting`, the recorded greeting's words for the captions, when one plays (fork PR #52). On `develop/autoresponder` since fork PR #307, a call from the website chat's call button sends `links: "chat"`, and when it came with the widget's session, has a visitor or an IP address to count, and its receptionist offers a package that shows its link, the config is built with `links`, the worker is told `links: true`, the answer adds `linksToken` (`callLinksToken`) for `POST /api/voice/live/session/links`, and `live.browser_start` logs `packageLinks: true` ([info packages](../features/info-packages.md#show-a-link-during-a-website-call)). On `develop/r3` since fork PR #324, such a call gets them whether or not its receptionist offers a package that shows its link, for the web addresses the business gave: the worker is told `webLinks: true` beside `links: true`, and `live.browser_start` logs `webLinks: true`, with `packageLinks: true` only when a package shows its link ([website widget](../features/website-widget.md#show-a-web-link-during-a-call-from-the-chat)). On `develop/r3` since fork PR #319, such a call, whether or not its receptionist offers a package, when it came with the widget's session and isn't a prospect demo or a test call, is built with `typing`, the worker is told `typing: true`, the answer adds `typingToken` (`callTypingToken`) for `POST /api/voice/live/session/text`, and `live.browser_start` logs `typing: true` ([website widget](../features/website-widget.md#type-into-a-call-from-the-chat)). The session's starting instructions go to the call's AI debug trace without holding the call up (`recordAiTrace`, ADR 0009). Since fork PR #273, on `develop/r3`, a call whose receptionist runs a survey starts its row in `survey_responses`, also without holding the call up (`startCallSurveyResponse` in `apps/admin/src/lib/survey-response.ts`): marked as a test for the dashboard's test call, and naming the QR sign of the widget's session when it has one and the session's visitor, by which a person is counted once ([surveys](../features/surveys.md#know-when-a-response-starts)). The write that starts a response which names a sign also looks for a burst of responses from that sign, and queues the team's alert for one ([surveys](../features/surveys.md#know-what-the-team-is-told-of-a-burst)).
- `OPTIONS /api/voice/live/session`: Preflight for the landing site's cross-origin demo. It answers 204 with `publicCallCorsHeaders` (`apps/admin/src/lib/live-web-call.ts`): an Origin listed in `WEB_CALL_ALLOWED_ORIGINS` gets `access-control-allow-origin`, methods `POST, OPTIONS`, the `content-type` header and a 600-second max age; any other Origin gets no CORS headers. POST responses, refusals and errors included, carry the same headers.

Related files: `apps/admin/src/lib/live-web-call.ts`, `apps/admin/src/lib/live-prototype.ts`, `packages/domain/src/server/liveCalls.ts`, `packages/agent-core/src/live/session.ts`.

**`apps/admin/app/api/voice/live/session/end/route.ts`**

Ends a browser GPT-Live call whose audio channel never opened, so the browser can't send `session.close` itself. `useWebVoiceCall` (`packages/web-voice`) calls it with the end token from the start response.

- `POST /api/voice/live/session/end`: Anyone with the start response's end token. `requireLivePrototype` (404 `live_prototype_disabled`) and `readJson` (400 `invalid_json`) run first; `sessionId` and `endToken` must be 1 to 128 characters (400 `invalid_request`). `verifyLiveSessionEndToken` (`apps/admin/src/lib/live-web-call.ts`) recomputes the HMAC-SHA256 of `live-session-end:<sessionId>` under `INTERNAL_SERVICE_SECRET` and compares in constant time (403 `forbidden`). `endLiveBrowserSession` (`apps/admin/src/lib/live-prototype.ts`) posts to the worker's `/internal/live/end`, which sends `session.close` over the call's sideband or a new one; a failure is only logged. Answers 204. The worker records the end when OpenAI reports the session closed.
- `OPTIONS /api/voice/live/session/end`: Answers 204 with the same `publicCallCorsHeaders` as the start route: only an Origin in `WEB_CALL_ALLOWED_ORIGINS` gets CORS headers allowing `POST, OPTIONS`. POST responses carry them too.

Related files: `apps/admin/src/lib/live-web-call.ts`, `apps/admin/src/lib/live-prototype.ts`, `apps/worker/src/liveCalls.ts`, `packages/web-voice/src/useWebVoiceCall.ts`.

**`apps/admin/app/api/voice/live/session/links/route.ts`**

On `develop/autoresponder`, since fork PR #307: lists the info package download links a call from the website chat's call button showed, which its chat window shows as cards under the call's captions ([info packages](../features/info-packages.md#show-a-link-during-a-website-call)). `useCallPackageLinks` (`apps/admin/src/components/widget/widget-call-links.ts`) posts here when the call connects, after each answer the backend adds to the call, every 10 seconds while it is live, and once after it ends.

- `POST /api/voice/live/session/links`: Anyone with the start response's links token. `requireLivePrototype` (404 `live_prototype_disabled`) and `readJson` (400 `invalid_json`) run first; `token` must be 1 to 256 characters (400 `invalid_request`). `readCallLinksToken` (`apps/admin/src/lib/live-web-call.ts`) reads the business and the call from the token and recomputes its HMAC-SHA256 of `live-call-links:<businessId>:<callId>` under `INTERNAL_SERVICE_SECRET`, compared in constant time (403 `forbidden`). With `PACKAGES_ENABLED` off it answers `{ links: [] }`. `listCallInfoPackageLinks` (`packages/domain/src/server/infoPackages/chatLinks.ts`) lists the call's links that still open, while it runs and for 10 minutes after it ends, and only for a website call. Answers 200 `{ links: [{ packageName, url }] }`, each `url` on `APP_BASE_URL`'s `/d/{token}`, with `cache-control: no-store`. On `develop/r3` since fork PR #324, the answer adds `addresses: [{ label, url }]`, the web addresses the call showed, the newest 10 that the worker keeps in Redis for two hours (`readCallWebAddresses` in `apps/admin/src/lib/call-web-addresses.ts`), with `PACKAGES_ENABLED` on or off; it leaves `addresses` out when Redis doesn't answer, so the window keeps those it shows ([website widget](../features/website-widget.md#show-a-web-link-during-a-call-from-the-chat)). No CORS headers: only the chat window, on this origin, calls it. The access gate leaves it open.

Related files: `apps/admin/src/lib/live-web-call.ts`, `apps/admin/src/lib/widget-package-links.ts`, `packages/domain/src/server/infoPackages/chatLinks.ts`.

**`apps/admin/app/api/voice/live/session/text/route.ts`**

On `develop/r3`, since fork PR #319: takes what the caller types in the website chat's window during a call from its call button, for the call's receptionist, who answers aloud ([website widget](../features/website-widget.md#type-into-a-call-from-the-chat)). `useCallTyping` (`apps/admin/src/components/widget/widget-call-typing.ts`) posts here instead of to the chat while such a call is live.

- `POST /api/voice/live/session/text`: Anyone with the start response's typing token. `requireLivePrototype` (404 `live_prototype_disabled`) and `readJson` (400 `invalid_json`) run first; `token` must be 1 to 512 characters and `text` what the chat's box sends, tidied by `typedCallText` (`packages/shared/src/widget.ts`: spaces joined, 1 to 1,000 characters) (400 `invalid_request`). `readCallTypingToken` (`apps/admin/src/lib/live-web-call.ts`) reads the session from the token and recomputes its HMAC-SHA256 of `live-call-typing:<sessionId>` under `INTERNAL_SERVICE_SECRET`, compared in constant time (403 `forbidden`). `sendTypedTextToCall` (`apps/admin/src/lib/live-prototype.ts`) posts the text to each copy of the worker's `/internal/live/text` in turn, within 10 seconds in all, until one holds the call. Answers 202 `{ ok: true }` once that copy told the call; 429 `call_typing_limit` when the call took all the typed text it takes; 409 `call_not_live` when no copy holds the call, or the one that does says it takes no typed text; worker failures give 500. Every answer carries `cache-control: no-store`. No CORS headers: only the chat window, on this origin, calls it. The access gate leaves it open.

Related files: `apps/admin/src/lib/live-web-call.ts`, `apps/admin/src/lib/live-prototype.ts`, `apps/worker/src/liveCalls.ts`, `packages/web-voice/src/useWebVoiceCall.ts`.

**`apps/admin/app/api/test-call/greeting/route.ts`**

Since fork PR #139, gets the dashboard's test call ready to open with a recording of its opening, since GPT-Live skips the spoken greeting on about one browser call in three. `useTestCallGreeting` (`apps/admin/src/components/dashboard-test-call-widget.tsx`) posts here as the dashboard opens, when the receptionist beside **Test Call** changes, and as a test call starts, then every second while the answer is `recording`, holding the call for 15 seconds at most.

- `POST /api/test-call/greeting`: the body's optional `receptionistId` must be an id (400 `invalid_receptionist`); then `withOperatorTransaction` with `minimumRole: "business_admin"`, as for the test call itself (403 below Admin). With GPT-Live off (`LIVE_PROTOTYPE_ENABLED` not `true`) it answers `off`, not the other GPT-Live routes' 404, since the dashboard asks on every page and a 404 would be an error in the browser's console. `loadValidReceptionistSnapshot` (`apps/admin/src/lib/business-snapshot.ts`) gives the receptionist's view, the default one's without an id or for a paused or archived one: since fork PR #317, on `develop/locations`, its stored view (`getCachedReceptionistSnapshot`), else the business's snapshot cut as before (`loadValidBusinessSnapshot` and `snapshotForReceptionist`); a business without a snapshot answers `off`. `greetingRecordingStatus` (`apps/admin/src/lib/live-greeting.ts`) checks Redis for the opening's recording and its `:failed` and `:recording` marks, for a second at most. For a missing recording, `requestGreetingRecording` (`apps/admin/src/lib/live-prototype.ts`) posts to the worker's `/internal/live/greeting`. Answers 200 `{ status }`: `ready`; `recording`; `failed`, during the 30 minutes after three failed tries; `off`, with GPT-Live off, with `LIVE_RECORDED_GREETING=false`, without Redis, for a call that opens with nothing to say, or when the worker records none; or `missing`, when the worker can't be reached (logged as `live.greeting_recording_unrequested`).

Related files: `apps/admin/src/lib/live-greeting.ts`, `apps/admin/src/lib/live-prototype.ts`, `apps/worker/src/liveCalls.ts`, `apps/worker/src/greetingRecordings.ts`, `packages/agent-core/src/live/greetingRecording.ts`.

## 8. Dashboard API

The routes the dashboard's own screens call: 210 method and path pairs in 132 route files. They take the sign-in cookie (section 2 covers which business they act on). They are internal to the app rather than a published contract; integrations should use the public API in section 9. Nothing under `mintlify/` documents these routes directly; the page docs in section 3 cover the screens that use them.

### Account and preferences

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/account` | Your account and the businesses you belong to | Signed in | `apps/admin/app/api/account/route.ts` |
| GET | `https://demo.alloplace.com/api/account/businesses` | One page of the businesses you belong to, each with its 30-day calls and chats, what waits for a person, its minutes and its plan, and the totals over all of them (`q`, `filter`, `sort`, `limit`, `cursor`). It acts on the account, not on a business. | Signed in | `apps/admin/app/api/account/businesses/route.ts` |
| POST | `https://demo.alloplace.com/api/account/phone-verification` | Text a code to your personal phone, for SMS alerts (answers 202 with an `attemptId`) | Member | `apps/admin/app/api/account/phone-verification/route.ts` |
| GET | `https://demo.alloplace.com/api/account/phone-verification` | Where a phone verification stands (`?attemptId=`) | Member | `apps/admin/app/api/account/phone-verification/route.ts` |
| POST | `https://demo.alloplace.com/api/account/phone-verification/check` | Check the code you were texted | Member | `apps/admin/app/api/account/phone-verification/check/route.ts` |
| GET | `https://demo.alloplace.com/api/preferences/locale` | Your interface language | Signed in | `apps/admin/app/api/preferences/locale/route.ts` |
| PATCH | `https://demo.alloplace.com/api/preferences/locale` | Change your interface language (`en`, `fr`, `es` or `sr`) | Signed in | `apps/admin/app/api/preferences/locale/route.ts` |
| GET | `https://demo.alloplace.com/api/preferences/appearance` | The business's product analytics switch, and whether you may change it | Member | `apps/admin/app/api/preferences/appearance/route.ts` |
| PATCH | `https://demo.alloplace.com/api/preferences/appearance` | Turn product analytics on or off for the business | Admin+ | `apps/admin/app/api/preferences/appearance/route.ts` |
| GET | `https://demo.alloplace.com/api/notification-preferences` | Your alert settings for this business | Member | `apps/admin/app/api/notification-preferences/route.ts` |
| PUT | `https://demo.alloplace.com/api/notification-preferences` | Change your alerts: email, SMS, per event, daily summary. SMS needs a verified phone and an alert sender, and the email after each call needs the business to send it to you. Needs `businessId`. | Member | `apps/admin/app/api/notification-preferences/route.ts` |
| GET | `https://demo.alloplace.com/api/call-transcript-settings` | Who on the team can get an email after each call, and what it holds | Member | `apps/admin/app/api/call-transcript-settings/route.ts` |
| PUT | `https://demo.alloplace.com/api/call-transcript-settings` | Change who can get the email after each call (`recipients`), what it holds (`content`), or both | Admin+ | `apps/admin/app/api/call-transcript-settings/route.ts` |

#### Entry files

**`apps/admin/app/api/account/route.ts`**

Gives the account settings screen (`live-account-surface.tsx`) the signed-in user, the current session and every business the user belongs to.

- `GET /api/account`: Any signed-in user: `requireApiSession` only, with no business or role check. Calls `listUserBusinesses` (`packages/domain/src/server/tenancy.ts`), which reads `app.list_user_businesses` and flags the user's active business. Changes nothing. Answers 200 with `user` (the session's user object), `session` (`id` and ISO `expiresAt`) and `businesses` (ID, name, slug, role, time zone, type, default locale, website, onboarding stage, creation time and `active`).

Related files: `packages/domain/src/server/tenancy.ts`, `apps/admin/src/components/live-account-surface.tsx`.

**`apps/admin/app/api/account/businesses/route.ts`**

Gives the All businesses page (`live-all-businesses-surface.tsx`) one page of the businesses the signed-in account belongs to, each with its numbers, and the totals over all of them, since fork PR #252 on `develop/r3` ([all businesses](../features/all-businesses.md)).

- `GET /api/account/businesses`: Any signed-in user: `requireApiSession` only. It acts on the account, never on one business: it reads no `businessId` and no `x-business-id`, and the account comes from the session. `parseQuery` checks `q` (up to 100 characters), `filter` (`all`, `attention`, `minutes`, `setup` or `live`), `sort` (`attention`, `name`, `calls`, `minutes` or `activity`), `limit` (25, 50 or 100) and `cursor` (up to 1,024 characters); a wrong one answers 400 and reads nothing. `listAccountBusinesses` (`packages/domain/src/server/accountOverview.ts`) opens one read-only transaction as the operator, with the account and no business, and runs `app.list_account_business_stats` (migration `0157`): each business that `app.list_user_businesses` lists for the account, with its calls and chat messages over the last 30 days and the 30 before from `business_activity_daily`, what is open now (chats waiting, follow-ups, questions, calls in progress), its phone numbers, the month's usage, and its plan columns, packs and top-ups. The function answers only the account the transaction is signed in as, and only the operator actor. `readBillingPlanLimits` adds each tier's limits, and the rest happens in memory: each business's plan in force and minutes (`planInForce`, `packCapacitySeconds`), its `setup` (`onboarding`, `number` or `ready`), the totals over every business, the search by name or phone digits, each filter's count within the search, the order and the page. A cursor names the last row shown in one order; one made for another order or that can't be read opens the first page, and one past the end the last. Changes nothing. Answers 200 `{ totals, counts, activity, items, page }` with `Cache-Control: private, no-store`: `activity` holds `pending`, the businesses not counted yet, and `countedAt`, the oldest count among the others; `page` holds `size`, `from`, `to`, `matched`, `nextCursor` and `previousCursor`; and an item's `open.questions` is null unless the account is an owner or an admin of that business.

Related files: `packages/domain/src/server/accountOverview.ts`, `packages/domain/src/server/businessActivity.ts`, `packages/db/migrations/0157_business_activity.sql`, `packages/db/migrations/0156_workspace_list_linear.sql`, `packages/db/migrations/0158_conversations_business_waiting_index.sql`, `apps/worker/src/activity.ts`, `apps/admin/src/components/live-all-businesses-surface.tsx`, `apps/admin/src/lib/all-businesses.ts`.

**`apps/admin/app/api/account/phone-verification/route.ts`**

Starts, resends and polls verification of the operator's own mobile number for SMS alerts. The notification settings screen calls it through `sms-phone-verification-dialog.tsx`.

- `POST /api/account/phone-verification`: Any member of the target business: `requireOperatorBusiness`, then `requireBusinessMembership` inside `startOperatorPhoneVerification` (`packages/domain/src/server/phoneVerification.ts`). Reads `phoneNumber` and `locale`; a number `normalizePhoneNumber` or `inferPhoneCountry` rejects answers 422 `phone_number_invalid`. The domain needs an alert SMS sender (409 `sms_sender_missing`) that can text the number (422 `phone_unreachable`), cancels the user's open attempts, reserves an `onboarding_phone_verifications` row through `app.reserve_phone_verification_attempt` (429 on cooldown or hourly limits) and queues a `phoneVerification.sendCode` outbox event. Answers 202 `{ attemptId, phoneE164 }`.
- `GET /api/account/phone-verification`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `getOperatorPhoneVerification` (phoneVerification.ts). Needs `?attemptId=` (400 `attempt_required`) and reads that attempt only if it belongs to this user and business, else 404 `verification_not_found`. Changes nothing. Answers 200 `{ attempt: { id, status, expiresAt } }`, where `status` is `sending`, `sent`, `approved`, `expired`, `failed` or `canceled`; the code is never returned.

Related files: `packages/domain/src/server/phoneVerification.ts`, `apps/admin/src/components/sms-phone-verification-dialog.tsx`, `apps/admin/src/lib/phone.ts`.

**`apps/admin/app/api/account/phone-verification/check/route.ts`**

Checks the six-digit code the operator types in the SMS phone verification dialog. A correct code verifies the phone on their account and turns on their SMS alerts for the business.

- `POST /api/account/phone-verification/check`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `checkOperatorPhoneVerificationCode` (`packages/domain/src/server/phoneVerification.ts`). Needs string `attemptId` and `code` (400 `verification_code_required`); a code that isn't six digits answers 400 `verification_code_invalid`. The domain locks the attempt and counts the check. A match runs `app.complete_phone_verification` (sets `users.phone` and `phone_verified_at`), upserts `operator_notification_preferences` with texts on and consent recorded, and adds an `sms_consent_events` row. The fifth wrong code locks the attempt. Answers 200 `{ approved, status }`, with `remainingAttempts` after a wrong code.

Related files: `packages/domain/src/server/phoneVerification.ts`, `packages/domain/src/server/notifications.ts`, `apps/admin/src/components/sms-phone-verification-dialog.tsx`.

**`apps/admin/app/api/preferences/locale/route.ts`**

Reads and saves the signed-in user's interface language for the dashboard's locale provider (`replacement-locale-provider.tsx`).

- `GET /api/preferences/locale`: Any signed-in user: `requireApiSession`, no business needed. Reads `users.preferredLocale` through the auth database role (`getAuthDatabase()` in `apps/admin/src/lib/auth.ts`). Changes nothing. Answers 200 `{ locale }`, `en` when unset.
- `PATCH /api/preferences/locale`: Any signed-in user: `requireApiSession`. `locale` must pass `isInterfaceLocale` (400 listing the supported locales). Updates the user's `preferredLocale` through the auth database role. Answers 200 `{ locale }`.

Related files: `apps/admin/src/lib/auth.ts`, `apps/admin/src/components/replacement-locale-provider.tsx`.

**`apps/admin/app/api/preferences/appearance/route.ts`**

Reads and sets the workspace's opt-in to browser product telemetry for the appearance settings page and `product-analytics.tsx`, and tells them whether the caller may change it and which deployment mode runs.

- `GET /api/preferences/appearance`: Any member: `withOperatorTransaction`, whose callback calls `requireBusinessMembership` again to learn the role. Reads `businesses.telemetryEnabled` (404 when the business is missing). Changes nothing. Answers 200 `{ telemetryEnabled, canManageTenant, deploymentMode }`: `canManageTenant` is true for business_admin and higher, and `deploymentMode` comes from `DEPLOYMENT_MODE` through `runtimeDeploymentMode()` (`apps/admin/src/lib/deployment-mode.ts`).
- `PATCH /api/preferences/appearance`: Requires business_admin or higher, through `minimumRole` on `withOperatorTransaction`. Needs a boolean `telemetryEnabled` (400). Updates `businesses.telemetryEnabled`. Answers 200 `{ telemetryEnabled }`.

Related files: `apps/admin/src/lib/deployment-mode.ts`, `apps/admin/src/components/product-analytics.tsx`, `apps/admin/app/(dashboard)/settings/appearance/page.tsx`.

**`apps/admin/app/api/notification-preferences/route.ts`**

Reads and saves the signed-in operator's own alert settings for one business (email, texts, per-event switches, daily summary) on the notification settings screen (`live-notification-settings-surface.tsx`).

- `GET /api/notification-preferences`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `getNotificationPreferences` (`packages/domain/src/server/notifications.ts`). `hasVerifiedPhone` (`apps/admin/src/lib/verified-phone.ts`) checks the user's phone through the auth database role. Changes nothing. Answers 200 with `emailEnabled`, `smsEnabled`, `smsConsent`, `eventPreferences`, `dailySummaryEnabled`, `dailySummarySendTime`, `canUseSms` and `smsUnavailableReason`; texts read as off until they can be sent. Since fork PR #84 it also answers `callTranscript`: whether the business sends this person the email after each call (`available`, `unavailableReason`), the business's `recipients` and `content`, and `canEdit` for business_admin or higher.
- `PUT /api/notification-preferences`: Any member, checked inside `setNotificationPreferences` (notifications.ts); the route runs `requireApiSession`. Needs `?businessId=` or `x-business-id` and boolean `emailEnabled` and `smsEnabled` (400); a daily summary needs an `HH:mm` time (400). Turning on any text first requires a verified phone and an alert SMS sender (400). Turning on the email after each call answers 400 when the business doesn't send it to this person, unless it was on already, and its text switch is always saved off. Upserts the user's `operator_notification_preferences` row and, when `smsConsent` changes their consent, adds an `sms_consent_events` row. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/notifications.ts`, `apps/admin/src/lib/verified-phone.ts`, `apps/admin/src/components/live-notification-settings-surface.tsx`.

**`apps/admin/app/api/call-transcript-settings/route.ts`**

Reads and saves the business's choices for the email after each call (fork PR #84), which the **Emails after each call** card on the notification settings screen shows owners and admins.

- `GET /api/call-transcript-settings`: Any member: `withOperatorTransaction` with no `minimumRole`, then `requireBusinessMembership`. `loadCallTranscriptSettingsInTransaction` (`packages/domain/src/server/callTranscriptEmails.ts`) reads `businesses.call_transcript_recipients` and `call_transcript_content` (404 for a missing business). Changes nothing. Answers 200 `{ recipients, content, canEdit }`, with `canEdit` true for business_admin or higher.
- `PUT /api/call-transcript-settings`: Requires business_admin or higher, through `minimumRole` on `withOperatorTransaction`. Takes `recipients` (`nobody`, `owners_and_admins` or `team`), `content` (`summary` or `transcript`), or both, and nothing else (400 `call_transcript_settings_invalid`). `saveCallTranscriptSettingsInTransaction` updates `businesses` and audits `call_transcript_settings.updated` when something changed. Answers 200 `{ recipients, content, canEdit: true }`.

Related files: `packages/domain/src/server/callTranscriptEmails.ts`, `packages/shared/src/callTranscripts.ts`, `apps/admin/src/components/call-transcript-settings-card.tsx`.

### Businesses and team

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/businesses` | The businesses you belong to | Signed in | `apps/admin/app/api/businesses/route.ts` |
| POST | `https://demo.alloplace.com/api/businesses` | Create a business (`name`, `timezone`, `businessType`; optional `slug` and `referralCode`). Onboarding's first step uses it. | Signed in | `apps/admin/app/api/businesses/route.ts` |
| PATCH | `https://demo.alloplace.com/api/businesses` | Change the business: name, time zone, type, language, website | Admin+ | `apps/admin/app/api/businesses/route.ts` |
| DELETE | `https://demo.alloplace.com/api/businesses` | Delete the business named by `businessId` and everything in it, for good (`confirmName`, `password`) | An owner, never of any owner's first business; 10 tries an hour | `apps/admin/app/api/businesses/route.ts` |
| POST | `https://demo.alloplace.com/api/businesses/cancellation` | Ask to cancel the account on the business named by `businessId` (`confirmName`): emails its owner a link that works for 24 hours, and the deployment's inbox the business's details | An owner, on their first business once it's the only one they own; 5 tries an hour | `apps/admin/app/api/businesses/cancellation/route.ts` |
| GET | `https://demo.alloplace.com/api/businesses/cancellation` | Preview a cancellation link (`?token=`) | Public | `apps/admin/app/api/businesses/cancellation/route.ts` |
| POST | `https://demo.alloplace.com/api/businesses/cancellation/confirm` | Cancel the business a link names (`token`, `password`). Nothing is deleted. | The owner who asked, signed in; 10 tries an hour | `apps/admin/app/api/businesses/cancellation/confirm/route.ts` |
| POST | `https://demo.alloplace.com/api/businesses/switch` | Make another business the active one | Signed in, as a member of that business | `apps/admin/app/api/businesses/switch/route.ts` |
| GET | `https://demo.alloplace.com/api/team` | Members and pending invitations | Member | `apps/admin/app/api/team/route.ts` |
| POST | `https://demo.alloplace.com/api/team` | Invite someone by email as Admin, Scheduler or Viewer (20 invitations an hour per account). Needs `businessId` (query, header or body; 500 without it). | Admin+ | `apps/admin/app/api/team/route.ts` |
| PATCH | `https://demo.alloplace.com/api/team` | Change a member's role. The last owner can't be demoted. Needs `businessId`. | Admin+ | `apps/admin/app/api/team/route.ts` |
| DELETE | `https://demo.alloplace.com/api/team` | Remove a member or revoke an invitation. The last owner can't be removed. Needs `businessId`. | Admin+ | `apps/admin/app/api/team/route.ts` |
| GET | `https://demo.alloplace.com/api/team/accept` | Preview an invitation (`?token=`) | Public | `apps/admin/app/api/team/accept/route.ts` |
| POST | `https://demo.alloplace.com/api/team/accept` | Accept an invitation (`token`) | Signed in with the invited, verified email | `apps/admin/app/api/team/accept/route.ts` |

#### Entry files

**`apps/admin/app/api/businesses/route.ts`**

Lists the user's businesses for the workspace switcher and active-business hook, creates a business at the onboarding business step, and edits the active business from team settings and onboarding.

- `GET /api/businesses`: Any signed-in user: `requireApiSession`, no business needed. Calls `listUserBusinessesWithAllowance` (`packages/domain/src/server/tenancy.ts`), one transaction. Changes nothing. Answers 200 `{ businesses, businessLimit }`: the businesses each with the user's role and an `active` flag, and since fork PR #101 `isRoot` (it's an owner's first business, which can't be deleted) and `isAccountRoot` (it's the caller's own), from `app.list_user_businesses` (migration `0129`, rewritten by `0156` to take linear time and return the same rows); `businessLimit` holds `owned`, how many of them the user owns, `max`, the most the user may own: the number of the best plan among those businesses and the plan a new business starts on, from the `accounts` section of the brand's `billing.json` as the build carries it (`accounts.maxBusinessesByPlan`, then `accounts.maxBusinesses`, then 10), each business's plan read through `app.list_user_business_plans` (migration `0150`), and `upgrade`, whether a plan none of them is on allows more (always false on a self-hosted deployment).
- `POST /api/businesses`: Any signed-in user: `requireApiSession`. Needs `name`, `timezone` and `businessType` (400); a supplied `slug` must be a nonempty string (400). `createBusiness` (tenancy.ts) locks the user's row and answers 409 `business_limit` when they already own as many businesses as their plans allow (`assertBusinessAllowanceInTransaction`, the `max` above), then inserts the `businesses` row (an unknown time zone becomes UTC), an owner membership, a staff row and a receptionist profile, queues `snapshot.refresh` and makes it the active business. The business starts on the stage after the name: `plan` on a deployment that takes payments, else `website` (`onboardingStageAfterName`, fork PR #224). A `referralCode` calls `attributeBusiness` (`packages/domain/src/server/affiliates.ts`), which records the affiliate attribution. Since fork PR #311, on `develop/locations` since 2026-12-19, the first onboarding step also sends an optional `ownerName` (plain text, up to 120 characters) and `address` (`line1`, `postalCode`, `countryCode`, each optional, the country a two-letter code), checked by `requireBusinessDetails` (`packages/domain/src/server/businessDetails.ts`, 400 `invalid_business_details`) before anything is saved; `createBusiness` saves the name as `businesses.owner_name` and the address as the business's unpublished public page address in the same transaction. A body with neither changes nothing about them. Answers 201 `{ businessId, membershipId, onboardingStage }`.
- `PATCH /api/businesses`: Requires business_admin or higher, checked by `requireBusinessAdmin` inside `updateBusiness` (tenancy.ts); `requireOperatorBusiness` picks the business. Passes `name`, `timezone`, `businessType`, `defaultLocale` and `websiteUrl` to `updateBusinessInTransaction`, which updates `businesses`, copies a new time zone to staff and queues `snapshot.refresh`. An invalid time zone answers 400 `invalid_timezone`, and a `defaultLocale` that isn't one of the 13 languages calls open in (`runtimeLocales` in `packages/shared/src/locales.ts`) 400 `invalid_locale` since fork PR #82. Since fork PR #311, on `develop/locations` since 2026-12-19, it also takes the first onboarding step's `ownerName` and `address`, checked as `POST` checks them (400 `invalid_business_details`); `updateBusinessInTransaction` saves them with `saveBusinessDetailsInTransaction`, which changes only the street, the postal code and the country of the public page, and on `develop/locations` queues a snapshot refresh when that changes a published page's address, and a body with only them is a change. Where receptionists are listings, it copies the address into the first listing's own location too, which queues its own refresh ([listings](../features/receptionists.md#make-each-receptionist-a-listing)). Since fork PR #323, on `develop/locations`, only the fields named here and the checked details reach `updateBusiness`; before, any other key in the body was passed on, among them `details` and `listings`, which skipped the check. Answers 200 `{ ok: true }`.
- `DELETE /api/businesses`: Since fork PR #101. `requireApiSession`, then the business from the query or `x-business-id` (400 `business_required`), never the active one. The body needs a nonblank `confirmName` (400 `confirmation_required`) and a `password` (400 `password_required`). The fixed-window limit `business-delete` allows 10 tries an hour per person (429 `rate_limited` with `Retry-After`, or 503 `rate_limit_unavailable` without Redis in production), counted before the password is checked with Better Auth's `verifyPassword` (400 `invalid_password`). `deleteBusiness` (`packages/domain/src/server/businessDeletion.ts`) runs as an operator in one transaction: 403 `forbidden` unless the caller is an active business_owner; 403 `only_business` when they own one business; 403 `root_business` when it's any owner's root (`app.is_root_business`); 400 `confirmation_mismatch` unless `confirmName` matches the name, spaces around it aside; 409 `number_in_progress`, `call_in_progress` (an unended call under 40 minutes old) or `checkout_open` (a checkout request touched in the last hour, or since migration `0148` a pack checkout pending, processing or ready before its `expires_at`, and since `0149` one a plan's start closed, until the same `expires_at`, since its page may still be paid); 409 `managed_plan` for a plan set by hand. A live Polar subscription queues `billing.revokeSubscription` for the worker and answers 409 `plan_ending`, which the route asks again every 2 seconds for up to 20, or `plan_not_ended` after 10 minutes of tries. Otherwise it deletes the business's outbox, provider and product events and feedback, queues `phoneNumber.releaseDeleted` per number and `privacy.deleteStoredObjects` per 500 files, writes a `business.deleted` audit row with the business's name, and deletes the `businesses` row, which cascades to everything but `audit_logs`, whose rows stay since migration `0152`; migration `0129`'s triggers refuse a root business or a delete by anyone but an active owner for this role, delete the business's OAuth grants and move anyone whose active business it was. Logs `business.deleted` and answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/tenancy.ts`, `packages/domain/src/server/affiliates.ts`, `apps/admin/src/components/onboarding-business-surface.tsx`, `apps/admin/src/hooks/use-active-business.ts`.

**`apps/admin/app/api/businesses/cancellation/route.ts`**

Since fork PR #102. Backs **Cancel account** on the Team page and the preview on `/{locale}/cancel-account`.

- `POST /api/businesses/cancellation`: `requireApiSession`, then the business from the query or `x-business-id` (400 `business_required`), never the active one. The body needs a nonblank `confirmName` (400 `confirmation_required`). The fixed-window limit `business-cancel-request` allows 5 tries an hour per person (429 `rate_limited` with `Retry-After`, or 503 `rate_limit_unavailable`), since each try sends two emails. It reads the person's dashboard language with the auth role, then `requestBusinessCancellation` (`packages/domain/src/server/businessCancellation.ts`) runs as an operator in one transaction under the team lock: 403 `forbidden` unless the caller is an active business_owner; 403 `other_businesses` unless it's their root and the only business they own; 400 `confirmation_mismatch` unless `confirmName` matches the name, spaces around it aside. It marks the business's pending requests `replaced`, stores a new `business_cancellation_requests` row with the token's SHA-256 and a 24-hour expiry, queues the owner's `cancellation_confirm` email and, when the brand has a `contactEmail` or `FEEDBACK_TO_EMAIL` is set, the inbox's `cancellation_request` email, and audits `business.cancellation_requested`. Logs `business.cancellation_requested`, and warns `business.cancellation_inbox_missing` without an inbox, with what to set in the line's `detail`. Answers 200 `{ email, expiresAt }`.
- `GET /api/businesses/cancellation`: No session needed. Reads `?token=` and answers `{ cancellation: null }` without one. Hashes it and calls `previewBusinessCancellation`, which finds the business through `app.resolve_business_by_cancellation` (migration `0130`) and reads the request as the system. Changes nothing. Answers 200 `{ cancellation }` with `businessName`, `email`, `expiresAt` and `state`, or null for an unknown token.

Related files: `packages/domain/src/server/businessCancellation.ts`, `apps/admin/src/lib/business-cancellation-limit.ts`, `apps/admin/src/components/live-team-surface.tsx`, `apps/admin/src/components/cancel-account-surface.tsx`.

**`apps/admin/app/api/businesses/cancellation/confirm/route.ts`**

Since fork PR #102. Backs **Cancel account** on `/{locale}/cancel-account`.

- `POST /api/businesses/cancellation/confirm`: `requireApiSession`. The body needs a nonblank `token` (400 `token_required`) and a `password` (400 `password_required`). The fixed-window limit `business-cancel` allows 10 tries an hour per person, counted before the password is checked with Better Auth's `verifyPassword` (400 `invalid_password`). `confirmBusinessCancellation` finds the business from the token's hash, never the active one: 404 `invalid_link`; 409 `already_canceled`; 410 `replaced` or `expired`; 403 `wrong_account` unless the caller asked. Then, as an operator in one transaction under the number, billing and team locks: 403 `forbidden` or `other_businesses` as above; 409 `number_in_progress`, `call_in_progress` or `checkout_open` as for a delete. It sets the business's active numbers to go back to Twilio in 30 days (`reclaim_reason` `cancellation`), but the shared text sender and any already set to go, queues `billing.revokeSubscription` for a live Polar subscription, marks the request `confirmed`, audits `business.canceled`, queues the inbox's `cancellation_completed` email, and last calls `app.cancel_business`, which sets `status` to `canceled` and moves anyone whose active business it was. Logs `business.canceled` and answers 200 `{ ok: true, businessName }`.

Related files: `packages/domain/src/server/businessCancellation.ts`, `apps/admin/src/lib/password-check.ts`, `apps/admin/src/components/cancel-account-surface.tsx`.

**`apps/admin/app/api/businesses/switch/route.ts`**

Switches the user's active business from the workspace switcher (`layout/workspace-switcher.tsx`) and, since fork PR #252, from the All businesses page and the onboarding step shell, all through `useSwitchBusiness`; requests that name no business then default to it.

- `POST /api/businesses/switch`: Any signed-in user who is an active member of the target: `requireApiSession`, then `requireBusinessMembership` inside `switchWorkspace` (`packages/domain/src/server/tenancy.ts`), else 403. Needs `businessId` in the body (400). Sets `users.activeBusinessId`, which `requireOperatorBusiness` falls back to when a request names no business. Answers 200 `{ ok: true, businessId }`.

Related files: `packages/domain/src/server/tenancy.ts`, `apps/admin/src/hooks/use-switch-business.ts`, `apps/admin/src/components/layout/workspace-switcher.tsx`, `apps/admin/src/components/live-all-businesses-surface.tsx`, `apps/admin/src/components/onboarding-route-shell.tsx`.

**`apps/admin/app/api/team/route.ts`**

Backs team settings (`live-team-surface.tsx`): lists members and invitations, invites people by email, changes roles, removes members and cancels invitations.

- `GET /api/team`: Any member: `withOperatorTransaction` with no `minimumRole`. Reads members through `app.list_business_members`, since RLS hides other users' rows, and every `business_invitations` row of the business, whatever its status. Changes nothing. Answers 200 `{ members, invitations }` with ISO `joinedAt` and `invitedAt`.
- `POST /api/team`: Requires business_admin or higher, checked by `requireBusinessAdmin` inside `inviteMember` (`packages/domain/src/server/tenancy.ts`); the route runs `requireApiSession`. Takes `businessId` from the body, `?businessId=` or `x-business-id`, and needs `email` and a `role` of business_admin, scheduler or viewer. `enforceFixedWindow` allows 20 invitations per user per hour (429; 503 when Redis is missing in production or fails). Inserts a `business_invitations` row valid for seven days, audits `team.invitation_created` and queues an `email.send` outbox event in the inviter's language. Answers 201 `{ invitationId, token }`.
- `PATCH /api/team`: Requires business_admin or higher, checked inside `updateMemberRole` (tenancy.ts). Needs `?businessId=` or `x-business-id`, `membershipId` and a `role` of business_admin, scheduler or viewer (400). Under the team lock it changes the role, refusing the last owner, revokes the member's API keys when the new role is below business_admin and audits `team.member_updated`; the role the member already has changes and audits nothing. Answers 200 `{ ok: true }`.
- `DELETE /api/team`: Requires business_admin or higher, checked inside `removeMember` or `revokeInvitation` (tenancy.ts). Needs `?businessId=` or `x-business-id` and a `membershipId` or `invitationId` (400). Removing a member, never the last owner, revokes the pending invitations they sent or received and their API keys, audits `team.member_removed` and marks the membership `removed`; otherwise the pending invitation becomes `revoked` and `team.invitation_revoked` is audited. Answers 200 `{ ok: true }`. Every team change's audit row is written by the domain function that makes it, the same for the v1 API ([team audit rows](../features/multitenancy.md#know-what-the-audit-log-says-about-the-team)).

Related files: `packages/domain/src/server/tenancy.ts`, `apps/admin/src/lib/fixed-window-limit.ts`, `apps/admin/src/components/live-team-surface.tsx`.

**`apps/admin/app/api/team/accept/route.ts`**

Backs the accept-invite page (`accept-invite-surface.tsx`): previews an invitation from its link token, then adds the signed-in user to the business or hands the business over to them.

- `GET /api/team/accept`: No session needed. Reads `?token=` and answers `{ invitation: null }` without one. Hashes it with SHA-256 and calls `previewInvitation` (`packages/domain/src/server/tenancy.ts`), which finds the business through `app.resolve_business_by_invitation`, whatever the invitation's state since migration `0120` (fork PR #93), so an expired link shows as expired. Changes nothing. Answers 200 `{ invitation }` with `businessName`, `email`, `expired` and `status`, or null for an unknown token.
- `POST /api/team/accept`: Any signed-in user: `requireApiSession`. Hashes the body's `token` and calls `acceptInvitation` (tenancy.ts). The session email must be verified and match the invitation (403); a claim link whose sender is no longer an owner answers 409. It marks the invitation accepted, adds the membership with the invited role and audits `team.invitation_accepted`. A claim link first checks the user's business limit, as `POST /api/businesses` does, not counting this business but counting its plan: at the limit it answers 409 `business_limit` and the invitation stays pending. Otherwise it makes the user owner, removes the sender with their invitations and API keys (audited as `team.member_removed` with `reason: "handover"`), turns off their webhooks and calendars and switches the active business. Answers 200 `{ businessId, role }`, plus `turnedOff` after a handover.

Related files: `packages/domain/src/server/tenancy.ts`, `apps/admin/src/components/accept-invite-surface.tsx`.

### Home and activity

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/dashboard` | Home: 30-day totals against the 30 days before, calls per month, recent calls, items that need action, upcoming appointments | Member | `apps/admin/app/api/dashboard/route.ts` |
| GET | `https://demo.alloplace.com/api/activation` | Whether the receptionist is ready: plan, number, test calls heard, website import | Member | `apps/admin/app/api/activation/route.ts` |
| GET | `https://demo.alloplace.com/api/setup` | The setup guide's steps and where each stands | Admin+ | `apps/admin/app/api/setup/route.ts` |
| PATCH | `https://demo.alloplace.com/api/setup` | Skip a setup guide step, or bring it back (`stepId`, `skipped`) | Admin+ | `apps/admin/app/api/setup/route.ts` |
| GET | `https://demo.alloplace.com/api/analytics` | Analytics for a period: `days` (default 30), or `from` and `to`, and `granularity` (`hour`, `day`, `week`, `month` or `year`) | Member | `apps/admin/app/api/analytics/route.ts` |
| GET | `https://demo.alloplace.com/api/realtime` | Live updates for the dashboard as Server-Sent Events. Needs `?businessId=` and `REDIS_URL` (503 without it); 12 streams per account (429 above that). | Member | `apps/admin/app/api/realtime/route.ts` |

#### Entry files

**`apps/admin/app/api/dashboard/route.ts`**

Feeds the dashboard home (`live-overview-surface.tsx`): 30-day KPIs against the 30 days before, a 12-month call chart, recent calls, items needing action and upcoming appointments.

- `GET /api/dashboard`: Any member: `withOperatorTransaction` with no `minimumRole`. Runs `dashboardAggregatesQuery` (`packages/db/src/dashboard-aggregates.ts`) for period counts, average durations and monthly buckets, then `listRecentCalls`, which leaves out archived calls, and `listUpcomingAppointments` (five each, `packages/domain/src/server/operatorActivity.ts`), a count of calls with status `started`, `listHandoffConversations` (open `human_handoff` conversations, without archived ones since fork PR #108; operatorActivity.ts) and `listOpenVoiceFollowUps` (voice.ts). Changes nothing. Answers 200 `{ businessId, kpis, liveCalls, monthlyCalls, recentCalls, actionRequired, upcoming }`; `actionRequired` merges follow-ups and hand-offs, newest six.

Related files: `packages/db/src/dashboard-aggregates.ts`, `packages/domain/src/server/operatorActivity.ts`, `packages/domain/src/server/voice.ts`, `apps/admin/src/components/live-overview-surface.tsx`.

**`apps/admin/app/api/activation/route.ts`**

Feeds the dashboard activation card (`dashboard-activation-card.tsx`): what the agent learned from the website, whether the operator has heard a test call, and whether the business can answer real phone calls yet.

- `GET /api/activation`: Any member: `withOperatorTransaction` with no `minimumRole`. In that transaction it reads the business's `deploymentMode`, the `billing_accounts` plan, the limits of the plan in force (`loadBusinessPlanLimits`) and any active `phone_numbers` row with no reclaim scheduled, then calls `countOperatorTestCallsHeard` and `currentWebsiteIngestion` (`packages/domain/src/server/activation.ts`). Changes nothing. Answers 200 `{ deploymentMode, plan, numberIncluded, hasDedicatedNumber, completedWebCalls, websiteImport }`, where `numberIncluded` says whether the plan in force includes a number (a promo plan can include none, and a catalog can give Free one); `websiteImport` holds the crawl's status, URL and imported and indexed counts, or null.

Related files: `packages/domain/src/server/activation.ts`, `apps/admin/src/components/dashboard-activation-card.tsx`.

**`apps/admin/app/api/setup/route.ts`**

Feeds the setup guide card on the dashboard and the setup guide page with the steps left after onboarding, and lets an admin skip a step or bring it back.

- `GET /api/setup`: Requires business_admin or higher, through `minimumRole` on `withOperatorTransaction`. `loadSetupGuideInTransaction` (`packages/domain/src/server/activation.ts`) rates `fullScan`, `sources`, `testCall` and `phoneNumber` as `complete`, `skipped` or `needs setup` from the website crawl, uploaded documents, heard test calls, active numbers and `businesses.setupGuideSkippedSteps`. Changes nothing. Answers 200 `{ steps }`, each with `id`, an English `name` and `description`, `status`, and `documentId` for `fullScan`.
- `PATCH /api/setup`: Requires business_admin or higher, through `minimumRole` on `withOperatorTransaction`. Needs a known `stepId` and a boolean `skipped` (400). `updateSetupGuideSkippedStepsInTransaction` (activation.ts) locks the business row and adds or removes the step in `setupGuideSkippedSteps`. A missing business answers 404. Answers 200 `{ skippedSteps }`.

Related files: `packages/domain/src/server/activation.ts`, `apps/admin/src/components/live-setup-guide-surface.tsx`, `apps/admin/src/components/dashboard-setup-guide-card.tsx`.

**`apps/admin/app/api/analytics/route.ts`**

Supplies the Analytics screen (`live-analytics-surface.tsx`) with call, appointment and message totals, a time series, call outcomes, channels and agent response time, each compared with the previous period of the same length.

- `GET /api/analytics`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `getAnalytics` (`packages/domain/src/server/analytics.ts`). Reads `days` (default 30, clamped to 1 to 365), `from`, `to` and `granularity` (`hour`, `day`, `week`, `month` or `year`; default `day`). The range must be positive and at most 20, 366, 3493 or 3660 days depending on granularity; the comparison period is the same length just before `from`. Changes nothing. Answers 200 with `calls`, `appointments` and `messages` (current and previous), `averageCallDurationSeconds`, `agentResponseSeconds`, `series`, `outcomes` and `channels`.

Related files: `packages/domain/src/server/analytics.ts`, `apps/admin/src/components/live-analytics-surface.tsx`.

**`apps/admin/app/api/realtime/route.ts`**

The Server-Sent Events stream the dashboard opens per business through `subscribeRealtimeQuery` (`apps/admin/src/lib/realtime-query.ts`), so screens refetch when calls, messages, appointments, rules or knowledge change.

- `GET /api/realtime`: Any member: needs `?businessId=` (plain-text 400), then `withOperatorTransaction` checks membership. Without `REDIS_URL` it answers plain-text 503. An account already holding `MAX_STREAMS_PER_USER` streams (12, `apps/admin/src/lib/realtime-subscriber.ts`) gets a plain-text 429 asking it to close a dashboard tab; the place is given back when a stream ends. Otherwise it returns a `text/event-stream` listening on `<REDIS_PREFIX>:realtime:<businessId>`, where the worker's `realtime.publish` jobs and voice presence publish. It sends `ready` once subscribed, each event that `parseRealtimeMessage` (`apps/admin/src/lib/realtime.ts`) accepts for this business, with its `id`, type and JSON, and `ping` to the browser every 15 seconds. A Redis drop or a client abort closes it.

**One Redis connection per admin process (fork PR #196, AUDIT-011).** Every stream used to open its own ioredis connection and ping Redis on its own timer, so ten open tabs meant ten connections and ten pingers. `apps/admin/src/lib/realtime-subscriber.ts` now holds one connection for the whole process: the first stream on a channel subscribes, the last one unsubscribes, and the connection is dropped when no channel is left. Redis is pinged once per process, not once per stream, and a dropped connection or a failed ping ends every stream on it so the browsers reconnect. The browser's own back-off (`subscribeRealtimeQuery`) is spread by up to half the wait again, so a redeploy doesn't bring every tab back at the same instant.

Related files: `apps/admin/src/lib/realtime-subscriber.ts`, `apps/admin/src/lib/realtime.ts`, `apps/admin/src/lib/realtime-query.ts`, `apps/worker/src/handlers.ts`, `packages/contracts/src/index.ts`.

### Calls

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/calls` | List calls that aren't archived (`search`, `limit`, `offset`, and `receptionist` for one receptionist's) | Member | `apps/admin/app/api/calls/route.ts` |
| GET | `https://demo.alloplace.com/api/calls/active` | How many calls are live right now | Member | `apps/admin/app/api/calls/active/route.ts` |
| GET | `https://demo.alloplace.com/api/calls/{callId}` | One call: transcript, recording state, follow-ups | Member | `apps/admin/app/api/calls/[callId]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/calls/{callId}` | Mark a call's follow-ups done (`action: complete_follow_up`; `inboxItemId` for just one), archive or restore the call (`action: archive` or `restore`), translate its turns still waiting (`action: translate`, on `develop/r3`), or block or unblock the caller's number (`action: block_caller` or `unblock_caller`, on `develop/r3`) | Scheduler+ for follow-ups and translating; Admin+ to archive or restore, and to block or unblock | `apps/admin/app/api/calls/[callId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/calls/{callId}` | Delete an ended call for good, with its transcript, recording, summary, follow-ups and the messages taken during it, and its caller's contact when that has no number, no email and nothing else (on `develop/r3`) | Admin+ | `apps/admin/app/api/calls/[callId]/route.ts` |
| GET | `https://demo.alloplace.com/api/calls/{callId}/recording` | A short-lived link to download the recording (409 while it isn't ready, 410 once expired) | Member | `apps/admin/app/api/calls/[callId]/recording/route.ts` |

#### Entry files

**`apps/admin/app/api/calls/route.ts`**

Lists calls, newest first, with search and paging for the Calls screen (`live-calls-surface.tsx`).

- `GET /api/calls`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `listCalls` (`packages/domain/src/server/voice.ts`). Reads `limit` (default 50, clamped to 1 to 100), `offset` and `search`, which matches contact name or phone, conversation summary, disposition, provider call ID and the latest transcript line. Leaves out archived calls (`calls.archived_at` set), from the count too. Since fork PR #129, `receptionist=<id>` keeps the calls that receptionist answered, which every call names (400 `invalid_receptionist` for something that isn't an id). Changes nothing. Answers 200 `{ calls, pagination }`: each call with status, transport, outcome, times, duration, contact, `recordingState`, `transcriptPreview` and `receptionist` (`id`, `name`), and `pagination` with `limit`, `offset`, `total` and `hasNext`. Since fork PR #192 that shape is the query's own: `listCalls` returns it without an annotation, `CallListPage` and `CallListItem` are taken from it, and the Calls page types its rows as `Jsonified<CallListItem>` (`@lobbystack/shared`), which turns each `Date` into the ISO string JSON sends. The call page does the same with `CallDetail`. So a renamed or removed column stops the build instead of emptying a cell (AUDIT-018).

Related files: `packages/domain/src/server/voice.ts`, `apps/admin/src/components/live-calls-surface.tsx`.

**`apps/admin/app/api/calls/active/route.ts`**

Counts calls in progress for the live indicator on the Calls screen, from the voice presence entries the worker keeps in Redis.

- `GET /api/calls/active`: Any member: `withOperatorTransaction` with no `minimumRole`. Reads the business's presence set from Redis (`REDIS_URL`) with `getVoicePresenceCallIds` (`packages/jobs/src/voicePresence.ts`). For listed calls whose `calls.endedAt` is set, `removeCompletedVoicePresence` drops the entry and publishes a `call.updated` event on the business's realtime channel. Then `countActiveVoiceCalls` counts the remaining entries. Answers 200 `{ active }`. While no worker's heartbeat is fresh, or a call's own entry has gone stale, there is no count: `countActiveVoiceCalls` throws `VoicePresenceUnavailableError` and the route answers 503 `live_presence_unavailable`, which the Calls page shows as "Live status unavailable". It logs `calls.live_presence_unavailable` at most once a minute for each admin process. Before fork PR #213 this was a 500 reported as a server error for every request, one every 5 seconds for each open Calls page. A failure of Redis itself is still a 500.

Related files: `packages/jobs/src/voicePresence.ts`, `apps/admin/src/components/live-calls-surface.tsx`.

**`apps/admin/app/api/calls/[callId]/route.ts`**

Serves one call's detail page (`live-call-detail-surface.tsx`) and lets the team mark the call's follow-up messages and requests done, and owners and admins archive, block or delete the call.

- `GET /api/calls/{callId}`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `getCallDetail` (`packages/domain/src/server/voice.ts`). A non-UUID or unknown `callId` answers 404 `not_found`. Changes nothing. Answers 200 `{ call, contact, outcome, timeline, transcript, recording, appointments, followUpTasks }`; `call.archivedAt` is set for an archived call, which still opens, `call.receptionist` (fork PR #129) names the receptionist that answered, and `recording` gives its state and, when present, the storage object ID, content type and retention date. On `develop/r3`, `contact.blockedBy` says who blocked the caller's number while it is blocked, `team` or `receptionist`, from the latest `contact.blocked` row in `audit_logs`, and null for a block from before those rows; each `transcript` turn carries `translation`, `translationLocale` and `sourceLocale`, and `translation` says the business's translation language (`locale`, null for Off), how many final turns wait for a translation into it (`pending`) and whether **Translate** is offered (`requestable`, once the call's summary job has run and turns still wait).
- `PATCH /api/calls/{callId}`: Needs `action` set to `complete_follow_up`, `archive`, `restore` or, on `develop/r3`, `translate`, `block_caller` or `unblock_caller` (400); `translate` needs scheduler or higher (`requestCallTranslation`, `packages/domain/src/server/conversationTranslations.ts`), queues a `conversation.translate` job for the turns still waiting, at most one a minute for each call, and answers 200 `{ queued }`, false when none wait or translation is off (404 for an unknown call); an `inboxItemId` must be a UUID (400 `invalid_request`); a non-UUID `callId` answers 404 `not_found`.
  - `complete_follow_up` requires scheduler or higher, checked inside `completeVoiceFollowUpTasks` (voice.ts). Without `inboxItemId` it sets every open `voice_message` item of the call in `inbox_items` to `done`; with one, only that request, or all the call's open plain messages when it names a message. Answers 200 `{ completed }`, the number closed (0 for an unknown item).
  - `archive` and `restore` require business_admin or higher, checked inside `setCallArchived` (voice.ts), 403 `forbidden` otherwise. `archive` sets `calls.archived_at`, keeping the first time when the call is already archived, and `restore` clears it; nothing else changes and nothing is deleted. Each writes `call.archived` or `call.restored` to `audit_logs` with the user and publishes `call.updated` on the business's realtime channel. Answers 200 `{ archivedAt }`, or 404 `not_found` for a call the business doesn't have.
  - `block_caller` and `unblock_caller`, on `develop/r3`, require business_admin or higher, checked inside `setCallCallerBlocked` (`packages/domain/src/server/callBlocking.ts`), 403 `forbidden` otherwise. They set or clear the caller's contact's `operatorBlockedAt` through `setContactBlockInTransaction` (`packages/domain/src/server/contacts.ts`), which keeps the first time when the number is already blocked and changes nothing then. A change adds a `manual_blocked` or `manual_unblocked` row to `sms_consent_events`, writes `contact.blocked` or `contact.unblocked` to `audit_logs` with the user, `source: "call_page"` and the `callId` but not the number, and publishes `conversation.updated` for the contact and `call.updated` for the call. A website call, or a contact with no number, answers 409 `caller_has_no_number`; blocking one of the business's own numbers (`phone_numbers`, not reclaimed) or a staff member's or receptionist's transfer number, compared by digits, answers 409 `own_number`. Answers 200 `{ contactId, blockedAt }`, or 404 `not_found` for a call the business doesn't have.
- `DELETE /api/calls/{callId}`: On `develop/r3`. Requires business_admin or higher, checked inside `deleteCall` (`packages/domain/src/server/callDeletion.ts`), 403 `forbidden` otherwise. A non-UUID or unknown `callId` answers 404 `not_found`. A call with no `endedAt` whose status is `started`, `in_progress`, `open` or `allocating` answers 409 `call_in_progress`. Otherwise, in one transaction, it deletes the call's `inbox_items`, its voice conversation (with its messages, sessions and summary) unless another call shares it, its `conversation_sessions` row and the `calls` row, whose transcript and AI traces cascade; queues `privacy.deleteRecording` with `source: "manual"` when the call has a recording, so the worker deletes the file after the commit; deletes the caller's contact when it has no phone, no email and no other call, conversation or appointment; writes `call.deleted` (and `contact.deleted`) to `audit_logs` with the user and `source: "call_page"`; and publishes `call.updated` with `deleted: true` and the contact's `conversation.updated`. Billing usage, cost records and audit rows stay. Answers 200 `{ callId, contactId, contactDeleted }`.

Related files: `packages/domain/src/server/voice.ts`, `packages/domain/src/server/callDeletion.ts`, `apps/admin/src/components/live-call-detail-surface.tsx`, `apps/admin/src/components/call-delete.tsx`.

**`apps/admin/app/api/calls/[callId]/recording/route.ts`**

Gives the Calls list and the call detail page a short-lived link for playing a call recording.

- `GET /api/calls/{callId}/recording`: Any member: `requireOperatorBusiness`, then membership checks inside `getCallDetail` (`packages/domain/src/server/voice.ts`) and `createObjectDownload` (`packages/domain/src/server/storage.ts`). A non-UUID or unknown call answers 404 `not_found`. A recording that is not available answers 410 `recording_expired` when expired, else 409 `recording_<state>`. Otherwise the storage backend from `getStorageProvider()` (`apps/admin/src/lib/storage.ts`) signs a download URL valid for 300 seconds. Changes nothing. Answers 200 `{ url, fileName, contentType, length }`.

Related files: `packages/domain/src/server/voice.ts`, `packages/domain/src/server/storage.ts`, `apps/admin/src/lib/storage.ts`.

### Messages

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/messages` | Conversations, newest first, one row each, without archived ones or, with `archived=true`, only those (`search`, `channel` = `sms` or `web_chat`, `receptionist`, `limit`, `offset`), or one whole conversation with `?conversationId=` | Member | `apps/admin/app/api/messages/route.ts` |
| POST | `https://demo.alloplace.com/api/messages` | Send a reply in a conversation (`channel` `sms`, `web_chat`, or `dashboard` by default). Needs `businessId`. | Scheduler+ | `apps/admin/app/api/messages/route.ts` |
| GET | `https://demo.alloplace.com/api/messages/{messageId}/media/{index}` | One picture or file a customer's text came with, `index` 0 to 9, passed on from Twilio: a picture to show, anything else to download (on `develop/sms`, fork PR #357) | Member | `apps/admin/app/api/messages/[messageId]/media/[index]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/messages` | Take a conversation over from the AI, or give it back (`automationState` = `human_handoff` or `ai_active`), archive or restore it (`action` = `archive` or `restore`, Admin+), or translate its messages still waiting (`action` = `translate`, on `develop/r3`). Needs `businessId`. | Scheduler+; Admin+ to archive | `apps/admin/app/api/messages/route.ts` |

#### Entry files

**`apps/admin/app/api/messages/route.ts`**

Backs the Messages screen (`live-messages-surface.tsx`): the conversation list and threads for texts and website chats, team replies, and handing a conversation between the AI and the team.

- `GET /api/messages`: Any member: `withOperatorTransaction` with no `minimumRole`; a non-UUID `conversationId` answers 400. With one, returns that thread's newest 500 messages oldest first, failed texts with a `failureReason`, plus `newerConversationId` (`findNewerWidgetChatInTransaction`) for a closed website chat and `smsReplyHold` (`loadSmsReachInTransaction`, `packages/domain/src/server/sms.ts`) for other channels. Without one, returns each conversation's latest message, newest first, filtered by `channel` (`web_chat` or `sms`) and `search`, paged by `limit` (1 to 100) and `offset`, as `{ messages, hasNext }`. Archived conversations are left out, and `archived=true` returns only them (fork PR #108). On `develop/sms` (fork PR #335), each thread message carries `aiGenerated`, and the thread `textReplies`, true for a text conversation while both of the receptionist's switches for texts are on (`textRepliesOnInTransaction`). Since fork PR #129, `receptionist=<id>` keeps the conversations that receptionist answered (400 `invalid_receptionist` for something that isn't an id). Each row and thread message carries the conversation's `archivedAt`, and its `receptionistId` and `receptionistName`, which every conversation has. On `develop/r3`, each message also carries `translation`, `translationLocale` and `sourceLocale`, a thread's messages `translationPending`, true while a message's translation is on its way for up to two minutes by the server's clock, and a thread `translation` `{ locale, requestable }`, the business's translation language and whether a message has waited longer than that (`loadThreadTranslationStateInTransaction`). Changes nothing.
- `POST /api/messages`: Requires scheduler or higher, checked inside `appendMessage` (`packages/domain/src/server/conversations.ts`). Needs `?businessId=` or `x-business-id`, `conversationId` and `body` (400) before `requireApiSession` runs. The domain refuses an unknown conversation (404 `not_found`), a closed website chat (409 `chat_closed`) or a text that cannot reach the contact (409 `sms_<reason>`), saves a queued outbound `messages` row and queues `realtime.publish`, plus `sms.send` when `channel` is `sms`. A `web_chat` reply takes the chat over from the AI. `channel` defaults to `dashboard`. Answers 201 `{ messageId }`.
- `PATCH /api/messages`: Requires scheduler or higher, checked inside `setAutomationState` (conversations.ts). Needs `?businessId=` or `x-business-id`, `conversationId` and an `automationState` of `ai_active` or `human_handoff` (400) before `requireApiSession` runs. Taking over a closed website chat answers 409 `chat_closed`. Otherwise it updates the conversation's automation fields, clears `teamRequestedAt` and queues `realtime.publish`. Answers 200 `{ ok: true }`. On `develop/r3`, `action` `translate` with a `conversationId` UUID (400) needs scheduler or higher (`requestConversationTranslation`), queues a `conversation.translate` job for the messages still waiting, at most one a minute for each conversation, and answers 200 `{ queued }`, false when none wait or translation is off (404 for an unknown conversation).
  - Since fork PR #108, `action` `archive` or `restore` instead archives or restores the conversation: it needs `businessId` and a UUID `conversationId` (400), then business_owner or business_admin, checked inside `setConversationArchived` (conversations.ts; 403 `forbidden`). It sets or clears `conversations.archived_at` (archiving again keeps the first time), writes `audit_logs` (`conversation.archived` or `conversation.restored`) and queues a `conversation.updated` realtime event. Answers 200 `{ archivedAt }`, or 404 `not_found` when the business has no such conversation. Nothing is deleted, and a new message in the conversation clears `archived_at` by itself.

Related files: `packages/domain/src/server/conversations.ts`, `packages/domain/src/server/sms.ts`, `apps/admin/src/components/live-messages-surface.tsx`.

On `develop/sms`, since fork PR #357, a text thread's messages also carry `media`, the type of each picture or file a customer's text came with (`[{ contentType }]`, empty once the text's content expired), never where Twilio keeps them, and each list row carries `mediaType`, its latest message's first file's type, which the list shows as **Attachment: Photo** or **Attachment: Document** for a text without words ([see the pictures people text](../features/sms.md#see-the-pictures-people-text)).

**`apps/admin/app/api/messages/[messageId]/media/[index]/route.ts`**

On `develop/sms` (fork PR #357). Passes on one picture or file a customer texted, for the thread in **Messages** (`TextFiles` in `live-messages-surface.tsx`).

- `GET /api/messages/{messageId}/media/{index}`: Any member: `withOperatorTransaction` with no `minimumRole`. A `messageId` that isn't a UUID or an `index` that isn't one digit answers 404 `not_found`, as does a file the business's inbound text doesn't have or one whose text's content expired (`loadTextMediaInTransaction` in `packages/domain/src/server/textMedia.ts`). Without Twilio's variables it answers 503 `twilio_unavailable`. Otherwise `fetchMessageMedia` (`packages/providers/src/twilio/twilioProvider.ts`) fetches the file from Twilio's API by the text's message SID and the file's media SID, with the deployment's API key or account SID and auth token, within 15 seconds: 413 `media_too_large` past 10 MB (`TEXT_MEDIA_MAX_BYTES`), 410 `media_gone` when Twilio answers 404, and 502 with an error ID when it fails. A JPEG, PNG, GIF or WebP picture goes back as itself, inline; anything else as `application/octet-stream`, as an attachment named `file-1.vcf` and so on. Since fork PR #363, each fetch counts against two hourly limits in Redis (`enforceFixedWindow`, windows on the clock hour): 600 a person and 3,000 a business, past which it answers 429 `rate_limit_user_hour` or `rate_limit_business_hour` with `Retry-After` set to the hour's end, and 503 `rate_limit_unavailable` when Redis can't count in production. They come after the 404 and the 503 for Twilio, so a file that isn't there counts nothing. Each answer has `cache-control: private, no-store` (since fork PR #363; it was `private, max-age=3600`), so neither the browser nor anything between keeps a customer's picture, `x-content-type-options: nosniff`, `content-security-policy: default-src 'none'; sandbox` and `cross-origin-resource-policy: same-origin`.

Related files: `packages/contracts/src/index.ts` (`twilioInboundMedia`), `packages/shared/src/textMedia.ts`, `apps/worker/src/textMediaDeletion.ts`.

### Contacts

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/contacts` | List contacts (`search`, `limit`, `offset`; `blocked=true` for blocked ones only, on `develop/r3`) | Member | `apps/admin/app/api/contacts/route.ts` |
| GET | `https://demo.alloplace.com/api/contacts/{contactId}` | One contact and their history | Member | `apps/admin/app/api/contacts/[contactId]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/contacts/{contactId}` | Block or unblock the contact, its calls and texts (`smsBlocked`) | Admin+ | `apps/admin/app/api/contacts/[contactId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/contacts/{contactId}` | Delete the contact, with its calls when it has no number and no email (on `develop/r3`) | Admin+ | `apps/admin/app/api/contacts/[contactId]/route.ts` |
| PUT | `https://demo.alloplace.com/api/contacts/{contactId}/passcode` | Set the contact's keypad PIN for appointment changes (4 to 8 digits; easy guesses refused) | Admin+ | `apps/admin/app/api/contacts/[contactId]/passcode/route.ts` |
| DELETE | `https://demo.alloplace.com/api/contacts/{contactId}/passcode` | Remove the keypad PIN | Admin+ | `apps/admin/app/api/contacts/[contactId]/passcode/route.ts` |

#### Entry files

**`apps/admin/app/api/contacts/route.ts`**

Lists contacts with activity counts and channels for the Contacts screen (`live-contacts-surface.tsx`), with search and paging.

- `GET /api/contacts`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `listContacts` (`packages/domain/src/server/contacts.ts`). Reads `search` (name, phone or email), `limit` (default 50, clamped to 1 to 100) and `offset`, and on `develop/r3` `blocked`, which with `true` lists only contacts whose `operatorBlockedAt` is set. Orders by latest interaction across calls, messages and past appointments. Changes nothing. Answers 200 `{ contacts, pagination }`: each contact with SMS consent and block fields, `callCount`, `messageCount`, `appointmentCount` and `channels`.

Related files: `packages/domain/src/server/contacts.ts`, `apps/admin/src/components/live-contacts-surface.tsx`.

**`apps/admin/app/api/contacts/[contactId]/route.ts`**

Backs the contact detail page and the Contacts list actions: reads one contact's history, blocks or unblocks the contact, its calls and its texts, and deletes a contact that has no history, or one with no number and no email together with its calls.

- `GET /api/contacts/{contactId}`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `getContactDetail` (`packages/domain/src/server/contacts.ts`). Changes nothing. Answers 200 `{ contact, channels, passcode, calls, messages, appointments, activityCounts }` with the latest 25 calls, archived ones included with their `archivedAt`, 50 messages and 25 appointments; `passcode` only says whether a PIN is set and locked.
- `PATCH /api/contacts/{contactId}`: Requires business_admin or higher, checked inside `setContactSmsManualBlock` (`packages/domain/src/server/sms.ts`). Needs a boolean `smsBlocked` (400). Sets or clears `contacts.operatorBlockedAt` and, for a contact with a phone, adds a `manual_blocked` or `manual_unblocked` row to `sms_consent_events`. On `develop/r3` it goes through `setContactBlockInTransaction` (`packages/domain/src/server/contacts.ts`), like the call page's **Block number**: a request that changes nothing writes nothing, and a change also writes `contact.blocked` or `contact.unblocked` to `audit_logs` with `source: "contacts"` and publishes `conversation.updated`. An unknown contact answers 404. Answers 200 `{ contactId, smsBlocked }`.
- `DELETE /api/contacts/{contactId}`: Requires business_admin or higher, checked inside `deleteContact` (contacts.ts). On `develop/r3`, a contact with no phone and no email first loses its calls, each deleted as `DELETE /api/calls/{callId}` deletes one (`deleteCallInTransaction`, `source: "contact"`), and 409 `call_in_progress` while one hasn't ended. Answers 409 `contact_has_history` when calls, conversations (including chats of linked widget visitors) or appointments still reference the contact, and then nothing is deleted; otherwise deletes the `contacts` row, writes `contact.deleted` to `audit_logs` with the user and how many calls went, and queues `realtime.publish`. An unknown contact answers 404. Answers 200 `{ ok: true, behavior }` with `deleted`.

Related files: `packages/domain/src/server/contacts.ts`, `packages/domain/src/server/sms.ts`, `apps/admin/src/components/live-contact-detail-surface.tsx`, `apps/admin/src/components/live-contacts-surface.tsx`.

**`apps/admin/app/api/contacts/[contactId]/passcode/route.ts`**

Sets or removes a contact's keypad PIN, which callers enter to verify appointment changes, from the contact detail page (`contact-passcode-section.tsx`).

- `PUT /api/contacts/{contactId}/passcode`: Requires business_admin or higher, checked inside `setContactPasscode` (`packages/domain/src/server/contactPasscodes.ts`). `passcode` must be 4 to 8 digits (400 `invalid_passcode`) and not guessable (400 `guessable_passcode`). Upserts a hash in `contact_passcodes`, which also clears a lock, and writes a `contact.passcode_set` row to `audit_logs`. An unknown contact answers 404. Answers 200 `{ contactId, passcode }` with `setAt` and `locked: false`, never the PIN.
- `DELETE /api/contacts/{contactId}/passcode`: Requires business_admin or higher, checked inside `removeContactPasscode` (contactPasscodes.ts). Deletes the `contact_passcodes` row and, when one existed, writes a `contact.passcode_removed` audit log. An unknown contact answers 404. Answers 200 `{ contactId, passcode: null }`.

Related files: `packages/domain/src/server/contactPasscodes.ts`, `apps/admin/src/components/contact-passcode-section.tsx`.

### Appointments

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/appointments` | Current appointments | Member | `apps/admin/app/api/appointments/route.ts` |
| POST | `https://demo.alloplace.com/api/appointments/{appointmentId}/cancel` | Cancel an appointment (409 when already cancelled) | Scheduler+ | `apps/admin/app/api/appointments/[appointmentId]/cancel/route.ts` |

#### Entry files

**`apps/admin/app/api/appointments/route.ts`**

Lists the appointments that have not ended and are not cancelled for the Appointments screen (`live-appointments-surface.tsx`).

- `GET /api/appointments`: Any member: `withOperatorTransaction` with no `minimumRole`. Calls `listCurrentAppointments` (`packages/domain/src/server/operatorActivity.ts`) with the current time: up to 100 appointments whose end is still ahead and whose status is not `canceled`, earliest start first, joined with contact, service and staff names. Changes nothing. Answers 200 `{ appointments }`, each with start, end, time zone, status, source channel and calendar sync state.

Related files: `packages/domain/src/server/operatorActivity.ts`, `apps/admin/src/components/live-appointments-surface.tsx`.

**`apps/admin/app/api/appointments/[appointmentId]/cancel/route.ts`**

Lets an operator cancel one appointment from the Appointments screen or the dashboard home (`cancel-appointment-button.tsx`).

- `POST /api/appointments/{appointmentId}/cancel`: Requires scheduler or higher, checked by `requireBusinessMembership` inside `cancelAppointment` (`packages/domain/src/server/booking.ts`); `requireOperatorBusiness` picks the business. A non-UUID `appointmentId` answers 400 `invalid_request`. The domain closes open caller cancellation requests in `inbox_items`, sets the appointment `canceled`, writes `audit_logs`, skips pending reminders, queues a cancellation text for a future appointment (`notification.dispatch`), `calendar.syncAppointment` and `realtime.publish`, and emits the `appointment.cancelled` webhook event. Unknown answers 404 `not_found`; already cancelled answers 409 `already_cancelled`. Answers 200 `{ appointmentId, status }` with `canceled`.

Related files: `packages/domain/src/server/booking.ts`, `apps/admin/src/components/cancel-appointment-button.tsx`.

### Receptionists

Since fork PR #129 a business can have several receptionists ([receptionists](../features/receptionists.md)). These routes back the Receptionists page and every receptionist dropdown, multiselect and filter.

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/receptionists` | A page of the receptionists that aren't archived, or with `view=archived` the archived ones (`status`, `search`, `page`, `pageSize` up to 50), each with its own `location` or `null` and, since fork PR #317, its own `hours` or `null`, with the plan's allowance and, since fork PR #315 on `develop/locations`, `businessPageAddress`: the business page's country and whether receptionists without a location give its address | Member | `apps/admin/app/api/receptionists/route.ts` |
| POST | `https://demo.alloplace.com/api/receptionists` | Add a receptionist (`name`; optional `description`, `handle`, `locale`, `knowledgeScope`, `listed`, `copyFromId` and, on `develop/locations`, `location` and, since fork PR #317, `hours`, a week of its own), with the settings of the one it copies, never its location or hours (answers 201) | Admin+ | `apps/admin/app/api/receptionists/route.ts` |
| PATCH | `https://demo.alloplace.com/api/receptionists/{receptionistId}` | Change a receptionist's name, "What it helps with" (`description`), page address (`handle`), language, knowledge or listing, and on `develop/locations` its `location`, as the fields that change, merged into the stored ones (`null` removes it), and, since fork PR #317, its whole week of `hours` (`null` gives it the business's), in one transaction | Admin+ | `apps/admin/app/api/receptionists/[receptionistId]/route.ts` |
| POST | `https://demo.alloplace.com/api/receptionists/{receptionistId}` | Pause, resume, archive, restore or make it the default (`action`) | Admin+ | `apps/admin/app/api/receptionists/[receptionistId]/route.ts` |
| GET | `https://demo.alloplace.com/api/receptionists/choices` | The receptionists that aren't archived, the default first, then in the business's order, and on `develop/locations` each one's `street`, which QR signs name, and `addressKey`, which the dialog's same-address warning compares, both `null` without a street | Member | `apps/admin/app/api/receptionists/choices/route.ts` |
| PUT | `https://demo.alloplace.com/api/receptionists/order` | Order them after the default: `{ "order": "alphabetical" }`, or every one that isn't archived in `receptionistIds` | Admin+ | `apps/admin/app/api/receptionists/order/route.ts` |
| PUT | `https://demo.alloplace.com/api/receptionists/listed` | Choose the receptionists the business page lists (`receptionistIds`; the default always is) | Admin+ | `apps/admin/app/api/receptionists/listed/route.ts` |

#### Entry files

**`apps/admin/app/api/receptionists/route.ts`**

The Receptionists page's list, and adding a receptionist (`live-receptionists-surface.tsx`).

- `GET /api/receptionists`: Any member: `withOperatorTransaction` without `minimumRole`. `view` is `archived` or the current ones; `status` must be `active` or `paused` (400 `invalid_status`); `page` (1 to 10,000) and `pageSize` (1 to 50, default 10) fall back to their defaults when out of range. `listReceptionistsInTransaction` (`packages/domain/src/server/receptionists.ts`) searches the name and description and orders the default first, then the business's order; `receptionistAllowanceInTransaction` gives the plan, its `limit` of active receptionists, the deployment's `cap` (`MAX_RECEPTIONISTS_PER_BUSINESS`), the `active` and `current` counts, `canAdd`, and `upgrade`, what would raise the limit: `plan` when a self-serve plan above this one includes more receptionists, `sales` when only Enterprise does, and `null` on self-hosting, on Enterprise or at the cap (`receptionistUpgrade` in `packages/shared/src/receptionists.ts`). On `develop/locations`, each receptionist on the page carries its own `location` (`loadReceptionistLocationsInTransaction`, `packages/domain/src/server/receptionistLocations.ts`) or `null` and, since fork PR #317, its own `hours` or `null` while it keeps the business's, always `null` for the default; `businessPageAddressInTransaction` gives `businessPageAddress`: the business page's `countryCode`, where a new location starts, and `published`, whether receptionists without a location of their own give the page's address. Changes nothing. Answers 200 `{ receptionists, total, page, pageSize, counts, allowance, businessPageAddress }`, `counts` being the business's active, paused and archived receptionists whatever the filters.
- `POST /api/receptionists`: business_admin or higher, through `minimumRole`. `readReceptionistCreateInput` checks the body and names the first bad field (400: `invalid_name`, `invalid_description`, `invalid_handle`, `invalid_locale`, `invalid_knowledge_scope`, `invalid_listed`, `invalid_copy_from`), and on `develop/locations` a `location` (400 `invalid_location` for a field that isn't text within its length, `location_<rule>` with the field for one that can't be saved; an empty one, or one with only its country, is none) and, since fork PR #317, `hours` (400 `invalid_hours` for windows that aren't a week; an empty list is none). Where receptionists are listings (RealInfoBot's `brand.json`), one without a street, city or postal code is a 400 `location_listing_address` naming the street, before the plan's limits are read. `createReceptionistInTransaction` takes the business's receptionist lock, refuses past the deployment's cap (409 `receptionist_cap`) or the plan's active receptionists (409 `receptionist_limit`), copies the settings of `copyFromId`'s receptionist, or the default one's (404 `receptionist_not_found` for an unknown one), gives it a free page address when none is sent (409 `handle_taken` for a taken one), places it in the business's order, writes `receptionist.created` to `audit_logs`, saves the new receptionist's own location and hours in the same transaction (`saveReceptionistLocationInTransaction`, which fills a missing country from the business page's and checks the whole, and `saveReceptionistHoursInTransaction`), never those of the one it copies, and refreshes the snapshot. Answers 201 `{ receptionist }`.

Related files: `packages/domain/src/server/receptionists.ts`, `packages/domain/src/server/receptionistInput.ts`, `packages/shared/src/receptionists.ts`, `apps/admin/src/components/live-receptionists-surface.tsx`, `apps/admin/src/components/receptionists/receptionist-editor.tsx`.

**`apps/admin/app/api/receptionists/[receptionistId]/route.ts`**

Changes one receptionist from the Receptionists page: its editor, and each row's menu. Its AI settings save through `PATCH /api/agent?receptionist=<id>` instead.

- `PATCH /api/receptionists/{receptionistId}`: business_admin or higher. `readReceptionistIdentityPatch` takes any of `name`, `description`, `handle`, `locale`, `knowledgeScope` and `listed`, and on `develop/locations` `location` and, since fork PR #317, `hours` (400 naming the bad field, `invalid_hours` for windows that aren't a week, or `invalid_body` when none is sent). A `location` is read field by field, as sent, and `saveReceptionistLocationInTransaction` merges it into the stored location in the same transaction and checks the whole (400 `location_<rule>` with the field), so a field changed elsewhere since the dialog opened keeps its value. A receptionist's own `hours` are saved in the same transaction by `saveReceptionistHoursInTransaction` (`packages/domain/src/server/receptionistHours.ts`), which refuses the default receptionist's (409 `receptionist_default_hours`) and writes `receptionist.hours_saved` or `receptionist.hours_removed`. `updateReceptionistInTransaction` refuses to unlist the default receptionist or give it a language of its own (409 `default_receptionist`) and a page address another receptionist uses (409 `handle_taken`); an unknown or archived receptionist answers 404 `receptionist_not_found`. It writes `receptionist.updated` with the fields changed and refreshes the snapshot. Answers 200 `{ receptionist }`.
- `POST /api/receptionists/{receptionistId}`: business_admin or higher. `action` must be `pause`, `resume`, `archive`, `restore` or `make_default` (400 `invalid_action`). `pause` and `resume` (`setReceptionistStatusInTransaction`) refuse to pause the default one (409 `default_receptionist`), and `resume` counts against the plan (409 `receptionist_limit`). `archive` (`archiveReceptionistInTransaction`) refuses the default one (409 `default_receptionist`) and answers `{ receptionist: null }`; its numbers, widget keys and links are answered by the default receptionist from then on. `restore` brings it back paused when the plan's active receptionists are all in use, and with a numbered page address when its own was taken (409 `receptionist_cap` past the deployment's cap). It also applies the receptionist's website rules, so pages crawled while it was archived go to it, and the audit entry counts them (`websitePages`). `make_default` (`makeDefaultReceptionistInTransaction`) needs an active receptionist (409 `receptionist_paused`): it makes it answer the business page and everything that names no receptionist, gives up its own language for the business's, answers from every article unless receptionists are listings, where it keeps the knowledge it had, and leaves the previous default its numbers, keys, links and knowledge; the shared settings stay on the business. Each writes `receptionist.paused`, `receptionist.resumed`, `receptionist.archived`, `receptionist.restored` or `receptionist.default_changed` to `audit_logs` and refreshes the snapshot. Answers 200 `{ receptionist }`.

Related files: `packages/domain/src/server/receptionists.ts`, `packages/domain/src/server/receptionistInput.ts`, `apps/admin/src/components/live-receptionists-surface.tsx`.

**`apps/admin/app/api/receptionists/choices/route.ts`**

The list every receptionist dropdown, multiselect and filter reads (`useReceptionistChoices` in `apps/admin/src/components/receptionists/receptionist-choices.ts`), which also tells the pages whether the business has more than one receptionist.

- `GET /api/receptionists/choices`: Any member. `listReceptionistChoicesInTransaction` (`packages/domain/src/server/receptionists.ts`) returns the receptionists that aren't archived, the default first, then the business's order, each with its `id`, `name`, `description`, `handle`, `status`, `locale`, `knowledgeScope`, `listed`, `sortOrder` and `isDefault`; on `develop/locations` the route adds, from `receptionistPlacesInTransaction` (`packages/domain/src/server/receptionistLocations.ts`), each one's `street`, the street line of its own location, and `addressKey` (`locationAddressKey`), which the receptionist dialog compares to warn about two at the same address, both `null` for one without a street. Changes nothing. Answers 200 `{ receptionists }`.

Related files: `packages/domain/src/server/receptionists.ts`, `apps/admin/src/components/receptionists/receptionist-choices.ts`.

**`apps/admin/app/api/receptionists/order/route.ts`**

Sets the order the pickers and the business page list receptionists in, after the default: **Sort A–Z** on the Receptionists page, and **Order** in the **Receptionists on your page** card.

- `PUT /api/receptionists/order`: business_admin or higher. The body must be an object with either `order: "alphabetical"` or `receptionistIds`, not both (400 `invalid_order`). `alphabetical` (`sortReceptionistsByNameInTransaction`) lists them by name from then on, a receptionist added later taking its place by name; `receptionistIds` (`reorderReceptionistsInTransaction`) must list every receptionist that isn't archived, once each (400 `invalid_order`). The snapshot refreshes when the order changed. Answers 200 `{ receptionists }`, the choices in their new order.

Related files: `packages/domain/src/server/receptionists.ts`, `packages/domain/src/server/receptionistInput.ts`, `apps/admin/src/components/live-receptionists-surface.tsx`, `apps/admin/src/components/receptionists/business-page-receptionists.tsx`.

**`apps/admin/app/api/receptionists/listed/route.ts`**

Saves which receptionists the business page lists, from the **Receptionists on your page** card in **Settings > Public profile**, in one step.

- `PUT /api/receptionists/listed`: business_admin or higher. `receptionistIds` must be a list of receptionist ids, each once (400 `invalid_listed`). `setListedReceptionistsInTransaction` lists those and no others besides the default, which always stays (404 `receptionist_not_found` for one the business doesn't have or archived), writes `receptionist.updated` (`fields: ["listed"]`) for each one that changed and refreshes the snapshot. Answers 200 `{ receptionists }`.

Related files: `packages/domain/src/server/receptionists.ts`, `packages/domain/src/server/receptionistInput.ts`, `apps/admin/src/components/receptionists/business-page-receptionists.tsx`.

### Receptionist: AI settings, hours, services, rules

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/agent` | The receptionist's settings, with the business's name, time zone and language; `?receptionist=<id>` for another receptionist's | Member | `apps/admin/app/api/agent/route.ts` |
| PATCH | `https://demo.alloplace.com/api/agent` | Save AI settings, including the business's language and time zone; `?receptionist=<id>` saves another receptionist's own settings and language | Admin+ | `apps/admin/app/api/agent/route.ts` |
| GET | `https://demo.alloplace.com/api/translation-settings` | The language conversations are translated into for the team, or null for Off, and whether you may change it (on `develop/r3`) | Member | `apps/admin/app/api/translation-settings/route.ts` |
| PUT | `https://demo.alloplace.com/api/translation-settings` | Change that language (`locale`, one of the 13 call languages, or null to turn translation off) | Admin+ | `apps/admin/app/api/translation-settings/route.ts` |
| GET | `https://demo.alloplace.com/api/text-reply-settings` | The business's **Answer texts** setting, `off` or `always`, whether you may change it, whether the business texts from a Canadian local number of its own (`canadianNumber`, fork PR #335), and each receptionist that isn't archived with whether it answers its texts (`receptionists`, fork PR #347) (on `develop/sms`; 404 while `AI_TEXT_REPLIES_ENABLED` is off) | Member | `apps/admin/app/api/text-reply-settings/route.ts` |
| PUT | `https://demo.alloplace.com/api/text-reply-settings` | Change it (`mode`: `off` or `always`), or one receptionist's own texts (`receptionistId` and `answers`, fork PR #347) | Admin+ | `apps/admin/app/api/text-reply-settings/route.ts` |
| GET | `https://demo.alloplace.com/api/hours` | Weekly opening hours, who set them (nobody, AI or a person) and the booking mode | Member | `apps/admin/app/api/hours/route.ts` |
| PUT | `https://demo.alloplace.com/api/hours` | Replace the opening hours (up to 28 windows). Saved hours are never replaced by AI. | Admin+ | `apps/admin/app/api/hours/route.ts` |
| GET | `https://demo.alloplace.com/api/catalog` | Services (`search`, `limit`, `offset`) | Member | `apps/admin/app/api/catalog/route.ts` |
| POST | `https://demo.alloplace.com/api/catalog` | Add a service (`name`, `durationMinutes`; optional `slug`, `description`, `active`). Needs `businessId` (query, header or body; 500 without it). | Admin+ | `apps/admin/app/api/catalog/route.ts` |
| PATCH | `https://demo.alloplace.com/api/catalog/{serviceId}` | Change a service, or assign or unassign a staff member (`staffId`, `assigned`) | Admin+ | `apps/admin/app/api/catalog/[serviceId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/catalog/{serviceId}` | Delete a service | Admin+ | `apps/admin/app/api/catalog/[serviceId]/route.ts` |
| GET | `https://demo.alloplace.com/api/rules` | Rules | Member | `apps/admin/app/api/rules/route.ts` |
| POST | `https://demo.alloplace.com/api/rules` | Add a rule (`title`, `content`, `active`) | Admin+ | `apps/admin/app/api/rules/route.ts` |
| PATCH | `https://demo.alloplace.com/api/rules` | Change a rule (`ruleId`), or put them in order (`ruleIds`) | Admin+ | `apps/admin/app/api/rules/route.ts` |
| DELETE | `https://demo.alloplace.com/api/rules` | Delete a rule (`ruleId`) | Admin+ | `apps/admin/app/api/rules/route.ts` |

#### Entry files

**`apps/admin/app/api/agent/route.ts`**

Reads and saves the receptionist's basic settings (greeting, whether calls say they're with an AI and recorded, tone, summary, instructions, transfer, booking mode, language and time zone) for the AI basic settings screen and the onboarding greeting step.

- `GET /api/agent`: Any member: `withOperatorTransaction` with no `minimumRole`. Reads the business's `id`, `name`, `timezone` and `defaultLocale` and, through `loadReceptionistView` (`packages/domain/src/server/receptionistProfile.ts`), the default receptionist's settings or, since fork PR #129, those of the receptionist `?receptionist=<id>` names (400 `invalid_receptionist` for one that isn't an id, 404 for one the business doesn't have), with the settings every receptionist shares from the business. Changes nothing. Answers 200 `{ business, profile, ownHours }`, `business` and `profile` each null when missing; `ownHours` is true when the receptionist shown, never the default, has opening hours of its own (`loadReceptionistHoursInTransaction`, `packages/domain/src/server/receptionistHours.ts`), which it books by instead of the business's, so the page doesn't warn about missing business hours for it.
- `PATCH /api/agent`: Requires business_admin or higher, through `minimumRole` on `withOperatorTransaction`. `readReceptionistSettingsChange` (`packages/domain/src/server/receptionistProfile.ts`) checks the body and answers 400 naming the first bad field; a `locale` must be one of the 13 languages calls open in (`runtimeLocales`, since fork PR #82), and `recordingNotice` true or false (since fork PR #84). A missing business answers 404. A `timezone`, and the default receptionist's `locale`, go to `updateBusinessInTransaction` (tenancy.ts), which updates `businesses` and staff time zones and queues `snapshot.refresh` (400 `invalid_timezone`). Since fork PR #129, `?receptionist=<id>` names the receptionist whose own settings change (404 when the business has none by that id): another receptionist's `locale` is its own, saved with `updateReceptionistInTransaction`, and `null` gives it the business's, which the default receptionist can't take (400 `invalid_locale`). `saveReceptionistProfileInTransaction` saves that receptionist's own settings and the shared ones (the summary, the AI notice and the appointment change rules) on the business, and queues `snapshot.refresh`, plus `business.generateSummary` when `regenerateSummary` is true. Answers 200 `{ profile }`.

Related files: `packages/domain/src/server/receptionistProfile.ts`, `packages/domain/src/server/tenancy.ts`, `apps/admin/src/components/live-agent-basic-settings-surface.tsx`.

**`apps/admin/app/api/translation-settings/route.ts`**

Reads and saves the business's translation language for **AI settings**, on `develop/r3` ([translations](../features/translations.md#choose-the-language)).

- `GET /api/translation-settings`: Any member: `withOperatorTransaction` with no `minimumRole`, then `requireBusinessMembership`. `loadTranslationLocaleInTransaction` (`packages/domain/src/server/conversationTranslations.ts`) reads `businesses.translation_locale` (404 for a missing business). Changes nothing. Answers 200 `{ locale, canEdit }`, with `locale` null for Off and `canEdit` true for business_admin or higher.
- `PUT /api/translation-settings`: Requires business_admin or higher, through `minimumRole` on `withOperatorTransaction`. Takes `locale`, one of the 13 languages calls open in or null, and nothing else (400 `translation_settings_invalid`). `saveTranslationLocaleInTransaction` updates `businesses` and audits `translation_settings.updated` with the language before and after when it changed. Answers 200 `{ locale, canEdit: true }`.

Related files: `packages/domain/src/server/conversationTranslations.ts`, `apps/admin/src/components/agent-settings/business-settings.tsx`.

**`apps/admin/app/api/text-reply-settings/route.ts`**

Reads and saves the business's **Answer texts** setting, whether the receptionist answers the texts people send the business's number, on `develop/sms` since fork PR #330 ([let the receptionist answer texts](../roadmap/sms-ai-replies.md)). With it on `always` and the deployment's switch on, the reply job answers texts (fork PR #334) until the business's replies to texts are used up (fork PR #339). Both methods answer 404 `not_found` while `AI_TEXT_REPLIES_ENABLED` is off (`requireTextRepliesEnabled` in `apps/admin/src/lib/text-replies-setting.ts`).

- `GET /api/text-reply-settings`: Any member: `withOperatorTransaction` with no `minimumRole`, then `requireBusinessMembership`. `loadTextReplyModeInTransaction` (`packages/domain/src/server/textReplies/settings.ts`) reads `text_reply_settings`, `off` when the business has no row. `canEdit` is true for business_admin and above. Since fork PR #335, `canadianNumber` says whether the number the business texts from, `businessSmsNumber`, is a Canadian local number (`textsFromCanadianNumberInTransaction`), which AI settings needs before **Answer texts** can go on. Since fork PR #347, `receptionists` lists each receptionist that isn't archived, the default first, with `receptionistId`, `name`, `isDefault` and `answers`, false where someone switched its texts off (`listTextReplyReceptionistsInTransaction` in `packages/domain/src/server/textReplies/receptionists.ts`, reading `text_reply_receptionists`, migration `0189`).
- `PUT /api/text-reply-settings`: Requires business_admin or higher, through `minimumRole` on `withOperatorTransaction`. Takes `mode`, `off` or `always`, or since fork PR #347 a `receptionistId` with `answers`, `true` or `false`, and nothing else (400 `text_reply_settings_invalid`). `saveTextReplyModeInTransaction` upserts the row with who changed it and adds a `text_reply_settings.updated` audit row with the mode before; saving the mode already saved writes nothing. `saveTextReplyReceptionistInTransaction` does the same for one receptionist, with a `text_reply_settings.receptionist_updated` audit row, and answers `{ receptionistId, answers, keptWithTeam, canEdit }`: switching it back on while **Answer texts** is on leaves with the team its text conversations a team member wrote in during the last 12 hours. A receptionist the business doesn't have is a 404 `receptionist_not_found`, and an archived one a 409 `receptionist_archived`.

Related files: `packages/db/migrations/0186_text_replies.sql`, `packages/db/src/schema/textReplies.ts`.

**`apps/admin/app/api/hours/route.ts`**

Reads and replaces the weekly opening hours edited in the AI basic settings and the setup guide (`business-hours-section.tsx`).

- `GET /api/hours`: Any member: `withOperatorTransaction` with no `minimumRole`. Reads the business's `timezone` and `hoursSource`, its `business_hours` rows and the default receptionist's booking mode. A missing business answers 404. Changes nothing. Answers 200 `{ timezone, hoursSource, bookingMode, hours }`.
- `PUT /api/hours`: Requires business_admin or higher, through `minimumRole` on `withOperatorTransaction`. `hours` must be a list of at most 28 windows with numeric `dayOfWeek`, `openMinutes` and `closeMinutes` (400). `replaceBusinessHoursInTransaction` (`packages/domain/src/server/catalog.ts`) checks them with `normalizeHoursWindows`, sets `businesses.hoursSource` to `operator` so AI never replaces them, rewrites the `business_hours` rows and queues `snapshot.refresh`. Any error it throws answers 400 with its message. Answers 200 with the reloaded hours.

Related files: `packages/domain/src/server/catalog.ts`, `packages/domain/src/server/businessHours.ts`, `packages/domain/src/hours.ts`, `apps/admin/src/components/business-hours-section.tsx`.

**`apps/admin/app/api/catalog/route.ts`**

Loads the Services screen (`live-services-surface.tsx`) with services and their staff plus hours, closures, numbers, profile and rules, and adds a new service.

- `GET /api/catalog`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `listCatalog` (`packages/domain/src/server/catalog.ts`). Reads `search` (service name), `limit` (default and maximum 100) and `offset`. Changes nothing. Answers 200 `{ staff, services, servicesPagination, hours, closures, phoneNumbers, receptionistProfile, rules }`; deleted services are left out and each service lists `assignedStaffIds`.
- `POST /api/catalog`: Requires business_admin or higher, checked by `requireBusinessAdmin` inside `createService` (catalog.ts); the route itself runs only `requireApiSession`. Takes `businessId` from the body, `?businessId=` or `x-business-id`, never the active business. Checks `name` (up to 160 characters), `slug` (made from the name when absent), `durationMinutes` (1 to 1440), `active` and `description`. Inserts a `services` row and queues `snapshot.refresh`. Answers 201 `{ serviceId }`.

Related files: `packages/domain/src/server/catalog.ts`, `apps/admin/src/components/live-services-surface.tsx`.

**`apps/admin/app/api/catalog/[serviceId]/route.ts`**

Edits, deactivates, deletes and assigns staff to one service from the Services screen (`live-services-surface.tsx`).

- `PATCH /api/catalog/{serviceId}`: Requires business_admin or higher, checked by `requireBusinessAdmin` in each domain call (`packages/domain/src/server/catalog.ts`); `requireOperatorBusiness` picks the business. With `staffId` and `assigned`, calls `assignStaffToService` (404 for a missing service) or `unassignStaffFromService`, which add or delete a `staff_service_assignments` row. Otherwise `updateService` changes `name`, `slug`, `durationMinutes`, `description` or `active` (404 for a missing or deleted service). Each queues `snapshot.refresh`. Answers 200 `{ ok: true }`.
- `DELETE /api/catalog/{serviceId}`: Requires business_admin or higher, checked inside `deleteService` (catalog.ts). Marks the service inactive and deleted (appointments keep referencing it), deletes its staff assignments and queues `snapshot.refresh`. An unknown or already deleted service answers 404. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/catalog.ts`, `apps/admin/src/components/live-services-surface.tsx`.

**`apps/admin/app/api/rules/route.ts`**

Lists, adds, edits, reorders and deletes the receptionist's custom rules on the AI rules screen (`rules-surface.tsx`); calls read the rules from the business snapshot.

- `GET /api/rules`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `listAgentRules` (`packages/domain/src/server/rules.ts`). Changes nothing. Answers 200 with a bare array of `agent_rules` rows in their sort order.
- `POST /api/rules`: Requires business_admin or higher, checked inside `createAgentRule` (rules.ts). A zod schema checks `title`, `content` and optional `active` before `requireOperatorBusiness` runs. Inserts the rule after the others under an advisory lock and queues `snapshot.refresh` and `realtime.publish`. Answers 201 with the new rule's ID as a bare JSON string.
- `PATCH /api/rules`: Requires business_admin or higher, checked inside the domain call (rules.ts). A body with `ruleIds` calls `reorderAgentRules`, which renumbers `sortOrder` in that order; any other body calls `updateAgentRule` for `ruleId` with `title`, `content` or `active`. Both queue `snapshot.refresh` and `realtime.publish`. Answers 200 `{ ok: true }`.
- `DELETE /api/rules`: Requires business_admin or higher, checked inside `deleteAgentRule` (rules.ts). Reads `ruleId` from the JSON body, checked before the session, deletes the row and queues `snapshot.refresh` and `realtime.publish`. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/rules.ts`, `apps/admin/src/components/rules-surface.tsx`.

### Surveys

On `develop/r3` since fork PR #273 ([surveys](../features/surveys.md)). These are the dashboard's routes. Calls and website chats read a running survey from the business's snapshot, and a chat saves its answers through `POST /api/widget/chat`.

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/surveys` | The surveys in use, newest first, or with `view=archived` the archived ones, each without its draft | Member | `apps/admin/app/api/surveys/route.ts` |
| POST | `https://demo.alloplace.com/api/surveys` | Add a survey as a draft (`name`; optional `draft`) (answers 201) | Admin+ | `apps/admin/app/api/surveys/route.ts` |
| POST | `https://demo.alloplace.com/api/surveys/first-draft` | Have a text model write a survey's first draft from a description (`source`; optional `name`), without saving anything | Admin+ | `apps/admin/app/api/surveys/first-draft/route.ts` |
| GET | `https://demo.alloplace.com/api/surveys/templates` | The survey templates the deployment offers, without their surveys, the business's own industry group first | Member | `apps/admin/app/api/surveys/templates/route.ts` |
| GET | `https://demo.alloplace.com/api/surveys/templates/{templateKey}` | One template with its survey in one language (query: `locale`), for its preview | Member | `apps/admin/app/api/surveys/templates/[templateKey]/route.ts` |
| POST | `https://demo.alloplace.com/api/surveys/templates/{templateKey}` | Install it: a copy of its survey becomes a new draft survey (optional `locale`) (answers 201) | Admin+ | `apps/admin/app/api/surveys/templates/[templateKey]/route.ts` |
| GET | `https://demo.alloplace.com/api/surveys/{surveyId}` | One survey with its draft, the draft's revision, what the draft still lacks and what is published | Member | `apps/admin/app/api/surveys/[surveyId]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/surveys/{surveyId}` | Save its name, repeat window (`repeatDays`), draft (`draft` with `draftRevision`) or receptionists (`receptionistIds`) | Admin+ | `apps/admin/app/api/surveys/[surveyId]/route.ts` |
| POST | `https://demo.alloplace.com/api/surveys/{surveyId}` | Publish (with `draftRevision`), pause, resume, archive or restore it (`action`) | Admin+ | `apps/admin/app/api/surveys/[surveyId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/surveys/{surveyId}` | Delete a survey that was never published | Admin+ | `apps/admin/app/api/surveys/[surveyId]/route.ts` |
| GET | `https://demo.alloplace.com/api/surveys/{surveyId}/results` | What the responses in view come to: how many and how far they got, by day, where they came from, and each question's figures and each cohort's count (query: `from`, `to`, `channel`, `receptionist`, `sign`, `language`, `cohort`, `tests`, `repeats`) | Member | `apps/admin/app/api/surveys/[surveyId]/results/route.ts` |
| GET | `https://demo.alloplace.com/api/surveys/{surveyId}/responses` | The responses in view, newest first, each with its answers and the cohorts it is in, a page at a time (the same query, with `limit` and `cursor`), or one response by its id (`response`) | Member | `apps/admin/app/api/surveys/[surveyId]/responses/route.ts` |
| GET | `https://demo.alloplace.com/api/surveys/{surveyId}/cohorts` | The survey's cohorts in the order they were added, each with its rule, and the questions a rule may name | Member | `apps/admin/app/api/surveys/[surveyId]/cohorts/route.ts` |
| POST | `https://demo.alloplace.com/api/surveys/{surveyId}/cohorts` | Add a cohort (`name`, `rule`; optional `description`, `alert`) (answers 201) | Admin+ | `apps/admin/app/api/surveys/[surveyId]/cohorts/route.ts` |
| PATCH | `https://demo.alloplace.com/api/surveys/{surveyId}/cohorts/{cohortId}` | Save a cohort's `name`, `description`, `rule` or `alert` | Admin+ | `apps/admin/app/api/surveys/[surveyId]/cohorts/[cohortId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/surveys/{surveyId}/cohorts/{cohortId}` | Remove a cohort, with the record of which responses were in it | Admin+ | `apps/admin/app/api/surveys/[surveyId]/cohorts/[cohortId]/route.ts` |

#### Entry files

**`apps/admin/app/api/surveys/route.ts`**

The business's surveys, for the Surveys page (`live-surveys-surface.tsx`).

- `GET /api/surveys`: Any member: `withOperatorTransaction` without `minimumRole`. `view` must be `current` or `archived` when sent (400 `invalid_view`). `listSurveysInTransaction` (`packages/domain/src/server/surveys/surveys.ts`) gives the surveys in use, newest first, or the 200 archived most recently, each with its status, the number of questions in its draft, its current version, whether the draft differs from it and its receptionists, and without the draft. Changes nothing. Answers 200 `{ surveys }`.
- `POST /api/surveys`: business_admin or higher, through `minimumRole`. `readSurveyCreateInput` checks the body before the session is read: `name` (400 `invalid_name`) and an optional `draft` (400 `invalid_draft`, or `survey_too_large` past 60,000 characters). `createSurveyInTransaction` takes the business's survey lock, refuses a survey past the 50 a business keeps in use (409 `survey_limit`), saves the draft at revision 1 and writes `survey.created` to `audit_logs`. Answers 201 `{ survey }`.

Related files: `packages/domain/src/server/surveys/surveys.ts`, `packages/domain/src/server/surveys/surveyInput.ts`, `apps/admin/src/components/live-surveys-surface.tsx`.

**`apps/admin/app/api/surveys/first-draft/route.ts`**

A survey's first draft, written by a text model for the card **Start with a first draft** of a survey's editor (`survey-first-draft.tsx`; [surveys](../features/surveys.md#start-a-survey-from-a-first-draft)). It reads and writes no survey: the draft it answers with is saved only when its owner saves the editor.

- `POST /api/surveys/first-draft`: business_admin or higher, through `minimumRole`. Node runtime, `maxDuration` 60. `readSurveyFirstDraftInput` (`packages/domain/src/server/surveys/surveyInput.ts`) checks the body before the session is read: an object (400 `invalid_body`) with `source`, text of 10 to 6,000 characters once its lines are tidied (400 `invalid_source`), and an optional `name`, a string (400 `invalid_name`) that is tidied, cut to 80 characters and left out when empty. `withOperatorTransaction` then reads who asks, in a transaction of its own that is over before the model is asked. Without a text model's key on the admin, `createSurveyFirstDraftWriter` (`packages/agent-core/src/surveyFirstDraft.ts`) gives no writer: 503 `ai_provider_unavailable`, and nothing is counted. `assertSurveyFirstDraftAllowed` (`apps/admin/src/lib/survey-first-draft-limit.ts`) counts the request against two fixed windows in Redis, 10 an hour per person across businesses and 60 a day per business: 429 `survey_first_draft_rate_limited`, which counts against neither, or a 503 with an `errorId` when Redis can't be asked. The writer makes one structured request on the call summary's model (`AI_SUMMARY_*`, read from the admin's own variables), with the owner's words and the name as data, 45 seconds at most, and the request's own signal, so a client that leaves stops it. `surveyFirstDraftFrom` (`packages/shared/src/surveys/firstDraft.ts`) reads the model's proposal into a draft: keys made from the short names, what a type has no use for dropped, 20 questions at most with the rest counted, and nothing checked. Answers 200 `{ draft, omitted }`, where the draft may still lack something the editor names; 422 `survey_first_draft_empty` when the model proposed no question; 502 `survey_first_draft_failed` with an `errorId` and the `x-error-id` header when the request failed, ran out of time or answered with something that isn't a survey, reported under that id with a category and never the owner's words or the model's answer; and 499 with no body when the client had left. Each request to the model is recorded as an AI generation event with the operation `survey.first_draft`, an error event with its category when it failed, and each proposal logs `survey.first_draft_written` in counts alone. Writes nothing else: no survey and no audit row.

Related files: `packages/agent-core/src/surveyFirstDraft.ts`, `packages/shared/src/surveys/firstDraft.ts`, `packages/domain/src/server/surveys/surveyInput.ts`, `apps/admin/src/lib/survey-first-draft-limit.ts`, `apps/admin/src/components/surveys/survey-first-draft.tsx`.

**`apps/admin/app/api/surveys/templates/route.ts`**

The survey template library: ready-made surveys from `packages/survey-templates` that a business installs as a draft of its own ([surveys](../features/surveys.md#start-from-a-template)). It answers 404 `not_found` while `SURVEY_TEMPLATES_ENABLED` is off, before the session is read.

- `GET /api/surveys/templates`: Any member: `withOperatorTransaction` without `minimumRole`. `listSurveyTemplatesInTransaction` (`packages/domain/src/server/surveys/surveyTemplates.ts`) gives the templates the deployment offers, from the brand's `surveyTemplates` lists or `SURVEY_TEMPLATES_INCLUDE` and `SURVEY_TEMPLATES_EXCLUDE`, each with `key`, `version`, `group`, `ownGroup`, `names` and `summaries` in the four interface languages, `questionCount`, `maxMinutes` and `locales`, the languages its survey is written in, and never its survey. The group of the industry the business chose comes first, then the templates for any business, then the other groups, each in the library's order. Answers 200 `{ templates }`, an empty list where the settings leave none.

Related files: `packages/survey-templates/src/index.ts`, `packages/survey-templates/src/catalog.ts`, `apps/admin/src/components/surveys/survey-template-library.tsx`.

**`apps/admin/app/api/surveys/templates/[templateKey]/route.ts`**

One template of the library. Both methods answer 404 `not_found` while `SURVEY_TEMPLATES_ENABLED` is off.

- `GET /api/surveys/templates/[templateKey]`: Any member. `getSurveyTemplateInTransaction` gives the template as the list does, with `locale` and `definition`, its survey in that language: `locale` from the query, in any case, else the language the business's calls open in where the template is written in it, else English. A key the deployment doesn't offer, or no template has, answers 404 `survey_template_not_found`, and a language the template isn't written in 400 `invalid_locale`. Answers 200 `{ template }`.
- `POST /api/surveys/templates/[templateKey]`: business_admin or higher, through `minimumRole`. The body may be empty or `{ "locale": "fr" }`, checked before the session is read (`readSurveyTemplateInstallInput`: 400 `invalid_json`, `invalid_request` for a body that isn't an object, `invalid_locale` for a locale that isn't text). `installSurveyTemplateInTransaction` refuses what the preview refuses and chooses the language the same way, then takes the business's survey lock, names the survey after the template in that language, with " 2", " 3" and on when the business has a survey of that name, archived ones included, and adds it through `createSurveyInTransaction` with a copy of the template's survey as its draft: 409 `survey_limit` at 50 in use, and the `survey.created` audit row with `template: { key, version, locale }`. Once committed, it logs `survey.template_installed`. Answers 201 `{ survey }`, as `POST /api/surveys` does.

Related files: `packages/domain/src/server/surveys/surveyTemplates.ts`, `packages/domain/src/server/surveys/surveys.ts`, `packages/survey-templates/src/index.ts`, `apps/admin/src/components/surveys/survey-template-preview.tsx`.

**`apps/admin/app/api/surveys/[surveyId]/route.ts`**

One survey, for its editor (`live-survey-editor-surface.tsx`) and the Surveys page's menus. Nothing a `PATCH` saves changes the questions conversations get: publishing does.

- `GET /api/surveys/[surveyId]`: Any member. `getSurveyInTransaction` gives the survey with `draft`, `draftRevision`, `draftIssues` (what keeps the draft from being published, as paths and codes) and `published`, the definition conversations get, or null. An id that isn't a survey of the business answers 404 `survey_not_found`. Changes nothing. Answers 200 `{ survey }`.
- `PATCH /api/surveys/[surveyId]`: business_admin or higher. `readSurveyPatch` wants at least one of `name`, `repeatDays`, `draft` with `draftRevision`, and `receptionistIds` (400 `invalid_body`, `invalid_name`, `invalid_repeat_days`, `invalid_draft`, `invalid_draft_revision`, `invalid_receptionists`, `survey_too_large`). `updateSurveyInTransaction` holds the survey's row, refuses an archived survey (409 `survey_archived`) and a draft whose revision someone else has moved on (409 `survey_draft_conflict`), and saves a draft whatever it still lacks, raising `draft_revision`. Receptionists must be the business's own and not archived (404 `receptionist_not_found`), never the default one (409 `default_receptionist`), and free of another survey (409 `receptionist_has_survey`). It writes `survey.updated` for a new name or repeat window and `survey.receptionists_changed`, and queues `snapshot.refresh` when a running survey's receptionists change. Answers 200 `{ survey }`.
- `POST /api/surveys/[surveyId]`: business_admin or higher. `action` must be `publish`, `pause`, `resume`, `archive` or `restore` (400 `invalid_action`). `publish` takes `draftRevision` (400 `invalid_draft_revision`) and calls `publishSurveyInTransaction`: 422 `survey_incomplete` for a draft with anything still to finish, 422 `survey_too_long_for_calls` for one whose questions would take more of a call's instructions than a survey may ([surveys](../features/surveys.md#know-what-a-call-that-runs-a-survey-says)), 409 `survey_draft_conflict`, and no new version when the draft is what already runs; the first publication starts the survey. `pause` and `resume` call `setSurveyStatusInTransaction` (409 `survey_not_published` for a draft). `archive` frees the receptionists, and `restore` brings the survey back paused, or as a draft when it was never published (409 `survey_limit` at 50 in use). Every action but `restore` refuses an archived survey (409 `survey_archived`). Each writes its `survey.*` row to `audit_logs`, and a change to what runs queues `snapshot.refresh`. Answers 200 `{ survey }`.
- `DELETE /api/surveys/[surveyId]`: business_admin or higher. `deleteSurveyInTransaction` deletes a survey that was never published and writes `survey.deleted`; a published one answers 409 `survey_published`. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/surveys/surveys.ts`, `packages/domain/src/server/surveys/surveyInput.ts`, `apps/admin/src/components/surveys/use-survey-editor.ts`.

**`apps/admin/app/api/surveys/[surveyId]/results/route.ts`**

What a survey's responses come to, for its results page (`live-survey-results-surface.tsx`).

- `GET /api/surveys/[surveyId]/results`: Any member. `readSurveyResultsFilter` (`packages/domain/src/server/surveys/surveyResults.ts`) reads the view from the query before the session is read: `from` and `to` as `YYYY-MM-DD`, `from` not after `to` and 3,660 days at most (400 `invalid_period`); `channel` as `voice`, `web_voice` or `web_chat` (400 `invalid_channel`); `receptionist` as an id (400 `invalid_receptionist`); `sign` as a QR link's id, or `none` for the responses no sign brought (400 `invalid_sign`); `language` as a language code, or `none` for the responses without one (400 `invalid_language`); `cohort` as a cohort's id (400 `invalid_cohort`), which keeps the responses that are in that cohort and none for an id the survey doesn't have; `tests` as `1` or `0` (400 `invalid_tests`); and `repeats` as `1` or `0` (400 `invalid_repeats`). `getSurveyResultsInTransaction` counts the survey's responses that started on those days, which are days in the business's time zone, without the team's test conversations unless `tests=1` and without a person's repeats unless `repeats=1` ([surveys](../features/surveys.md#count-a-person-once)), in one pass over the responses and one over their answers, with a third over the responses' places in cohorts for a survey that has any. Answers 200 `{ results }`: `survey`, `timezone` and `today` there, `responses` (`total`, `tookPart`, `completed`, `partial`, `declined`, `started`, `spoken`, `typed`, and the shares `tookPartShare` and `completedShare`, null under 30 responses), `tests` and `repeats`, the numbers of test conversations and of repeats in the period, `days` with their spoken and typed responses, `channels`, `receptionists`, `signs`, `languages` and `versions`, each with how many of the responses in view it has, `cohorts`, the survey's cohorts in the order they were added with how many of the responses in view are in each, and `questions`, each with how many answered, answered unclearly or skipped it, its figures by type of answer, and for an open question its five latest answers. A survey that was never published answers zeros. An id that isn't a survey of the business answers 404 `survey_not_found`. Changes nothing.

Related files: `packages/domain/src/server/surveys/surveyResults.ts`, `packages/shared/src/surveys/results.ts`, `packages/shared/src/surveys/stats.ts`, `apps/admin/src/components/surveys/survey-results-queries.ts`.

**`apps/admin/app/api/surveys/[surveyId]/responses/route.ts`**

A survey's responses, for the results page's list, a response's panel and the CSV export.

- `GET /api/surveys/[surveyId]/responses`: Any member. It takes the results' query, checked the same way, and `readSurveyResponsesPage` reads `limit`, a whole number from 1 to 200 (400 `invalid_limit`), 50 when it is left out, and `cursor`, the `nextCursor` of the page before (400 `invalid_cursor` for anything else). With `response`, a response's id (400 `invalid_response` for anything else), the answer holds that one response of the survey and applies no view, or no response when the survey doesn't have it: the results page reads a response this way for a link that names it. `listSurveyResponsesInTransaction` gives the responses in view, newest first: each with its `id`, `versionId` and `version`, `channel`, `status`, `test`, `repeatOf`, `language`, `startedAt`, `endedAt`, `receptionist`, `sign`, `callId`, `conversationId`, `followUp`, `contact`, `cohorts`, and `answers` in the order its version asks the questions (`questionKey`, `status`, `value`, `quote`, `source`). `cohorts` names the cohorts the response is in, in the order they were added, each with its `id`, `name` and `reason`, the comparisons that put the response there, such as `recommend ≤ 6`. `repeatOf` is null, or for a repeat the `id` and `startedAt` of the response that counts in its place. `followUp` is the respondent's yes or no to the survey's follow-up question, or null, and `contact`, with the contact's name, phone number and email address, comes only after a yes. Answers 200 `{ responses, versions, nextCursor }`: `versions` has the questions of every version on the page, and `nextCursor` is null after the last page. An id that isn't a survey of the business answers 404 `survey_not_found`. Changes nothing.

Related files: `packages/domain/src/server/surveys/surveyResults.ts`, `apps/admin/src/components/surveys/survey-responses-list.tsx`, `apps/admin/src/components/surveys/survey-results-export.ts`.

**`apps/admin/app/api/surveys/[surveyId]/cohorts/route.ts`**

A survey's cohorts, for the **Cohorts** card of its results page (`survey-cohorts-card.tsx`): groups of its responses that a rule defines ([surveys](../features/surveys.md#know-how-responses-are-sorted-into-cohorts)).

- `GET /api/surveys/[surveyId]/cohorts`: Any member. `listSurveyCohortsInTransaction` (`packages/domain/src/server/surveys/surveyCohorts.ts`) gives the cohorts in the order they were added, each with its `id`, `name`, `description`, `rule` (`match`, `all` or `any`, and up to five `conditions` of `question`, `operator` and `value`), `alert`, `fits`, whether the rule still fits the survey's questions, `sorting`, whether the rule is still being applied to the survey's earlier responses, `createdAt` and `updatedAt`. Beside them come `questions`, the survey's questions as its results list them, which are what a rule may name; they are empty for a survey that was never published. An id that isn't a survey of the business answers 404 `survey_not_found`. Changes nothing. Answers 200 `{ cohorts, questions }`.
- `POST /api/surveys/[surveyId]/cohorts`: business_admin or higher, through `minimumRole`. `readSurveyCohortInput` (`surveyCohortInput.ts`) checks the body before the session is read: `name`, up to 60 characters once its spaces are tidied (400 `invalid_name`); an optional `description`, up to 200 (400 `invalid_description`); `rule`, read strictly, so a comparison the code doesn't know is refused (400 `invalid_rule`); and an optional `alert`, `none` or `team` (400 `invalid_alert`); anything that isn't an object answers 400 `invalid_body`. `createSurveyCohortInTransaction` takes the survey's cohort lock and refuses a survey that was never published (409 `survey_not_published`), a rule that doesn't fit the survey's questions (422 `cohort_rule_invalid`), a name another cohort of the survey has, whatever the capitals (409 `cohort_name_taken`), and a twenty-first cohort (409 `cohort_limit`). It saves the cohort, writes `survey.cohort_created` to `audit_logs`, and queues the worker's `survey.sortCohorts` job, which sorts the survey's earlier responses by the rule. Answers 201 `{ cohort }`, with `sorting` true.

Related files: `packages/domain/src/server/surveys/surveyCohorts.ts`, `packages/domain/src/server/surveys/surveyCohortInput.ts`, `packages/shared/src/surveys/cohorts.ts`, `apps/worker/src/surveyCohortSort.ts`, `apps/admin/src/components/surveys/survey-cohort-queries.ts`.

**`apps/admin/app/api/surveys/[surveyId]/cohorts/[cohortId]/route.ts`**

One of a survey's cohorts, for the dialog and the menu of the **Cohorts** card.

- `PATCH /api/surveys/[surveyId]/cohorts/[cohortId]`: business_admin or higher. `readSurveyCohortPatch` wants at least one of `name`, `description`, `rule` and `alert`, each checked as for a new cohort (400 `invalid_body`, `invalid_name`, `invalid_description`, `invalid_rule`, `invalid_alert`). `updateSurveyCohortInTransaction` takes the survey's cohort lock, answers 404 `survey_not_found` or `cohort_not_found` for an id the business or the survey doesn't have, and refuses a rule that doesn't fit (422 `cohort_rule_invalid`) and a name another cohort has (409 `cohort_name_taken`). A rule that differs from the one kept is the cohort's next revision and queues `survey.sortCohorts`, and the cohort says `sorting` until the job has applied it; a new name, description or alert sorts nothing, and an alert newly turned on tells nobody of the responses the cohort already has. It writes `survey.cohort_updated` to `audit_logs`. Answers 200 `{ cohort }`.
- `DELETE /api/surveys/[surveyId]/cohorts/[cohortId]`: business_admin or higher. `deleteSurveyCohortInTransaction` removes the cohort with its rows of membership, leaves the responses, and writes `survey.cohort_deleted`. An id the survey doesn't have answers 404 `cohort_not_found`, and a survey the business doesn't have 404 `survey_not_found`. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/surveys/surveyCohorts.ts`, `packages/domain/src/server/surveys/surveyCohortInput.ts`, `apps/admin/src/components/surveys/survey-cohort-dialog.tsx`.

### Info packages

On `develop/autoresponder` ([info packages](../features/info-packages.md)). Every route answers 404 `not_found` while `PACKAGES_ENABLED` is off (`requirePackagesEnabled` in `apps/admin/src/lib/packages-setting.ts`). A package email's own links are in [section 6](#info-package-email-links).

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/packages` | The packages in use, newest first, or with `view=archived` the archived ones, with what the plan allows and what the business uses of it | Member | `apps/admin/app/api/packages/route.ts` |
| POST | `https://demo.alloplace.com/api/packages` | Add a package as a draft (`name`; optional `offerWhen`) (answers 201) | Admin+ | `apps/admin/app/api/packages/route.ts` |
| GET | `https://demo.alloplace.com/api/packages/{packageId}` | One package with its files and links, its receptionists, its revision and what it still lacks | Member | `apps/admin/app/api/packages/[packageId]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/packages/{packageId}` | Save its name, when to offer it, its items (each one it keeps by its `id` alone, a new one as an upload's `storageObjectId` or a `url`), its email and the email in other languages (`emailTranslations`), its link days, attachments, whether chats share its link (`chatLink`) or receptionists, with the `revision` it was loaded at | Admin+ | `apps/admin/app/api/packages/[packageId]/route.ts` |
| POST | `https://demo.alloplace.com/api/packages/{packageId}` | Switch it on, pause, archive or restore it (`action`) | Admin+ | `apps/admin/app/api/packages/[packageId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/packages/{packageId}` | Delete a package that was never sent | Admin+ | `apps/admin/app/api/packages/[packageId]/route.ts` |
| POST | `https://demo.alloplace.com/api/packages/{packageId}/test` | Email the package to the signed-in person's own address as a test, in the language asked for | Admin+ | `apps/admin/app/api/packages/[packageId]/test/route.ts` |
| GET | `https://demo.alloplace.com/api/package-settings` | The business's sending settings, its pause, and values to start an empty form from | Member | `apps/admin/app/api/package-settings/route.ts` |
| PUT | `https://demo.alloplace.com/api/package-settings` | Save the sending settings | Admin+ | `apps/admin/app/api/package-settings/route.ts` |
| POST | `https://demo.alloplace.com/api/package-settings` | Resume a paused business's sending (`action: "resume"`) | Admin+ | `apps/admin/app/api/package-settings/route.ts` |
| GET | `https://demo.alloplace.com/api/package-deliveries` | The Sent log: package emails and requests that wait for the team, newest first, 50 at a time (query: `cursor`, `packageId`, `callId`, `contactId`, `status`, `limit` up to 100), with the days they are kept and how many requests wait (`waiting`) | Member | `apps/admin/app/api/package-deliveries/route.ts` |
| POST | `https://demo.alloplace.com/api/package-deliveries` | The team's Send a package: `email`, optional `firstName`, and `packageId` with an optional `contactId` or `callId`, or a request's `requestId`, which the send replaces; answers `sentTo` and `deliveryId`, or a refusal's code | Scheduler+ | `apps/admin/app/api/package-deliveries/route.ts` |
| POST | `https://demo.alloplace.com/api/package-deliveries/{deliveryId}` | Send a package email again (`action: "resend"`), turn an email's or a chat's link off (`action: "turnLinkOff"`) or dismiss a request (`action: "dismiss"`) | Scheduler+ | `apps/admin/app/api/package-deliveries/[deliveryId]/route.ts` |

#### Entry files

**`apps/admin/app/api/packages/route.ts`**

- `GET /api/packages`: any member. `view` must be `current` or `archived` (400 `invalid_view`). `listInfoPackagesInTransaction` and `loadInfoPackageUsageInTransaction` (`packages/domain/src/server/infoPackages/`) answer `{ packages, usage }`, each package with `everSent`, true once an email of it was queued, tests aside.
- `POST /api/packages`: business_admin or higher. `readInfoPackageCreateInput` checks the name and `offerWhen`; `createInfoPackageInTransaction` refuses a plan without packages or at its limit (409 `info_package_plan_limit`) and a name in use (409 `info_package_name_taken`), saves a draft that every receptionist would offer, and writes `info_package.created`.

**`apps/admin/app/api/packages/[packageId]/route.ts`**

- `GET`: any member; 404 `info_package_not_found` for an id the business doesn't have, or one that isn't a UUID, as for the other methods here.
- `PATCH`: business_admin or higher. `readInfoPackagePatch` checks each field (400 `invalid_*`); `updateInfoPackageInTransaction` answers 409 `info_package_conflict` when the revision moved on, `info_package_archived` for an archived package and `info_package_incomplete` when a package that is on would lose what it needs, an emptied subject included, writes `info_package.updated`, and refreshes the business's snapshot when the package is on.
- `POST`: business_admin or higher. `action` is `activate`, `pause`, `archive` or `restore` (400 `invalid_action`); `setInfoPackageStatusInTransaction` answers 409 `info_package_status` for a move its status doesn't allow and `info_package_incomplete` when switching on a package that lacks something.
- `DELETE`: business_admin or higher. `deleteInfoPackageInTransaction` answers 409 `info_package_sent` for a package that was ever sent, and writes `info_package.deleted`.

**`apps/admin/app/api/packages/[packageId]/test/route.ts`**

- `POST /api/packages/[packageId]/test`: business_admin or higher; an id that isn't a UUID answers 404. `requestInfoPackageSendInTransaction` with the session's own email and first name, channel `dashboard` and request `test`, in the body's `locale`, one of `en`, `fr`, `es` and `sr` (400 `invalid_locale` for another), else the dashboard's language. A refusal answers through `infoPackageRefusalError` ([info packages](../features/info-packages.md#limits)); otherwise `{ sentTo, deliveryId }`.

**`apps/admin/app/api/package-settings/route.ts`**

- `GET`: any member. `PUT`: business_admin or higher; `readInfoPackageSettingsInput` needs a sender name, a reply-to address and a mailing address, and checks the contact line and an `https://` privacy link. `POST`: business_admin or higher, `action: "resume"` only (400 `invalid_action`); `resumeInfoPackageSendingInTransaction` clears the pause and writes `info_package_sending.resumed`.

**`apps/admin/app/api/package-deliveries/route.ts`**

- `GET /api/package-deliveries`: any member. A `packageId` that isn't a UUID answers 400 `invalid_package`, a `callId` that isn't one 400 `invalid_call`, and a `contactId` 400 `invalid_contact`; a `status` that isn't one answers 400 `invalid_status`, and a `limit` outside 1 to 100 400 `invalid_limit`. `callId` keeps one call's emails, for the call's page, `status=requested` the requests that wait for the team, and `status=shared` the download links website chats showed. `listInfoPackageDeliveriesInTransaction` answers `{ deliveries, nextCursor }`, each with its link's state, plus `retentionDays` from the plan and `waiting` from `countInfoPackageRequestsInTransaction`.
- `POST /api/package-deliveries`: scheduler or higher. `readInfoPackageHandSendInput` reads `email` (400 `invalid_email`), `firstName` (letters, or null or empty for none; 400 `invalid_firstName`), and `packageId` or `requestId` (400 `invalid_package` without either), with an optional `contactId` or `callId`. `sendInfoPackageByHandInTransaction` sends it as the team, with the same checks as any send and the same day allowed, and answers `{ sentTo, deliveryId }` or the refusal's code; a request that is gone answers 404 `info_package_request_not_found`, and an unknown call or contact 404 `not_found`.

**`apps/admin/app/api/package-deliveries/[deliveryId]/route.ts`**

- `POST /api/package-deliveries/[deliveryId]`: scheduler or higher. `action: "resend"` runs `resendInfoPackageDeliveryInTransaction`, the same checks as any send with the same day allowed, and answers `{ sentTo, deliveryId }` or the refusal; a test answers 409 `info_package_delivery_test`. `action: "turnLinkOff"` runs `turnOffInfoPackageLinkInTransaction`, which raises the link's version and writes `info_package.link_turned_off`, and answers `{ delivery }`. `action: "dismiss"` runs `dismissInfoPackageRequestInTransaction`, which deletes a request that wasn't sent and writes `info_package.request_dismissed`, and answers `{ dismissed: true }`, or 404 `info_package_request_not_found` for anything else. `resend` and `turnLinkOff` answer 409 `info_package_request_not_sent` for a request, and `resend` 409 `info_package_chat_link` for a link a website chat showed, which went to no address. An id the business doesn't have answers 404 `info_package_delivery_not_found`.

Related files: `packages/domain/src/server/infoPackages/` (`library.ts`, `input.ts`, `settings.ts`, `limits.ts`, `sending.ts`, `deliveries.ts`), `packages/shared/src/infoPackages.ts`.

### Knowledge

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/knowledge` | Knowledge documents and website imports | Member | `apps/admin/app/api/knowledge/route.ts` |
| POST | `https://demo.alloplace.com/api/knowledge` | Add a knowledge source (`businessId`, `title`, `sourceType`; `sourceUrl` for a website, and `websiteRules` giving its pages under paths to receptionists). Needs `businessId` in the body. | Admin+ | `apps/admin/app/api/knowledge/route.ts` |
| GET | `https://demo.alloplace.com/api/knowledge/{documentId}` | A document's text | Member | `apps/admin/app/api/knowledge/[documentId]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/knowledge/{documentId}` | Turn a document on or off (`active`), or `action` = `retry`, `cancel` or `expand` (read the rest of a website) | Admin+ | `apps/admin/app/api/knowledge/[documentId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/knowledge/{documentId}` | Delete a document | Admin+ | `apps/admin/app/api/knowledge/[documentId]/route.ts` |
| GET | `https://demo.alloplace.com/api/knowledge/embedding-status` | How many knowledge chunks are indexed, waiting or failed | Member | `apps/admin/app/api/knowledge/embedding-status/route.ts` |
| GET | `https://demo.alloplace.com/api/knowledge/snippets` | Snippets: short written answers | Member | `apps/admin/app/api/knowledge/snippets/route.ts` |
| POST | `https://demo.alloplace.com/api/knowledge/snippets` | Add a snippet (`title`, `content`; optional `tags`, `priority`, `active`, and `audience` with `receptionistIds`). Needs `businessId`. | Admin+ | `apps/admin/app/api/knowledge/snippets/route.ts` |
| PATCH | `https://demo.alloplace.com/api/knowledge/snippets/{snippetId}` | Change a snippet, and who it's for (`audience`, `receptionistIds`) | Admin+ | `apps/admin/app/api/knowledge/snippets/[snippetId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/knowledge/snippets/{snippetId}` | Delete a snippet | Admin+ | `apps/admin/app/api/knowledge/snippets/[snippetId]/route.ts` |
| GET | `https://demo.alloplace.com/api/knowledge/questions` | The open questions the receptionist couldn't answer, most asked first, and how many are open (fork PR #105), each with who heard it, and `receptionist` for one receptionist's | Member | `apps/admin/app/api/knowledge/questions/route.ts` |
| PATCH | `https://demo.alloplace.com/api/knowledge/questions/{questionId}` | Answer an open question (`action: "answer"`, `answer`, and `audience`), saving the answer as a text entry, or dismiss it (`action: "dismiss"`) (fork PR #105) | Admin+ | `apps/admin/app/api/knowledge/questions/[questionId]/route.ts` |
| GET | `https://demo.alloplace.com/api/knowledge/audience` | The receptionists each article chosen for some is for, with the website rule that chose a page (fork PR #129) | Member | `apps/admin/app/api/knowledge/audience/route.ts` |
| POST | `https://demo.alloplace.com/api/knowledge/audience` | Change who up to 500 articles are for (`documentIds`, `snippetIds`, `audience`; with `chosen`, `mode` and `receptionistIds`) | Admin+ | `apps/admin/app/api/knowledge/audience/route.ts` |
| GET | `https://demo.alloplace.com/api/knowledge/website-rules` | Website rules: the pages of a website under a path given to one receptionist, with how many pages each gave | Member | `apps/admin/app/api/knowledge/website-rules/route.ts` |
| POST | `https://demo.alloplace.com/api/knowledge/website-rules` | Add a website rule (`rootDocumentId`, `pathPrefix`, `receptionistId`; answers 201) | Admin+ | `apps/admin/app/api/knowledge/website-rules/route.ts` |
| DELETE | `https://demo.alloplace.com/api/knowledge/website-rules/{ruleId}` | Delete a website rule and the links it made | Admin+ | `apps/admin/app/api/knowledge/website-rules/[ruleId]/route.ts` |
| GET | `https://demo.alloplace.com/api/knowledge/starter` | The business's industry and its starter knowledge: the live load, its status and outcome, each item and whether someone changed it (fork PR #265, on `develop/r3`) | Member | `apps/admin/app/api/knowledge/starter/route.ts` |
| POST | `https://demo.alloplace.com/api/knowledge/starter` | Add an industry's starter knowledge, change the industry, or try a partial, failed or stalled load again (`industry`; answers 202) | Admin+ | `apps/admin/app/api/knowledge/starter/route.ts` |
| DELETE | `https://demo.alloplace.com/api/knowledge/starter` | Remove the starter knowledge, keeping what someone changed | Admin+ | `apps/admin/app/api/knowledge/starter/route.ts` |
| POST | `https://demo.alloplace.com/api/knowledge/starter/review` | Mark the starter knowledge reviewed | Admin+ | `apps/admin/app/api/knowledge/starter/review/route.ts` |

#### Entry files

**`apps/admin/app/api/knowledge/route.ts`**

Lists knowledge sources for the Knowledge screen, onboarding and the setup guide, and adds a website as a source from the Knowledge screen. The onboarding website step used it too until fork PR #127, which made that step only save the address.

- `GET /api/knowledge`: Any member: `withOperatorTransaction` with no `minimumRole`. Selects the business's `knowledge_documents` sorted by title, each with `websiteImport` (its `website_ingestion_jobs` row as JSON) and `textContent` (the first 500 characters of its first chunk). Changes nothing. Answers 200 `{ documents }`.
- `POST /api/knowledge`: Requires business_admin or higher, checked by `requireBusinessAdmin` inside `createKnowledgeDocument` (`packages/domain/src/server/knowledge.ts`); the route runs `requireApiSession`. Needs `businessId`, `title` and `sourceType` in the body (400). For a website it normalizes `sourceUrl` (422 `website_url_invalid`), saves it as the business website and advances the onboarding stage when `onboarding` is true or the business is still on `website` (the dashboard's onboarding stopped calling this route in fork PR #127), reuses an existing source with that URL (re-queuing a failed or cancelled one), or inserts `knowledge_documents` and `website_ingestion_jobs` rows and queues `knowledge.crawlWebsite`. Since fork PR #129, `websiteRules`, a list of `{ pathPrefix, receptionistId }` read by `readWebsiteImportRules` (400 `invalid_website_rule`), are made with the source, so the crawl gives the pages under each path to that receptionist from its first page. `GET` now also returns each document's `audience`. Answers 201 `{ documentId }`.

Related files: `packages/domain/src/server/knowledge.ts`, `packages/domain/src/server/knowledgeUrl.ts`, `apps/admin/src/components/live-knowledge-surface.tsx`, `apps/admin/src/components/onboarding-website-surface.tsx`.

**`apps/admin/app/api/knowledge/[documentId]/route.ts`**

Acts on one knowledge source from the Knowledge screen and the setup guide: shows its extracted text, turns it on or off, retries, cancels or expands its crawl, or deletes it.

- `GET /api/knowledge/{documentId}`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `getKnowledgeDocumentContent` (`packages/domain/src/server/knowledge.ts`). An unknown document answers 404. Changes nothing. Answers 200 `{ document, content }`, the content being its chunks joined in order.
- `PATCH /api/knowledge/{documentId}`: Requires business_admin or higher, checked by `requireBusinessAdmin` in each domain call (knowledge.ts). A boolean `active` calls `setKnowledgeDocumentActive` (404), which queues `snapshot.refresh`, `business.generateSummary` and `business.extractHours`. `action` `retry` calls `retryKnowledgeDocument`, which resets the document and queues `knowledge.crawlWebsite` or `knowledge.extractDocument`; `cancel` calls `cancelKnowledgeDocument` (409 unless processing); `expand` calls `expandWebsiteCrawl`, re-crawling a website at the full page limit (404, or 400 for a non-website). Anything else answers 400. Answers 200 `{ ok: true }`.
- `DELETE /api/knowledge/{documentId}`: Requires business_admin or higher, checked inside `deleteKnowledgeDocument` (knowledge.ts). Deletes the document's `knowledge_chunks` and its `knowledge_documents` row, then queues `snapshot.refresh`, `business.generateSummary` and `business.extractHours`. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/knowledge.ts`, `packages/domain/src/server/businessHours.ts`, `apps/admin/src/components/live-knowledge-surface.tsx`.

**`apps/admin/app/api/knowledge/embedding-status/route.ts`**

Reports how many of the business's knowledge chunks carry embeddings from the embedding provider configured now. No client code in the repository calls it.

- `GET /api/knowledge/embedding-status`: Any member: `withOperatorTransaction` with no `minimumRole`. Takes the `fingerprint` of `createEmbeddingProvider()` (`packages/providers/src/ai/embeddingProvider.ts`), null when no provider is configured, and counts the business's `knowledge_chunks`: all, completed with that fingerprint, failed, and without a fingerprint. Changes nothing. Answers 200 `{ fingerprint, total, matching, completed, pending, failed, missing }`; `completed` repeats `matching`, and `pending` is what remains after matching and failed.

Related files: `packages/providers/src/ai/embeddingProvider.ts`.

**`apps/admin/app/api/knowledge/snippets/route.ts`**

Lists and adds text snippets, short knowledge entries the operator writes or pastes, for the Knowledge screen and the onboarding knowledge step.

- `GET /api/knowledge/snippets`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `listKnowledgeSnippets` (`packages/domain/src/server/knowledge.ts`). Changes nothing. Answers 200 `{ snippets }`, highest priority first, then by title.
- `POST /api/knowledge/snippets`: Requires business_admin or higher, checked by `requireBusinessAdmin` inside `createKnowledgeSnippet` (knowledge.ts); the route runs `requireApiSession`. Takes `businessId` only from `?businessId=` or `x-business-id`, and needs a nonblank `title` and `content` (400); `tags`, `priority` and `active` are optional. Since fork PR #129, `audience: "chosen"` with `receptionistIds` makes the entry for those receptionists only, in the same save (`readKnowledgeAudienceChoice`; 400 `invalid_audience`, 409 `receptionist_archived`); without it the entry is for everyone. Inserts a `knowledge_snippets` row and queues `snapshot.refresh`, `business.generateSummary` and `business.extractHours`. Answers 201 `{ snippetId }`. `GET` returns each entry's `audience` too.

Related files: `packages/domain/src/server/knowledge.ts`, `apps/admin/src/components/live-knowledge-surface.tsx`, `apps/admin/src/components/onboarding-knowledge-surface.tsx`.

**`apps/admin/app/api/knowledge/snippets/[snippetId]/route.ts`**

Edits or deletes one knowledge snippet from the Knowledge screen (`live-knowledge-surface.tsx`).

- `PATCH /api/knowledge/snippets/{snippetId}`: Requires business_admin or higher, checked inside `updateKnowledgeSnippet` (`packages/domain/src/server/knowledge.ts`); `requireOperatorBusiness` picks the business. Passes the body's `title`, `content`, `tags`, `priority` and `active` without type checks. Since fork PR #129, an `audience` (`everyone`, or `chosen` with `receptionistIds`) changes who the entry is for in the same save (400 `invalid_audience`). Updates the `knowledge_snippets` row and queues `snapshot.refresh`, `business.generateSummary` and `business.extractHours`. Answers 200 `{ ok: true }`.
- `DELETE /api/knowledge/snippets/{snippetId}`: Requires business_admin or higher, checked inside `deleteKnowledgeSnippet` (knowledge.ts). Deletes the row and queues the same three outbox events. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/knowledge.ts`, `apps/admin/src/components/live-knowledge-surface.tsx`.

**`apps/admin/app/api/knowledge/questions/route.ts`**

Lists the business's open unanswered questions for the Questions page (`/agent/questions`, fork PR #107) and Home's card (fork PR #105, [unanswered questions](../features/unanswered-questions.md)).

- `GET /api/knowledge/questions`: Any member: `requireOperatorBusiness`, then `requireBusinessMembership` inside `listOpenUnansweredQuestions` (`packages/domain/src/server/unansweredQuestions.ts`). Changes nothing. Answers 200 `{ questions, openCount }`: a page of open `unanswered_questions` rows, `limit` of them (1 to 50, 50 without it) from `offset` (0 without it), most asked first, then most recently asked, each with `id`, `question`, `timesAsked`, `firstAskedAt`, `lastAskedAt`, `lastChannel`, `lastCallId` and `lastConversationId`, and since fork PR #129 the receptionists that heard it, and the count of every open one. `receptionist=<id>` keeps the questions that receptionist heard (400 `invalid_receptionist` for something that isn't an id). Home asks only for owners and admins.

Related files: `packages/domain/src/server/unansweredQuestions.ts`, `apps/admin/src/components/unanswered-questions-section.tsx`, `apps/admin/src/components/live-questions-surface.tsx`, `apps/admin/src/components/live-overview-surface.tsx`.

**`apps/admin/app/api/knowledge/questions/[questionId]/route.ts`**

Answers or dismisses one open question from the Questions page (fork PR #105; the page since fork PR #107).

- `PATCH /api/knowledge/questions/{questionId}`: Requires business_admin or higher, checked by `requireBusinessAdmin` inside each domain call (`packages/domain/src/server/unansweredQuestions.ts`); `requireOperatorBusiness` picks the business. `action: "answer"` needs a non-empty `answer` (400 otherwise, and 400 `answer_too_long` past 5,000 characters); `answerUnansweredQuestion` locks the row, adds a text entry titled with the question through `createKnowledgeSnippetInTransaction`, which queues the snapshot refresh like any new entry, and marks the question answered. Since fork PR #129 the entry is for every receptionist unless `audience` is `asked` (the receptionists that heard it) or `chosen` with `receptionistIds` (`readUnansweredAnswerAudience`; 400 `invalid_audience`). Answers 200 `{ snippetId }`, with the `audience` and `receptionistIds` saved. `action: "dismiss"` marks it dismissed and answers 200 `{ ok: true }`. Any other `action` is 400. A question the business doesn't have, or an id that isn't a UUID, is 404 `not_found`; one already answered or dismissed is 409 `question_resolved`.

Related files: `packages/domain/src/server/unansweredQuestions.ts`, `packages/domain/src/server/knowledge.ts`, `apps/admin/src/components/unanswered-questions-section.tsx`.

**`apps/admin/app/api/knowledge/audience/route.ts`**

Who each article is for, on the Knowledge page (fork PR #129): its **Available to** column, and the change offered for the rows selected.

- `GET /api/knowledge/audience`: Any member: `withOperatorTransaction` without `minimumRole`. `knowledgeAudienceLinksInTransaction` (`packages/domain/src/server/knowledgeAudience.ts`) reads `knowledge_document_receptionists` and `knowledge_snippet_receptionists`. Articles for everyone have no entry. Changes nothing. Answers 200 `{ documents, snippets }`: for each chosen file or page, its receptionists with the `websiteRuleId` that chose it, if a rule did; for each chosen text entry, its receptionists.
- `POST /api/knowledge/audience`: business_admin or higher. `readKnowledgeAudienceChange` needs `documentIds` and `snippetIds` that are ids, in any letter case, at least one and up to 500 in all (400 `invalid_articles`), and `audience` `everyone`, or `chosen` with `mode` `add`, `remove` or `replace` and at least one receptionist id (400 `invalid_audience`). `changeKnowledgeAudienceInTransaction` refuses an unknown receptionist (404 `receptionist_not_found`) or an archived one (409 `receptionist_archived`), skips articles deleted meanwhile, writes `knowledge.audience_changed` to `audit_logs` and refreshes the snapshot. Answers 200 `{ documents, snippets }`, how many of each it changed.

Related files: `packages/domain/src/server/knowledgeAudience.ts`, `apps/admin/src/components/knowledge-audience.tsx`, `apps/admin/src/components/live-knowledge-surface.tsx`.

**`apps/admin/app/api/knowledge/website-rules/route.ts`**

Website rules on the Knowledge page (fork PR #129): each gives the pages of a website the business added under a path, such as `/stores/kitsilano/`, to one receptionist, now and on every later crawl.

- `GET /api/knowledge/website-rules`: Any member. `listWebsiteRulesInTransaction` (`packages/domain/src/server/knowledgeAudience.ts`) returns each rule with its website, path, receptionist and `pages`, how many pages it gave. Changes nothing. Answers 200 `{ rules }`.
- `POST /api/knowledge/website-rules`: business_admin or higher. `readWebsiteRuleInput` needs a website's `rootDocumentId`, a `pathPrefix` on the site and a `receptionistId` (400 `invalid_website_rule`); ids may come in any letter case, as on every route. A path typed with letters such as `é` is saved percent-encoded, as page addresses are (`/caf%C3%A9/`), and the list shows it as typed. `createWebsiteRuleInTransaction` needs a website the business added (404 `knowledge_not_found`, or 400 `invalid_website_rule` for a file or text), an active or paused receptionist (404, or 409 `receptionist_archived`) and a rule the site doesn't have yet (409 `website_rule_exists`). It gives the site's pages already read under the path to the receptionist, writes `website_rule.created` with how many it gave and, when it gave any, refreshes the snapshot; the worker applies the rule to each page later crawls save. Answers 201 `{ rule }`.

Related files: `packages/domain/src/server/knowledgeAudience.ts`, `apps/admin/src/components/knowledge-website-rules.tsx`, `apps/worker/src/handlers.ts`.

**`apps/admin/app/api/knowledge/website-rules/[ruleId]/route.ts`**

Deletes one website rule from the Knowledge page's **Website rules** (fork PR #129).

- `DELETE /api/knowledge/website-rules/{ruleId}`: business_admin or higher. An id that isn't a UUID, or a rule the business doesn't have, answers 404 `website_rule_not_found`. `deleteWebsiteRuleInTransaction` (`packages/domain/src/server/knowledgeAudience.ts`) deletes the rule and the links it made: a page it left chosen for nobody goes back to everyone, while one someone also chose receptionists for keeps them. It writes `website_rule.deleted` and refreshes the snapshot. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/knowledgeAudience.ts`, `apps/admin/src/components/knowledge-website-rules.tsx`.

**`apps/admin/app/api/knowledge/starter/route.ts`**

The Knowledge page's starter knowledge card (`StarterKnowledgeCard`, fork PR #265, on `develop/r3`). Every method answers 404 `not_found` while `STARTER_KNOWLEDGE_ENABLED` is off, which the card takes as nothing to show ([starter knowledge](../features/starter-knowledge.md#manage-it-on-the-knowledge-page)).

- `GET /api/knowledge/starter`: `requireOperatorBusiness`, then `getStarterKnowledge` (`packages/domain/src/server/starterKnowledge.ts`), which needs membership and returns `businesses.industry` and the live row of `starter_knowledge_loads` with its items from `starter_knowledge_items`, each marked `changed` when its target is no longer as the loader wrote it, and `stalled` true for a load still queued or loading ten minutes after anything last happened to it.
- `POST /api/knowledge/starter`: `parseBody` needs `industry`, 1 to 64 characters. `applyStarterKnowledge` checks business_admin and calls `requestStarterKnowledgeInTransaction` with origin `knowledge_page`: an industry not on offer is 400 `unknown_industry`, whether no template has its key or the deployment leaves it out (`isStarterIndustryOffered`), unless it is the industry the business already has; the same industry, version and language changes nothing unless the load is partial, failed or stalled, which it queues again; anything else replaces the live load and queues `knowledge.loadStarter`. Answers 202 with the new state.
- `DELETE /api/knowledge/starter`: `removeStarterKnowledge` checks business_admin, deletes the untouched items' targets, keeps the rest as the owner's, marks the load `removed` and records `knowledge.starter_removed`. Answers `{ deleted, ownerKept }`, or 404 without starter knowledge.

The card's picker shows the industries the deployment offers, which the Knowledge page reads with `offeredStarterIndustryKeys` and hands down, and the business's own industry when that one isn't offered any more.

Related files: `packages/domain/src/server/starterKnowledge.ts`, `packages/domain/src/server/starterKnowledgeOffer.ts`, `packages/domain/src/server/starterKnowledgeTracking.ts`, `apps/admin/src/components/starter-knowledge-card.tsx`, `apps/admin/app/(dashboard)/agent/knowledge/page.tsx`.

**`apps/admin/app/api/knowledge/starter/review/route.ts`**

Ends the card's request to review the starter knowledge.

- `POST /api/knowledge/starter/review`: 404 while the switch is off. `markStarterKnowledgeReviewed` checks business_admin and sets `reviewed_at` on the live load, once. 404 without starter knowledge.

Related files: `packages/domain/src/server/starterKnowledge.ts`, `apps/admin/src/components/starter-knowledge-card.tsx`.

### Uploads and file storage

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| POST | `https://demo.alloplace.com/api/uploads` | Start a knowledge file upload (25 MB at most, with a SHA-256 checksum), or on `develop/autoresponder` an info package file (purpose `package`, 404 while `PACKAGES_ENABLED` is off); answers with where to send the file | Admin+ | `apps/admin/app/api/uploads/route.ts` |
| PUT | `https://demo.alloplace.com/api/uploads` | Finish the upload, which starts reading the file | Admin+ | `apps/admin/app/api/uploads/route.ts` |
| GET | `https://demo.alloplace.com/api/uploads` | A download link for a stored file (`businessId`, `objectId`, optional `range`) | Member | `apps/admin/app/api/uploads/route.ts` |
| PUT | `https://demo.alloplace.com/api/storage/local` | Receive an uploaded file. Only with the local storage backend; the signed `?token=` from `POST /api/uploads` is the permission. | Signed token | `apps/admin/app/api/storage/local/route.ts` |
| GET | `https://demo.alloplace.com/api/storage/local` | Serve a stored file. Only with the local storage backend; signed `?token=`. | Signed token | `apps/admin/app/api/storage/local/route.ts` |

#### Entry files

**`apps/admin/app/api/uploads/route.ts`**

The dashboard's three-step knowledge document upload (`storage-upload.ts`): POST reserves an object and returns a signed upload URL, the browser sends the bytes there, and PUT finalizes it so indexing starts. GET returns a short-lived download URL.

- `GET /api/uploads`: `requireApiSession`; `businessId`, `objectId` and an optional `range` are parsed with `uploadDownloadRequestSchema`. `createObjectDownload` (`packages/domain/src/server/storage.ts`) requires membership in any role and a ready `storage_objects` row still within retention, then asks the storage provider for a five-minute download URL (S3 presigned, or `/api/storage/local`). Answers 200 `{ url, fileName, contentType, length }`, plus `headers` when a range was asked for. No dashboard component in this commit calls this GET.
- `POST /api/uploads`: `requireApiSession`; the body must pass `uploadCreateRequestSchema` (purpose `knowledge` only, an allowed content type, a SHA-256 `checksum`). `createUpload` (`packages/domain/src/server/storage.ts`) checks business_admin, enforces the 25 MB document cap (`planUpload`), inserts a pending `storage_objects` row that expires after 24 hours, and gets an upload URL and headers from the storage provider. Answers 201 `{ objectId, key, url, headers }`.
- `PUT /api/uploads`: `requireApiSession`; the body must pass `uploadFinalizeRequestSchema`. `finalizeUpload` (`packages/domain/src/server/storage.ts`) needs membership and a pending row, reads the stored object's metadata (`headObject`), and requires its length, type and checksum to match the request and the reservation. Then, as business_admin, `completeUploadInTransaction` refuses a plan whose knowledge storage is full, marks the row ready, inserts a pending `knowledge_documents` row and enqueues `knowledge.extractDocument`. Since fork PR #129, a knowledge file's `audience: "chosen"` with `receptionistIds` makes it for those receptionists from the start, in the same transaction (400 `invalid_audience` for anything but a knowledge file). On `develop/autoresponder`, an info package file is marked ready with a keeping date a day on, which a package's **Save** clears, so one the editor never saved goes with the storage sweep ([info packages](../features/info-packages.md#know-what-a-package-is)). Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/storage.ts`, `apps/admin/src/lib/storage-upload.ts`, `packages/contracts/src/index.ts`, `apps/admin/src/lib/storage.ts`.

**`apps/admin/app/api/storage/local/route.ts`**

The byte endpoint of the local-disk storage backend (`LocalStorageProvider`, the default without S3 settings). Browsers and API clients upload to it, and file downloads (knowledge files, call recordings) read from it, through short-lived signed URLs.

- `PUT /api/storage/local`: No cookie: the `token` query parameter is the authorization, an HMAC-signed upload token from `LocalStorageProvider.createUpload` (15 minutes; `LOCAL_STORAGE_SIGNING_SECRET` or `INTERNAL_SERVICE_SECRET`), and the proxy exempts this path from its CSRF check. A missing, invalid or expired token answers 403. `Content-Type` must equal the signed type and `x-lobbystack-checksum-sha256` the signed checksum (400). `putObjectStream` streams the body to a temporary file, enforcing the signed length and SHA-256 (400), then moves the object and its metadata file into place. Answers 204. Because `proxy.ts` runs first, Next.js reads the body before this route does and keeps 25 MB of it at most (`proxyClientMaxBodySize` in `apps/admin/next.config.ts`, 10 MB unless set, which fork PR #138 raised with the upload limit); a longer body arrives cut short and fails the length check.
- `GET /api/storage/local`: Authorized by a signed download token from `createDownloadUrl` (403 when missing, invalid or expired). It reads the object's metadata (404 when absent) and streams the file, applying the token's signed `range`, else the request's `Range` header (416 for a bad range). Answers 200, or 206 with `content-range`, with `accept-ranges: bytes`, `private, no-store`, and the stored content type and length. Both methods answer 500 when local storage isn't the configured backend.

**What a failure says (fork PR #201, AUDIT-009).** Each refusal is a typed error from `packages/providers/src/storage/local.ts` carrying the status it deserves: `LocalStorageTokenError` 403, `LocalStorageValidationError` 400, `LocalStorageRangeError` 416. Its message is fixed text about what the caller did. Anything else is a server fault: the caller gets "Storage upload failed." or "Storage download failed." with an `errorId`, also sent as `x-error-id`, and the real message goes to the logs through `reportServerError`. Until then both catch blocks answered with whatever the exception said, including file-system paths, and chose the status by searching that text, so any message containing the word "token" became a 403.

Related files: `packages/providers/src/storage/local.ts`, `packages/providers/src/storage/provider.ts`, `apps/admin/src/lib/storage-upload.ts`, `apps/admin/src/lib/error-reporting.ts`, `apps/admin/proxy.ts`.

### Phone numbers

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/phone-numbers` | Active numbers, any claim in progress, and the business's one replacement | Member | `apps/admin/app/api/phone-numbers/route.ts` |
| DELETE | `https://demo.alloplace.com/api/phone-numbers` | Release a number (`phoneNumberId`); the release is scheduled. Needs `businessId`. | Admin+ | `apps/admin/app/api/phone-numbers/route.ts` |
| POST | `https://demo.alloplace.com/api/phone-numbers/replacement/search` | Find numbers for the replacement (`selection`, `limit`) | Admin+ | `apps/admin/app/api/phone-numbers/replacement/search/route.ts` |
| POST | `https://demo.alloplace.com/api/phone-numbers/replacement/claim` | Claim the replacement number (`claimToken`; answers 202). Needs `businessId`. | Admin+ | `apps/admin/app/api/phone-numbers/replacement/claim/route.ts` |
| GET | `https://demo.alloplace.com/api/phone-numbers/replacement/claim/{claimId}` | Where a replacement claim stands | Admin+ | `apps/admin/app/api/phone-numbers/replacement/claim/[claimId]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/phone-numbers/{phoneNumberId}` | Choose who answers a number (`receptionistId`; fork PR #129) | Admin+ | `apps/admin/app/api/phone-numbers/[phoneNumberId]/route.ts` |

#### Entry files

**`apps/admin/app/api/phone-numbers/route.ts`**

Lists the business's active phone numbers and open number claims for the phone number settings page and the onboarding number step. DELETE schedules a number's release.

- `GET /api/phone-numbers`: Any member: `withOperatorTransaction` without `minimumRole`. It reads the business's replacement reserved and used times, the caller's own reserved or provisioning claims in `onboarding_number_claim_events`, and every column of the business's active `phone_numbers` rows, oldest first. Answers 200 `{ phoneNumbers, activeClaim, replacement: { reservedAt, usedAt, activeClaim } }`; the screens poll it every second while a claim is open.
- `DELETE /api/phone-numbers`: `requireApiSession`; `businessId` from the query or `x-business-id` and a body `phoneNumberId` are required (400). `schedulePhoneNumberRelease` (`packages/domain/src/server/compliance.ts`) checks business_admin, takes the number-claim lock, expires abandoned claims, refuses a number whose replacement is still being bought (409), sets `reclaim_scheduled_at` to now and enqueues `phoneNumber.reclaim`; the worker then releases the number at Twilio. Answers 200 `{ status: "scheduled" }`.

Related files: `packages/domain/src/server/compliance.ts`, `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/components/live-phone-number-settings-surface.tsx`, `apps/worker/src/handlers.ts`.

**`apps/admin/app/api/phone-numbers/replacement/search/route.ts`**

Searches Twilio for a replacement number from the settings page's number chooser, which also calls it with only a limit for its first suggestions.

- `POST /api/phone-numbers/replacement/search`: `requireOperatorBusiness` and `readJson` with optional `selection` and `limit`. Without `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`, `requireTwilioProvider` answers 503 `phone_numbers_unavailable` before the search counts against the limit (fork PR #105). `assertPhoneNumberSearchAllowed` allows 20 searches per user per 10 minutes (429 or 503). `searchBusinessNumberInventory` (`packages/domain/src/server/phoneNumbers.ts`) runs with purpose `replacement`: business_admin, then 409 when the replacement was already used, no active number remains, or a cloud business has no paid plan, and 400 for an unsupported country. It lists numbers from Twilio and signs a five-minute replacement `claimToken` for each. Answers 200 `{ market, numbers }`.

Related files: `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/lib/phone-number-search-limit.ts`, `apps/admin/src/components/phone-number-chooser.tsx`.

**`apps/admin/app/api/phone-numbers/replacement/claim/route.ts`**

Claims a replacement for the business's number from the chooser on the phone number settings page. A business may replace its number once; the old number is released 30 days after the new one is live.

- `POST /api/phone-numbers/replacement/claim`: `requireApiSession`; `businessId` from the query or `x-business-id` and a body `claimToken` are required (400). `reserveReplacementNumberClaim` (`packages/domain/src/server/phoneNumbers.ts`) verifies the signed offer (400 `number_offer_invalid` or `number_offer_expired`) and that it is a replacement offer for this business and user (400 `number_offer_mismatch`), checks business_admin, reserves through `app.reserve_replacement_number_claim` (refusals map to 400, 409 or 429 codes) and enqueues `phoneNumber.provision` for the worker to buy the number. Answers 202 `{ claimId }`.

Related files: `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/components/phone-number-chooser.tsx`, `apps/worker/src/handlers.ts`.

**`apps/admin/app/api/phone-numbers/replacement/claim/[claimId]/route.ts`**

The settings page's number chooser polls this after claiming a replacement number, until the purchase finishes or fails.

- `GET /api/phone-numbers/replacement/claim/{claimId}`: `requireOperatorBusiness`, then `getOnboardingNumberClaim` (`packages/domain/src/server/phoneNumbers.ts`), which checks business_admin and reads the caller's own claim for the business. A claim whose purpose isn't `replacement` answers 404. Answers 200 `{ claim }`, or `{ claim: null }` when there is none.

Related files: `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/components/phone-number-chooser.tsx`.

**`apps/admin/app/api/phone-numbers/[phoneNumberId]/route.ts`**

Chooses the receptionist that answers one of the business's numbers, from **Answered by** and **Other numbers** on the phone number settings page (fork PR #129).

- `PATCH /api/phone-numbers/{phoneNumberId}`: business_admin or higher. The body must be an object (400 `invalid_body`) whose `receptionistId` is a receptionist id (400 `invalid_receptionist`). `setPhoneNumberReceptionistInTransaction` (`packages/domain/src/server/receptionistEntryPoints.ts`) needs one of the business's active or paused receptionists (404 `receptionist_not_found`; 409 `receptionist_archived`) and one of its numbers (404 `phone_number_not_found`), sets `phone_numbers.receptionist_id` and writes `phone_number.receptionist_changed` to `audit_logs`. A paused receptionist's number is answered by the default one until it resumes. The next call finds it through `app.resolve_receptionist_by_phone`. Answers 200 `{ phoneNumber }`.

Related files: `packages/domain/src/server/receptionistEntryPoints.ts`, `apps/admin/src/components/live-phone-number-settings-surface.tsx`, `apps/admin/src/components/receptionists/entry-point-receptionist.tsx`.

### Onboarding

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| POST | `https://demo.alloplace.com/api/onboarding/stage` | Move to a later onboarding step (`to`), and learn which step to open | Admin+ | `apps/admin/app/api/onboarding/stage/route.ts` |
| POST | `https://demo.alloplace.com/api/onboarding/website` | Save the business's website from the website step (`websiteUrl`), reading nothing | Admin+ | `apps/admin/app/api/onboarding/website/route.ts` |
| GET | `https://demo.alloplace.com/api/onboarding/phone-numbers/suggestion` | Ten suggested numbers | Admin+ | `apps/admin/app/api/onboarding/phone-numbers/suggestion/route.ts` |
| POST | `https://demo.alloplace.com/api/onboarding/phone-numbers/search` | Search for numbers (`selection`, `limit`) | Admin+ | `apps/admin/app/api/onboarding/phone-numbers/search/route.ts` |
| POST | `https://demo.alloplace.com/api/onboarding/phone-numbers/claim` | Claim a number (`claimToken`; answers 202). Needs `businessId`. | Admin+ | `apps/admin/app/api/onboarding/phone-numbers/claim/route.ts` |
| GET | `https://demo.alloplace.com/api/onboarding/phone-numbers/claim/{claimId}` | Where a claim stands | Admin+ | `apps/admin/app/api/onboarding/phone-numbers/claim/[claimId]/route.ts` |
| POST | `https://demo.alloplace.com/api/onboarding/phone-numbers/skip` | Skip the number step | Admin+ | `apps/admin/app/api/onboarding/phone-numbers/skip/route.ts` |
| POST | `https://demo.alloplace.com/api/onboarding/attribution` | Say how you heard about the app (`source`, `referralCode`); finishes onboarding | Admin+ | `apps/admin/app/api/onboarding/attribution/route.ts` |
| POST | `https://demo.alloplace.com/api/onboarding/industry` | The industry step: the industry picked (`industry`, or null to skip), `starterKnowledge`, and the optional `referralCode`; finishes onboarding (fork PR #265, on `develop/r3`; without `source` since fork PR #271) | Admin+ | `apps/admin/app/api/onboarding/industry/route.ts` |

#### Entry files

**`apps/admin/app/api/onboarding/stage/route.ts`**

Moves a business forward through onboarding as each onboarding screen (business, knowledge, greeting, plan, and the website step's skip) finishes.

- `POST /api/onboarding/stage`: `requireOperatorBusiness` and `readJson`; `to` must be an onboarding stage other than `create_business` or `complete` (400). `advanceOnboardingStage` (`packages/domain/src/server/onboarding.ts`) checks business_admin, locks the business row and repairs a legacy verification stage, or a stored `plan` on a deployment without a plan step. Since fork PR #224 it picks the step where two could follow, whatever `to` asks for (`onboardingStepFor`): after the name, `plan` on a deployment that takes payments and `website` elsewhere; and for `phone_number`, the number step only when the plan in force is a paid one or a prepaid pack with a number included, else `attribution`. A target at or before the current step changes nothing. Otherwise the move must be an allowed transition, and the conditional update answers 409 `onboarding_stage_conflict` if the stage changed meanwhile. Answers 200 `{ ok: true, stage }`, where `stage` is the step to open: the one picked, which until then was always `to`.

**`apps/admin/app/api/onboarding/website/route.ts`**

Saves the website the owner gives on the website step (fork PR #127). It never reads the site.

- `POST /api/onboarding/website`: `requireOperatorBusiness` and `readJson`; `websiteUrl` must be a string of 1 to 2,000 characters (422 `website_url_invalid`). `saveOnboardingWebsite` (`packages/domain/src/server/onboarding.ts`) normalizes it with `normalizeWebsiteSourceUrl` (422 `website_url_invalid` for anything but a public HTTP or HTTPS address), checks business_admin, locks the business row, saves `website_url`, and moves a business on `website` to `knowledge`; a business further along keeps its stage. It inserts no `knowledge_documents` or `website_ingestion_jobs` row and queues no outbox message. Answers 200 `{ ok: true, websiteUrl, stage }`.

Related files: `packages/domain/src/server/onboarding.ts`, `apps/admin/src/components/onboarding-plan-surface.tsx`.

**`apps/admin/app/api/onboarding/phone-numbers/suggestion/route.ts`**

Gives the onboarding number chooser its first suggestions: up to 10 numbers in the country inferred from the business's timezone.

- `GET /api/onboarding/phone-numbers/suggestion`: `requireOperatorBusiness`. Without `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`, `requireTwilioProvider` answers 503 `phone_numbers_unavailable` before the search counts against the limit (fork PR #105). `assertPhoneNumberSearchAllowed` applies the initial limit, 10 per user per 10 minutes (429 or 503). `searchBusinessNumberInventory` (`packages/domain/src/server/phoneNumbers.ts`) runs with no selection and a limit of 10: business_admin check, the same eligibility checks as search (409 or 400), the market from the business's timezone (`resolveBusinessNumberMarket`), and Twilio's available numbers, each with a signed five-minute `claimToken`. Answers 200 `{ market, numbers }`.

Related files: `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/lib/phone-number-search-limit.ts`, `apps/admin/src/components/phone-number-chooser.tsx`.

**`apps/admin/app/api/onboarding/phone-numbers/search/route.ts`**

Searches Twilio for numbers the business can pick during onboarding, by country, kind and area code, from the number chooser's search form.

- `POST /api/onboarding/phone-numbers/search`: `requireOperatorBusiness` and `readJson` with optional `selection` and `limit`. Without `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`, `requireTwilioProvider` (`apps/admin/src/lib/twilio-provider.ts`) answers 503 `phone_numbers_unavailable`, which the number picker explains, before the search counts against the limit (fork PR #105). `assertPhoneNumberSearchAllowed` (`apps/admin/src/lib/phone-number-search-limit.ts`) allows 20 searches per user per 10 minutes (429 `number_search_rate_limited`, 503 `number_search_unavailable`). `searchBusinessNumberInventory` (`packages/domain/src/server/phoneNumbers.ts`) checks business_admin and eligibility (409 for the wrong onboarding stage or, on cloud, no paid plan; 400 for an unsupported country), lists numbers with voice and SMS from Twilio, and signs a five-minute `claimToken` for each. Answers 200 `{ market, numbers }`.

Related files: `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/lib/phone-number-search-limit.ts`, `apps/admin/src/lib/twilio-provider.ts`, `apps/admin/src/components/phone-number-chooser.tsx`.

**`apps/admin/app/api/onboarding/phone-numbers/claim/route.ts`**

Claims the business's first phone number from the onboarding number chooser (`phone-number-chooser.tsx`): it reserves the searched number and queues its purchase from Twilio.

- `POST /api/onboarding/phone-numbers/claim`: `requireApiSession`; `businessId` must be in the query or `x-business-id` and the body must carry `claimToken` (400); `idempotencyKey` is optional. `reserveOnboardingNumberClaim` (`packages/domain/src/server/phoneNumbers.ts`) verifies the offer's HMAC (`NUMBER_CLAIM_TOKEN_SECRET`) and five-minute expiry (400 `number_offer_invalid` or `number_offer_expired`) and that it was issued for onboarding, this business and this user (400 `number_offer_mismatch`). It checks business_admin, reserves through `app.reserve_onboarding_number_claim` (refusals and quotas map to 409 or 429 codes) and enqueues `phoneNumber.provision`; the worker buys the number and adds it to the Twilio SIP trunk. Answers 202 `{ claimId }`.

Related files: `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/components/phone-number-chooser.tsx`, `apps/worker/src/handlers.ts`.

**`apps/admin/app/api/onboarding/phone-numbers/claim/[claimId]/route.ts`**

The onboarding number chooser polls this after a claim, until the number's purchase finishes or fails.

- `GET /api/onboarding/phone-numbers/claim/{claimId}`: `requireOperatorBusiness`, then `getOnboardingNumberClaim` (`packages/domain/src/server/phoneNumbers.ts`), which checks business_admin and reads the caller's own `onboarding_number_claim_events` row for the business. Answers 200 `{ claim }` with id, purpose, status, requestedE164, phoneNumberId and lastError, or `{ claim: null }` when there is no such claim. It does not filter by purpose, so it also returns replacement claims.

Related files: `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/components/phone-number-chooser.tsx`.

**`apps/admin/app/api/onboarding/phone-numbers/skip/route.ts`**

Lets the onboarding number step be skipped (`onboarding-number-surface.tsx`), moving the business on to the attribution step without a number.

- `POST /api/onboarding/phone-numbers/skip`: `requireOperatorBusiness`. `skipOnboardingNumber` (`packages/domain/src/server/phoneNumbers.ts`) checks business_admin and moves `businesses.onboarding_stage` from `plan` or `phone_number` to `attribution`; a business already at `attribution` or `complete` is left as it is. Answers 200 `{ ok: true }`.

Related files: `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/components/onboarding-number-surface.tsx`.

**`apps/admin/app/api/onboarding/attribution/route.ts`**

The last onboarding step (`onboarding-attribution-surface.tsx`): it records where the owner heard of the service, credits a stored affiliate referral code, and completes onboarding.

- `POST /api/onboarding/attribution`: `requireOperatorBusiness` and `readJson` with optional `source` and `referralCode`. `submitOnboardingAttribution` (`packages/domain/src/server/onboarding.ts`) checks business_admin. With a referral code and the business at the `attribution` stage, `attributeBusiness` runs as the system actor and inserts an `affiliate_attributions` row for an active affiliate other than the caller, incrementing its referral count. It then saves `onboarding_attribution` (120 characters), sets the stage to `complete` (409 `onboarding_stage_conflict` unless at `attribution` or `complete`) and enqueues `onboarding.sendFollowup` for 24 hours later. Answers 200 `{ ok: true, stage: "complete" }`.

Related files: `packages/domain/src/server/onboarding.ts`, `packages/domain/src/server/affiliates.ts`, `apps/admin/src/components/onboarding-attribution-surface.tsx`.

**`apps/admin/app/api/onboarding/industry/route.ts`**

The industry step, in the attribution step's place where industry starter knowledge is on (`onboarding-industry-surface.tsx`). It answers 404 `not_found` while `STARTER_KNOWLEDGE_ENABLED` is off.

- `POST /api/onboarding/industry`: `requireOperatorBusiness` and `parseBody`: `industry` an industry's key or null, `starterKnowledge` true unless sent false, and an optional `referralCode`. Since fork PR #271 it takes no `source`: one that a page loaded before the change still sends is left out, not refused. `submitOnboardingIndustry` (`packages/domain/src/server/onboardingIndustry.ts`) refuses an industry not on offer (400 `unknown_industry`), which is one no template has or one the deployment leaves out, then runs `submitOnboardingAttribution` with `keepSavedSource`, which checks business_admin, credits the referral and completes onboarding without touching `onboarding_attribution`, so a business that answered the question before keeps its answer, and in the same transaction saves `businesses.industry` and, with `starterKnowledge`, queues the load with origin `onboarding`. Null saves no industry. Answers `{ ok: true, stage: "complete", industry, starterKnowledge }`.

Related files: `packages/domain/src/server/onboardingIndustry.ts`, `packages/domain/src/server/onboarding.ts`, `packages/domain/src/server/starterKnowledge.ts`, `apps/admin/src/components/onboarding-industry-surface.tsx`.

### Billing

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/billing` | Plan and its limits, usage, spending cap, payments, the plans on offer, a promo plan, the prepaid packs on sale and held, and what you may change | Member | `apps/admin/app/api/billing/route.ts` |
| POST | `https://demo.alloplace.com/api/billing` | Set the overage spending cap (`capCents`, or `null` for none) | Admin+ | `apps/admin/app/api/billing/route.ts` |
| POST | `https://demo.alloplace.com/api/billing/checkout` | Start a Polar checkout, or a plan change for a business that already pays, for `starter` or `pro`, `monthly` or `annual`, or for the plan a `promoCode` unlocks; optional `billingEmail` (answers 202 with a `requestId`). Needs `businessId` (query, header or body; 500 without it). | Admin+ | `apps/admin/app/api/billing/checkout/route.ts` |
| GET | `https://demo.alloplace.com/api/billing/checkout` | Where a checkout or plan change stands, whether the plan has synced, and why a change was refused (`?requestId=`) | Admin+ | `apps/admin/app/api/billing/checkout/route.ts` |
| POST | `https://demo.alloplace.com/api/billing/subscription` | Cancel the plan at its renewal, resume it, or keep it (`action` `cancel`, `resume` or `keep`) on a provider that does these in the app (Stripe); answers 202 with a `requestId`, which `GET /api/billing/checkout` follows | Admin+ | `apps/admin/app/api/billing/subscription/route.ts` |
| POST | `https://demo.alloplace.com/api/billing/packs/checkout` | Start a checkout for a prepaid minute pack, named by its code (`pack`); optional `billingEmail` (answers 202 with a `checkoutId`). Needs `businessId` (query, header or body; 400 without it). | Admin+ | `apps/admin/app/api/billing/packs/checkout/route.ts` |
| GET | `https://demo.alloplace.com/api/billing/packs/checkout` | Where a pack checkout stands, its payment page while it's open, whether the pack was paid and what became of it, and why the provider turned down the payer's email (`?checkoutId=`) | Admin+ | `apps/admin/app/api/billing/packs/checkout/route.ts` |
| POST | `https://demo.alloplace.com/api/billing/portal` | Open the Polar customer portal (409 without a subscription history or on a managed plan; 429 past its hourly limit) | Admin+ | `apps/admin/app/api/billing/portal/route.ts` |
| POST | `https://demo.alloplace.com/api/billing/promo` | Look up a promo code: the plan it unlocks for this business, its discount and its prices, or for a top-up code what it adds (400 `promo_invalid` for a code that doesn't work) | Admin+ | `apps/admin/app/api/billing/promo/route.ts` |
| POST | `https://demo.alloplace.com/api/billing/top-ups` | Add a top-up code's top-up to the business, at once and without a payment (`code`; 400 `promo_invalid`, 409 `promo_used` once the business or the person added it) | Admin+ | `apps/admin/app/api/billing/top-ups/route.ts` |
| POST | `https://demo.alloplace.com/api/billing/top-ups/checkout` | Start a checkout for a top-up on sale, named by its code (`topUp`), on Free or a prepaid pack; optional `billingEmail` (answers 202 with a `checkoutId`). Needs `businessId` (body, query or header; 400 without it). | Admin+ | `apps/admin/app/api/billing/top-ups/checkout/route.ts` |
| GET | `https://demo.alloplace.com/api/billing/top-ups/checkout` | Where a top-up checkout stands, its payment page while it's open, whether it was paid and what became of the top-up, and why the provider turned down the payer's email (`?checkoutId=`) | Admin+ | `apps/admin/app/api/billing/top-ups/checkout/route.ts` |

#### Entry files

**`apps/admin/app/api/billing/route.ts`**

The billing summary many screens read (dashboard shell, plan, usage, onboarding plan, phone number and widget settings, upgrade dialog), and the overage spending cap that `billing-spending-cap.tsx` on the plan page saves.

- `GET /api/billing`: Any member: `withOperatorTransaction` without `minimumRole`, then `requireBusinessMembership` again for the role. It reads the `billing_accounts` row, this month's `billing_usage_events` (up to 100), the month's usage status, counted at read time from the usage and the limits in force so an upgrade or a new rate shows at once (`readUsageStatusInTransaction`), the last 20 `billing_transactions`, knowledge storage use (`getKnowledgeStorageUsageBytes`) and the enforced plan with its limits (`loadBusinessPlanLimits`). `billingAccess` (`packages/domain/src/server/billingAccess.ts`) grants management to business_admin and up, and checkout or portal only with Polar configured (`polarCheckoutConfigured`) and no managed plan. The plans come from the billing catalog once a `billing.json` has been applied, else from the running code: the brand's `billing.json` as the build carries it, or the code's own plans for a brand without one (`loadBillingCatalog`, `deploymentBrandCatalog`, `billingPlanList`; fork PR #88). Checkout offers a price only when a linked Polar product, or before an apply a `POLAR_<PLAN>_<INTERVAL>_PRODUCT_ID` variable, sells it. Answers 200 with the account, the effective plan and its limits, permissions, the plans, the plan screens' words (`planDisplay`: the `display` section of the brand's `billing.json` as the build carries it, or null; `deploymentPlanDisplay`), the checkout plans and intervals on offer, the promo plan the business took with a code (`loadBusinessPromoPlan`), the usage status, and transactions for admins only.
- Prepaid packs in `GET /api/billing` (`packages/domain/src/server/billingPackView.ts`): `packOffers` lists the packs on sale from `billing_pack_offers` (`loadPackOffers`), with their names, minutes, length in days (null for no end), price, monthly allowances and limits; packs never fall back to the brand's `billing.json`, so the list is empty before an apply. `packs` lists the business's live and frozen packs with time left, the one that ends first first (`loadBusinessPacks`). Only when either list has one, `packCheckoutEligibility` fills `packCheckout`, `{ refusal, endsSubscription }`, from the pack checkout's own refusals in its order: `managed_plan`, `pack_not_sold_on_plan` (self-host and Enterprise), and, for a live subscription, `pack_yearly_plan`, `pack_past_due` and `plan_change_payment_waiting`. Otherwise `endsSubscription` names the live monthly Starter or Pro plan a pack's payment would end, whether it's a promo plan, and its period end; it's null without a live subscription. An offer's `checkoutAvailable` is true only when a provider link sells it, the caller has `hasBillingManagementAccess`, the deployment's provider is set up (`packCheckoutConfigured`: Stripe's key and account, or Polar's token and organization) and nothing refuses. A subscription a pack replaced (`billing_accounts.replaced_subscription_id`) counts as ended while the provider confirms it, so `cancelsAt` and `nextChange` are null under the pack. Without packs on sale or held, the answer only adds `packOffers: []`, `packs: []` and `packCheckout: { refusal: null, endsSubscription: null }`.
- Top-ups in `GET /api/billing` (since migration `0154`): `topUps` lists the business's top-ups from `listBusinessTopUps` (`packages/domain/src/server/billingTopUps.ts`), those that count now or will first, the one that ends first first, then the latest 20 that ended or were revoked, each with its source, code, note, what it gives and what was used, status and dates; and `usageStatus.topUp` holds what the live ones add up to, kind by kind, with their next and last end. A business that never had one gets `topUps: []` and `topUp: null`. Since migration `0155`, a top-up's source can be `purchase` and its status `frozen` or `refunded`, and `topUpOffers` lists the top-ups on sale (`loadTopUpOffers`), each with its names, what it gives, its days and its price, and `checkoutAvailable`, true only for someone who manages billing, with the provider set up and no refusal from `topUpCheckoutEligibility`: a managed plan, or any plan but Free and a prepaid pack.
- The receptionist's replies to texts in `GET /api/billing` (on `develop/sms`, fork PR #340): `textRepliesEnabled` says whether the deployment answers texts (`isTextRepliesEnabled`, `AI_TEXT_REPLIES_ENABLED`), which the Usage and Plan screens, the onboarding plan step and the upgrade dialog read before showing the replies' allowance; `limits.aiSmsSegmentsIncluded`, `usageStatus.aiSmsSegmentsUsed` and `aiSmsBlocked`, `usageStatus.pack.aiSmsSegments` and each pack offer's `aiSmsSegments` carry the numbers (migration `0187`).
- `POST /api/billing`: `requireOperatorBusiness` and `readJson`. `capCents` must be present (400) and be null or a non-negative whole number (400). `setOverageSpendingCap` (`packages/domain/src/server/billing.ts`) checks business_admin, requires a Starter or Pro plan, and sets `billing_accounts.overage_spending_cap_cents` (null clears the cap). Answers 200 `{ overageSpendingCapCents, overageSpendCents, overageSpendingCapReached }`.

Related files: `packages/domain/src/server/billing.ts`, `packages/domain/src/server/billingAccess.ts`, `packages/domain/src/server/billingPlans.ts`, `packages/domain/src/server/billingCatalog.ts`, `apps/admin/src/components/live-plan-surface.tsx`, `apps/admin/src/components/billing-spending-cap.tsx`.

**`apps/admin/app/api/billing/checkout/route.ts`**

Starts and tracks a Polar checkout for the Starter or Pro plan, or for the plan a promo code unlocks. The onboarding plan page, the plan page and the upgrade dialog post a request, then poll it until the worker has a checkout URL, Polar has changed the subscription, or the plan has synced.

- `GET /api/billing/checkout`: `parseQuery` requires `requestId` in the query and checks that it has the shape of an id, which is all PostgreSQL asks of one (400 `invalid_request` with the field, before any query, since fork PR #213; a missing one answered 500 before, and one that was no id reached PostgreSQL, which refused it with a 500 too). Then `withOperatorTransaction` with `minimumRole: "business_admin"`. A request the business doesn't have answers 404 `not_found`. It reads the business's `billing_checkout_requests` row (status, checkoutId, checkoutUrl, error, target, billingInterval, planCode) and its `billing_accounts` row. Answers 200 with the request plus `synced`, true once the request is `ready` or `changed` and the account shows the requested plan, interval and plan code in an active or trialing state, and `refusal`, the reason Polar refused a plan change (`planChangeRefusalOf`).
- `POST /api/billing/checkout`: `requireApiSession`, then `parseBody` with a schema. `businessId` comes from the body, else the query or `x-business-id`, with no active-business fallback. `target` must be starter or pro and `billingInterval` monthly or annual; `promoCode`, when given, must be a string, and `billingEmail` an email address. Each of those, a body that isn't a JSON object and a missing `businessId` answer 400 `invalid_request` with the field since fork PR #213; only a wrong `billingEmail` did before, and the others answered 500. `createBillingCheckoutRequest` (`packages/domain/src/server/billing.ts`) checks business_admin. With a promo code it first counts a guess (`checkPromoCodeLimit`: 10 an hour per business, 20 per person and per address; 429 `promo_rate_limited`), then `billingCodeCheckout` finds the plan the code unlocks (400 `promo_invalid`, 409 `promo_current` or `promo_interval`) and sells it at that plan's tier. `createBillingCheckoutRequestInTransaction` takes the billing advisory lock, refuses a managed plan (409) and, without a code, anything but Free or a prepaid pack to a paid plan, or Starter to Pro (409). The same person's open request for the same plan, interval and billing email comes back instead of a new one; a business that already pays through Polar changes plan one request at a time (409 `plan_change_pending`), and a pack checkout still pending or processing holds any business the same way. Only a new request counts against the hourly checkout limit (`assertBillingCallAllowed`: 10 per business and 20 per person; 429 `billing_rate_limited`, 503 `billing_limit_unavailable` without Redis). It ensures a `billing_accounts` row, inserts a pending `billing_checkout_requests` row (with `plan_code`, `code_id` and `billing_email` when given) and enqueues the outbox topic `billing.createCheckout`, which the worker turns into a Polar checkout, or into a change of the subscription for a business that already pays. A request still waiting after 15 minutes fails (the worker's `billing.sweep`). Answers 202 `{ requestId }`.

Related files: `packages/domain/src/server/billing.ts`, `packages/domain/src/server/billingCodes.ts`, `apps/admin/src/lib/billing-limit.ts`, `apps/admin/src/lib/promo-code-limit.ts`, `apps/worker/src/handlers.ts`, `apps/admin/src/components/live-upgrade-plan-provider.tsx`, `apps/admin/src/components/onboarding-plan-surface.tsx`, `apps/admin/src/components/billing-email-form.tsx`.

**`apps/admin/app/api/billing/subscription/route.ts`**

Cancel plan, Resume and Keep my plan on the plan page, on a deployment billed through Stripe (step 15 of Stripe billing).

- `POST /api/billing/subscription`: `requireApiSession` and `readJson`. `businessId` comes from the body, else the query or `x-business-id`; `action` must be `cancel`, `resume` or `keep` (400). `createBillingSubscriptionRequest` (`packages/domain/src/server/billingSubscription.ts`) checks business_admin, refuses on Polar, whose billing portal does these (409), takes the billing advisory lock, and refuses a managed plan (409), a business without a live subscription, or whose subscription a prepaid pack replaced (404), a change with nothing to change, such as cancelling a plan already set to end (409), and any other open checkout, change or pack checkout of the business (409 `plan_change_pending`). The same person's open request for the same action comes back instead. A new one counts against the hourly checkout limit (`assertBillingCallAllowed`), is a `billing_checkout_requests` row with `target` set to the action, and queues `billing.changeSubscription`. Answers 202 `{ requestId }`.

Related files: `packages/domain/src/server/billingSubscription.ts`, `apps/worker/src/billing/subscription.ts`, `packages/providers/src/stripe/cancel.ts`.

**`apps/admin/app/api/billing/packs/checkout/route.ts`**

Starts and tracks a checkout for a prepaid pack ([prepaid packs](../features/prepaid-packs.md#buy-a-pack)), as `checkout/route.ts` does for a plan. A pack's card on the onboarding plan page or in the upgrade dialog posts one through `use-pack-checkout.ts`, polls it until the provider's payment page is ready, and polls it again once the payer comes back, for up to 90 seconds, until the pack is paid.

- `POST /api/billing/packs/checkout`: `requireApiSession` and `readJson`. `businessId` comes from the body, else the query or `x-business-id`, with no active-business fallback (400 without it). `pack` must be a code of 1 to 48 characters (400). Without the deployment's provider set up for a pack checkout (`packCheckoutConfigured`: Stripe's key and account, or Polar's token and organization) it answers 409 `pack_not_on_sale`, as the v1 route does. `billingEmail`, when given, must be an email address (400). `createPackCheckoutRequest` (`packages/domain/src/server/billingPackCheckout.ts`) checks business_admin, takes the billing advisory lock and refuses with 409 and a `code`, in this order: `managed_plan`; `pack_not_sold_on_plan` on self-host or Enterprise; for a live subscription no pack has replaced, `pack_yearly_plan`, `pack_past_due` and `plan_change_payment_waiting`; and `pack_not_on_sale` unless `billing_pack_offers` has the pack with a live price a link recorded at the provider. The same person's open checkout for the same pack and billing email comes back instead of a new one; any other open plan checkout, subscription change or pack checkout of the business is 409 `plan_change_pending`. Only a new checkout counts against the hourly checkout limit, shared with plan checkouts (`assertBillingCallAllowed`: 10 per business and 20 per person; 429 `billing_rate_limited`, 503 `billing_limit_unavailable` without Redis). It ensures a `billing_accounts` row, inserts a pending `billing_pack_checkouts` row at the pack's live price and queues `billing.createPackCheckout`, which the worker turns into the provider's one-time payment page; the provider sends the payer back to `/settings/plan`, or `/onboarding/plan` before onboarding ends, with `?pack=success&packCheckoutId=`. A checkout still waiting for its job after 15 minutes expires (the job's claim, or the worker's `billing.sweep`). Answers 202 `{ checkoutId }`.
- `GET /api/billing/packs/checkout`: Requires `checkoutId` in the query (400), then `withOperatorTransaction` with `minimumRole: "business_admin"`. `readPackCheckoutInTransaction` reads the business's `billing_pack_checkouts` row (404 when missing, or since migration `0155` a top-up's, which `/api/billing/top-ups/checkout` reads). Answers 200 `{ id, pack, status, checkoutUrl, error, expiresAt, packStatus, synced, closedForPlan, refusal, providerName }`. `status` is `pending`, `processing`, `ready`, `paid`, `failed` or `expired`, and a ready page past `expiresAt` reads as `expired`; `checkoutUrl` is set only while `ready`; `packStatus` is the status of the pack the payment added (`billing_pack_checkouts.pack_id`, migration `0149`), null before the payment arrived and for a checkout paid before `0149`; `synced` is true once `paid`, which `billing.reconcile` sets as it adds the pack, while the business has it: `packStatus` null, `active` or `frozen`, not once the pack ended (`expired`, `replaced` or `refunded`), as it does on arrival when a plan the business bought started first (`replaced`) or the payment went back first (`refunded`). `closedForPlan` is true when a plan the business bought started while the checkout was open, which closed it (`error` is `PACK_CHECKOUT_CLOSED_FOR_PLAN`); `refusal` is `billing_email_taken` or `billing_email_invalid` when the provider turned down the payer's email (`planChangeRefusalOf`).

Related files: `packages/domain/src/server/billingPackCheckout.ts`, `packages/domain/src/server/billing.ts`, `apps/worker/src/billing/packCheckout.ts`, `apps/admin/src/lib/billing-limit.ts`, `apps/admin/src/hooks/use-pack-checkout.ts`, `apps/admin/src/components/billing-packs.tsx`, `apps/admin/src/components/billing-email-form.tsx`.

**`apps/admin/app/api/billing/portal/route.ts`**

Opens the Polar customer portal from the plan page and the past-due banner, so an owner or admin can manage payment details and the subscription in Polar.

- `POST /api/billing/portal`: Without `POLAR_ACCESS_TOKEN` and `POLAR_ORGANIZATION_ID` it answers 500. `withOperatorTransaction` with `minimumRole: "business_admin"` reads the business's `billing_accounts` row. It answers 409 when `hasBillingCustomerPortal` finds no Polar customer with subscription history, or when `isManagedBillingAccount` shows a managed plan. Each session then counts against an hourly limit (`assertBillingCallAllowed("portal")`: 20 per business and 40 per person; 429 `billing_rate_limited`, 503 `billing_limit_unavailable` without Redis). The deployment's billing provider, from `createBillingProvider` (`packages/providers/src/billing/factory.ts`), opens the session with `createPortalSession`: on Polar, the adapter (`packages/providers/src/polar/adapter.ts`) posts to Polar's `/v1/customer-sessions/` with the account's `billingKey` as the customer's external ID and its owner member's (`external_member_id`), which Polar needs for a team customer, and the return URL `<APP_BASE_URL>/settings/plan`. When Polar has no member by that key, as for a customer made before team customers (fork PR #151), it posts again without one. Answers 200 `{ url }`. The admin's Polar token needs only `customer_sessions:write` for this, its one call to Polar.

Related files: `packages/providers/src/billing/factory.ts`, `packages/providers/src/polar/adapter.ts`, `packages/providers/src/polar/polarBilling.ts`, `packages/domain/src/server/billingAccess.ts`, `apps/admin/src/lib/billing-limit.ts`, `apps/admin/src/components/billing-past-due-banner.tsx`.

**`apps/admin/app/api/billing/promo/route.ts`**

What the plan screens show once someone types a promo code under **Have a promo code?** or opens a code's link (`promo-code-entry.tsx`): the plan the code unlocks, before any checkout.

- `POST /api/billing/promo`: `readJson`; an empty `code` is 400 `promo_invalid`. `withOperatorTransaction` with `minimumRole: "business_admin"`. Each try counts as a guess (`checkPromoCodeLimit`: 10 an hour per business, 20 per person and per address; 429 `promo_rate_limited` with `Retry-After`, 503 `rate_limit_unavailable` without Redis). `billingCodeView` (`packages/domain/src/server/billingCodes.ts`) looks the code up, and a code that doesn't work, for any reason, is 400 `promo_invalid`. Answers 200 with the code, the plan it unlocks with its tier, names, discount and currency, whether the business already pays for that plan (`current`), each price with and without the discount and whether checkout can sell it here, what the plan includes, and whether that is more than its tier includes. Since migration `0154`, a code `billingCodeView` doesn't find is looked up as a top-up code (`topUpCodeView` in `packages/domain/src/server/billingTopUps.ts`, through `app.billing_top_up_code`), and the answer is `kind` `top_up`, the code, what it adds (`gives`), its `days`, and whether the business or the person already added it (`usedHere`, `usedByYou`). Changes nothing.

Related files: `packages/domain/src/server/billingCodes.ts`, `packages/domain/src/server/billingTopUps.ts`, `apps/admin/src/lib/promo-code-limit.ts`, `apps/admin/src/components/promo-code-entry.tsx`.

**`apps/admin/app/api/billing/top-ups/route.ts`**

Adds a top-up code's top-up to the business, from **Add to my plan** under **Have a promo code?** (`promo-code-entry.tsx`), since migration `0154` ([top-ups](../features/top-ups.md)).

- `POST /api/billing/top-ups`: `readJson`; an empty `code` is 400 `promo_invalid`. `withOperatorTransaction` with `minimumRole: "business_admin"`. Each try counts against the same limits as a lookup (`checkPromoCodeLimit`). `redeemTopUpCodeInTransaction` (`packages/domain/src/server/billingTopUps.ts`) runs `app.redeem_billing_top_up_code`, which locks the code's row, checks that it works for the business and the person, adds the `billing_top_ups` row and counts the use. A code that doesn't work is 400 `promo_invalid`; one the business or the person already added is 409 `promo_used`. Writes a `billing.top_up_code_redeemed` audit row, queues `realtime.publish` (`billing.updated`), and answers 200 `{ topUp }`.

Related files: `packages/domain/src/server/billingTopUps.ts`, `packages/db/migrations/0154_billing_top_ups.sql`, `apps/admin/src/lib/promo-code-limit.ts`, `apps/admin/src/components/promo-code-entry.tsx`, `apps/admin/src/components/billing-top-ups.tsx`.

**`apps/admin/app/api/billing/top-ups/checkout/route.ts`**

Starts and tracks a checkout for a top-up on sale, since migration `0155` ([top-ups](../features/top-ups.md#sell-top-ups)), as `packs/checkout/route.ts` does for a pack, whose table, worker job and payment events it shares. **Buy** under **Buy a top-up** on the plan page posts one through `use-pack-checkout.ts`, polls it until the provider's payment page is ready, and polls it again once the payer comes back with `?topUp=success&packCheckoutId=`, until the top-up is paid.

- `POST /api/billing/top-ups/checkout`: `requireApiSession` and `readJson`. `businessId` comes from the body, else the query or `x-business-id` (400 without it). `topUp` must be a code of 1 to 48 characters (400). Without the deployment's provider set up (`packCheckoutConfigured`) it answers 409 `top_up_not_on_sale`. `billingEmail`, when given, must be an email address (400). `createTopUpCheckoutRequest` (`packages/domain/src/server/billingPackCheckout.ts`) checks business_admin, takes the billing advisory lock and refuses with 409 and a `code`, in this order: `managed_plan`; `top_up_not_sold_on_plan` on any plan but Free and a prepaid pack; and `top_up_not_on_sale` for a code that isn't a linked top-up on sale. Then, as for a pack, the payer's open checkout for the same top-up and billing email comes back, another open purchase of the business is 409 `plan_change_pending`, and a new one counts against the checkout limits (429 `billing_rate_limited`) and queues `billing.createPackCheckout`. Answers 202 `{ checkoutId }`.
- `GET /api/billing/top-ups/checkout`: Requires `checkoutId` (400), then `withOperatorTransaction` with `minimumRole: "business_admin"`. `readPackCheckoutInTransaction` reads the business's `billing_pack_checkouts` row, 404 when it is missing or a pack's. Answers 200 `{ id, topUp, status, checkoutUrl, error, expiresAt, topUpStatus, synced, refusal, providerName }`: `topUpStatus` is the status of the top-up the payment added (`top_up_id`), null before the payment arrived; `synced` is true once `paid` with the top-up added, unless it was `refunded`; `refusal` is `billing_email_taken` when the provider wouldn't take the billing email.

Related files: `packages/domain/src/server/billingPackCheckout.ts`, `packages/domain/src/server/billingPackEvents.ts`, `packages/domain/src/server/billingTopUps.ts`, `apps/worker/src/billing/packCheckout.ts`, `apps/admin/src/hooks/use-pack-checkout.ts`, `apps/admin/src/components/billing-top-ups.tsx`.

### Integrations and Google Calendar

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/integrations` | Calendar connection, staff, calendars to choose from, Twilio and Polar status | Member | `apps/admin/app/api/integrations/route.ts` |
| POST | `https://demo.alloplace.com/api/integrations` | Refresh a calendar connection (`connectionId`). Needs `businessId`. | Admin+ | `apps/admin/app/api/integrations/route.ts` |
| PATCH | `https://demo.alloplace.com/api/integrations` | Choose the calendar to write to (`calendarId`) or the staff member it belongs to (`staffId`). Needs `businessId`. | Admin+ | `apps/admin/app/api/integrations/route.ts` |
| DELETE | `https://demo.alloplace.com/api/integrations` | Disconnect a calendar (`?connectionId=`). Needs `businessId`. | Admin+ | `apps/admin/app/api/integrations/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/google/start` | The Google address that starts connecting a calendar | Admin+ | `apps/admin/app/api/calendar/google/start/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/google/connect` | Opens a connect link made by the v1 API (`token`, `businessId`): asks a signed-out visitor to sign in, then goes to Google | Admin+ | `apps/admin/app/api/calendar/google/connect/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/google/callback` | Google sends the browser back here; it saves the connection and opens Integrations | The account that started the connection | `apps/admin/app/api/calendar/google/callback/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/microsoft/start` | The Microsoft address that starts connecting an Outlook calendar | Admin+ | `apps/admin/app/api/calendar/microsoft/start/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/microsoft/connect` | Opens an Outlook connect link made by the v1 API, as Google's does | Admin+ | `apps/admin/app/api/calendar/microsoft/connect/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/microsoft/callback` | Microsoft sends the browser back here; it saves the connection and opens Integrations | The account that started the connection | `apps/admin/app/api/calendar/microsoft/callback/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/calcom/start` | The Cal.com address that starts connecting an account | Admin+ | `apps/admin/app/api/calendar/calcom/start/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/calcom/callback` | Cal.com sends the browser back here; it saves the connection, subscribes to its webhook and opens Integrations | The account that started the connection | `apps/admin/app/api/calendar/calcom/callback/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/calendly/start` | The Calendly address that starts connecting an account, with a PKCE challenge | Admin+ | `apps/admin/app/api/calendar/calendly/start/route.ts` |
| GET | `https://demo.alloplace.com/api/calendar/calendly/callback` | Calendly sends the browser back here; it saves the connection, subscribes to its webhook and opens Integrations | The account that started the connection | `apps/admin/app/api/calendar/calendly/callback/route.ts` |
| GET | `https://demo.alloplace.com/api/schedulers` | The business's Cal.com and Calendly connections, with the services linked to each | Admin+ | `apps/admin/app/api/schedulers/route.ts` |
| DELETE | `https://demo.alloplace.com/api/schedulers/{connectionId}` | Disconnect Cal.com or Calendly; its services book in LobbyStack again | Admin+ | `apps/admin/app/api/schedulers/[connectionId]/route.ts` |
| GET | `https://demo.alloplace.com/api/schedulers/{connectionId}/links` | The account's event types and the business's services, with each service's link | Admin+ | `apps/admin/app/api/schedulers/[connectionId]/links/route.ts` |
| PUT | `https://demo.alloplace.com/api/schedulers/{connectionId}/links` | Link services to event types, or with `eventTypeId: null` book them in LobbyStack again (`links`, 1 to 200) | Admin+ | `apps/admin/app/api/schedulers/[connectionId]/links/route.ts` |

#### Entry files

**`apps/admin/app/api/integrations/route.ts`**

Backs the integrations page (`live-integrations-surface.tsx`): the Google Calendar connection with its calendar list and staff assignment, Twilio and Polar status lines, and the calendar actions select, refresh and disconnect.

- `GET /api/integrations`: Any member: `requireApiSession`, then `withOperatorTransaction` without `minimumRole` reads the billing account and the count of active `phone_numbers`. `listCalendarConnections` and `listCalendarStaff` (`packages/domain/src/server/calendar.ts`) need membership. For a Google connection, `discoverCalendars` gets a token through `resolveCalendarAccessToken` (worker context; refreshes and re-encrypts an expiring token) and lists calendars from Google; a failure becomes `discoveryError`. Without the Google variables it asks Google nothing, so `calendarOptions` is empty and `discoveryError` null. Answers 200 `{ calendarConnections, staff, calendarOptions, discoveryError, integrations }`, the last summarizing Google Calendar, Twilio and Polar billing.
- `PATCH /api/integrations`: `requireApiSession`; `businessId` must be in the query or `x-business-id`, and the body needs `connectionId` plus `calendarId` or `staffId` (400). For `calendarId`: `withOperatorTransaction` with business_admin, then 403 `google_calendar_unavailable` without the Google variables, calendar discovery, and the calendar must grant owner or writer access (400); `selectCalendar` stores it, marks the connection syncing and enqueues `calendar.reconcileBusiness`. For `staffId`: `assignCalendarStaff` (business_admin) ties the connection to an active staff member, or with null to the business, and enqueues the same job. Answers 200 `{ ok: true }`.
- `POST /api/integrations`: `requireApiSession`; `businessId` from the query or `x-business-id` and a body `connectionId` are required (400), and the Google variables (403 `google_calendar_unavailable`). `refreshCalendar` (`packages/domain/src/server/calendar.ts`) checks business_admin and that the connection isn't disconnected, then enqueues `calendar.reconcileBusiness`. Answers 200 `{ ok: true }`.
- `DELETE /api/integrations`: `requireApiSession`; `businessId` and the `connectionId` query parameter are required (400). `disconnectCalendar` (`packages/domain/src/server/calendar.ts`) checks business_admin, marks the connection disconnected, clears its encrypted tokens, deletes its `calendar_busy_blocks` and writes a `calendar_connection.disconnected` audit row. Answers 200 `{ ok: true }`.

`DELETE`, and `PATCH` with only `staffId`, need nothing from Google, so they work without its variables.

Related files: `packages/domain/src/server/calendar.ts`, `apps/admin/src/components/live-integrations-surface.tsx`, `packages/providers/src/google/calendar.ts`, `apps/admin/src/lib/google-calendar-provider.ts`, `apps/admin/src/lib/google-calendar-config.ts`.

**`apps/admin/app/api/calendar/google/start/route.ts`**

First leg of the Google Calendar OAuth round trip, behind the integrations page's Connect button: it mints a one-time state and returns Google's consent URL. Google then sends the browser to `/api/calendar/google/callback`.

- `GET /api/calendar/google/start`: `withOperatorTransaction` with `minimumRole: "business_admin"`. Without `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` or `GOOGLE_REDIRECT_URI` it then answers 403 `google_calendar_unavailable`, "Google Calendar isn't available on this deployment.", before any limit or state. `enforceCalendarOAuthRateLimits` (`apps/admin/src/lib/google-calendar-oauth-limit.ts`) then counts the operator (20 per hour), the business (60) and the trusted client IP (30), answering 429 `calendar_oauth_rate_limited` or 503 `calendar_oauth_rate_limit_unavailable`. `createCalendarOAuthState` signs `{ userId, businessId, issuedAt, nonce }` with `BETTER_AUTH_SECRET` (or `INTERNAL_SERVICE_SECRET`), and `storeCalendarOAuthState` saves an HMAC digest of it in Better Auth's `verifications` table for 10 minutes. Answers 200 `{ url }` from `buildAuthorizationUrl` (offline access, consent prompt, calendar scopes); the page navigates there.

Related files: `apps/admin/src/lib/google-calendar-oauth.ts`, `apps/admin/src/lib/google-calendar-oauth-store.ts`, `apps/admin/src/lib/google-calendar-oauth-limit.ts`, `apps/admin/src/components/live-integrations-surface.tsx`.

**`apps/admin/app/api/calendar/google/connect/route.ts`**

Opens the connect link that `POST /v1/calendars/google/connect` hands out (signed by `createCalendarConnectLink`, valid seven days). It makes the visitor sign in, checks they administer the link's business, and sends them to Google.

- `GET /api/calendar/google/connect`: Signed link plus session cookie. Without the Google variables it redirects to `/integrations?calendar=google&status=unavailable` before reading the link. `verifyCalendarConnectLinkToken` checks the `token` HMAC and age, and the query's `businessId` must be the link's; otherwise it redirects to `/integrations?calendar=google&status=error`. `withOperatorTransaction` with `minimumRole: "business_admin"` then checks that business: a signed-out visitor is redirected to `/login` with a return address, any other refusal gets the error redirect. After the `start` rate limits it creates a signed state (`createCalendarOAuthState`), stores its digest in `verifications` (`storeCalendarOAuthState`) and redirects (307) to Google's authorization URL. Nothing is stored about the calendar until the callback.

Related files: `apps/admin/src/lib/google-calendar-oauth.ts`, `apps/admin/src/lib/google-calendar-oauth-store.ts`, `apps/admin/src/lib/google-calendar-oauth-limit.ts`, `apps/admin/src/lib/auth-return-to.ts`.

**`apps/admin/app/api/calendar/google/callback/route.ts`**

Google's OAuth redirect target (`GOOGLE_REDIRECT_URI`), the last leg of connecting Google Calendar: it checks the one-time state, trades the code for tokens, stores the connection, and sends the browser back to the integrations page.

- `GET /api/calendar/google/callback`: Guarded by the signed state and session cookie. Without the Google variables it redirects to `/integrations?calendar=google&status=unavailable` before anything else, leaving the state unused. An IP limit runs first (429 or 503 JSON). `verifyCalendarOAuthState` checks the HMAC and 10-minute age (400), the session user must match the state (403), user and business limits follow, and `consumeCalendarOAuthState` deletes the stored `verifications` row, making the state single-use (400). A Google `error` or missing `code` redirects to `/integrations?calendar=google&status=error`. Otherwise it exchanges the code, encrypts the tokens with `SecretBox`, and calls `connectCalendar` (`packages/domain/src/server/calendar.ts`: business_admin, upserts `calendar_connections`, enqueues `calendar.reconcileBusiness`) and `switchWorkspace`. Success redirects with `status=success`, thrown errors with `status=error`.

Related files: `apps/admin/src/lib/google-calendar-oauth.ts`, `apps/admin/src/lib/google-calendar-oauth-store.ts`, `apps/admin/src/lib/google-calendar-oauth-limit.ts`, `packages/domain/src/server/calendar.ts`.

**`apps/admin/app/api/calendar/microsoft/start/route.ts`, `connect/route.ts` and `callback/route.ts`**

Outlook's sign-in, made by the same factories as Google's (`apps/admin/src/lib/calendar-oauth-routes.ts`, with `apps/admin/src/lib/microsoft-calendar-routes.ts`). States and connect links name their provider, so one made for Outlook never passes at Google's routes, nor the other way round. Without `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` or `MICROSOFT_REDIRECT_URI`, `start` answers 403 `outlook_calendar_unavailable` and the other two redirect to `/integrations?calendar=microsoft&status=unavailable`.

**`apps/admin/app/api/calendar/calcom/start/route.ts`, `callback/route.ts`, and the same two for `calendly`**

The schedulers' sign-in, from the same factories with `apps/admin/src/lib/scheduler-routes.ts`. There is no connect link for them. Calendly's sign-in carries a PKCE challenge whose verifier is derived from the signed state. The callback exchanges the code and calls `connectScheduler` (`packages/domain/src/server/schedulers/connections.ts`) with `createSchedulerDomainContext()`, which checks the operator as the app's role and keeps the tokens and subscribes to the account's webhook as the worker's. Without the three variables, `start` answers 403 `calcom_unavailable` or `calendly_unavailable` and `callback` redirects with `status=unavailable`.

**`apps/admin/app/api/schedulers/route.ts`, `[connectionId]/route.ts` and `[connectionId]/links/route.ts`**

The Integrations page's Cal.com and Calendly dialogs, for owners and admins (`withOperatorTransaction` with `minimumRole: "business_admin"`). A connection id that isn't a UUID answers 404 `not_found`. A scheduler's refusal keeps its words and answers 409 `scheduler_reconnect`, 429 `scheduler_limit`, 400 `scheduler_rejected` or 503 `scheduler_unavailable` (`apps/admin/src/lib/scheduler-dashboard.ts`). `GET /api/schedulers` reads with `listSchedulerConnections`; `DELETE` takes the webhook away with the connection's token, then marks it disconnected, clears its tokens and webhook key and deletes its links; the links routes read the event types from the scheduler and save with `saveSchedulerLinks`, which refuses an event type LobbyStack can't book with 400.

### Webhook endpoints (events sent out)

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/webhook-endpoints` | List the business's webhook endpoints | Admin+ | `apps/admin/app/api/webhook-endpoints/route.ts` |
| POST | `https://demo.alloplace.com/api/webhook-endpoints` | Create an endpoint (`url`, `events`, `description`); the signing secret is shown once | Admin+ | `apps/admin/app/api/webhook-endpoints/route.ts` |
| PATCH | `https://demo.alloplace.com/api/webhook-endpoints/{endpointId}` | Change the address, events or description, or turn it on or off (`status`) | Admin+ | `apps/admin/app/api/webhook-endpoints/[endpointId]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/webhook-endpoints/{endpointId}` | Delete an endpoint | Admin+ | `apps/admin/app/api/webhook-endpoints/[endpointId]/route.ts` |
| GET | `https://demo.alloplace.com/api/webhook-endpoints/{endpointId}/deliveries` | Recent deliveries to an endpoint | Admin+ | `apps/admin/app/api/webhook-endpoints/[endpointId]/deliveries/route.ts` |
| POST | `https://demo.alloplace.com/api/webhook-endpoints/{endpointId}/rotate-secret` | Make a new signing secret (shown once) | Admin+ | `apps/admin/app/api/webhook-endpoints/[endpointId]/rotate-secret/route.ts` |
| POST | `https://demo.alloplace.com/api/webhook-endpoints/{endpointId}/test` | Send a test event (answers 202) | Admin+ | `apps/admin/app/api/webhook-endpoints/[endpointId]/test/route.ts` |
| POST | `https://demo.alloplace.com/api/webhook-deliveries/{deliveryId}/resend` | Send a delivery again (answers 202) | Admin+ | `apps/admin/app/api/webhook-deliveries/[deliveryId]/resend/route.ts` |

#### Entry files

**`apps/admin/app/api/webhook-endpoints/route.ts`**

Lists and creates outgoing webhook endpoints on the webhooks page (`/integrations/webhooks`). Each endpoint receives signed deliveries for the events it subscribes to.

- `GET /api/webhook-endpoints`: `requireOperatorBusiness`, then `listWebhookEndpoints` (`packages/domain/src/server/publicApi/webhooks.ts`) as an operator manager, which checks business_admin (403). It reads the business's `webhook_endpoints`, newest first. Answers 200 `{ endpoints }`, each serialized with `consecutive_failures`, `last_success_at` and `last_failure_at`.
- `POST /api/webhook-endpoints`: `requireOperatorBusiness` and `readJson` with `url`, `events` and `description`. `createWebhookEndpoint` (`packages/domain/src/server/publicApi/webhooks.ts`) checks the URL (`assertWebhookUrlAllowed`: absolute, https except in development, no credentials, public host) and the events (known, at least one), each a 400 `invalid_request`. It then checks business_admin, takes a per-business advisory lock, enforces the 20-endpoint cap (409 `conflict`), inserts the endpoint with an encrypted signing secret and writes a `webhook_endpoint.created` audit row. Answers 201 `{ endpoint, secret }`; the secret is shown only once.

Related files: `packages/domain/src/server/publicApi/webhooks.ts`, `packages/domain/src/server/publicApi/webhookNetwork.ts`, `apps/admin/src/components/live-webhooks-surface.tsx`.

**`apps/admin/app/api/webhook-endpoints/[endpointId]/route.ts`**

Edits, pauses, resumes or deletes one outgoing webhook endpoint from the webhooks page.

- `PATCH /api/webhook-endpoints/{endpointId}`: `requireOperatorBusiness`; a non-UUID `endpointId` answers 400 `invalid_request`. `readJson` with optional `url`, `events`, `description` (null clears it) and `status` (`enabled` or `disabled`). `updateWebhookEndpoint` (`packages/domain/src/server/publicApi/webhooks.ts`) validates the URL and events (400), checks business_admin and updates the row: enabling clears the disabled reason and failure count, disabling records a manual reason. It writes a `webhook_endpoint.updated` audit row naming the changed fields. Answers 200 `{ endpoint }`, or 404 `not_found`.
- `DELETE /api/webhook-endpoints/{endpointId}`: `requireOperatorBusiness`; a non-UUID `endpointId` answers 400 `invalid_request`. `deleteWebhookEndpoint` (`packages/domain/src/server/publicApi/webhooks.ts`) checks business_admin, deletes the business's `webhook_endpoints` row and writes a `webhook_endpoint.deleted` audit row. Answers 200 `{ ok: true }`, or 404 `not_found`.

Related files: `packages/domain/src/server/publicApi/webhooks.ts`, `apps/admin/src/components/live-webhooks-surface.tsx`.

**`apps/admin/app/api/webhook-endpoints/[endpointId]/deliveries/route.ts`**

The delivery history the webhooks page shows for one endpoint, refreshed every 10 seconds.

- `GET /api/webhook-endpoints/{endpointId}/deliveries`: `requireOperatorBusiness`; a non-UUID `endpointId` answers 400 `invalid_request`. `listWebhookDeliveries` (`packages/domain/src/server/publicApi/webhooks.ts`) checks business_admin and reads the endpoint's latest 50 `webhook_deliveries` with their `webhook_events` type. Answers 200 `{ deliveries }`, each with status, attempt count, last response status and error, next attempt (only while pending or retrying), last attempt and creation time. An unknown endpoint gives an empty list.

Related files: `packages/domain/src/server/publicApi/webhooks.ts`, `apps/admin/src/components/live-webhooks-surface.tsx`.

**`apps/admin/app/api/webhook-endpoints/[endpointId]/rotate-secret/route.ts`**

Replaces an outgoing webhook endpoint's signing secret from the webhooks page; deliveries from then on are signed with the new secret.

- `POST /api/webhook-endpoints/{endpointId}/rotate-secret`: `requireOperatorBusiness`; a non-UUID `endpointId` answers 400 `invalid_request`. `rotateWebhookSecret` (`packages/domain/src/server/publicApi/webhooks.ts`) generates a secret, checks business_admin, stores it encrypted on the business's `webhook_endpoints` row and writes a `webhook_endpoint.secret_rotated` audit row. Answers 200 `{ secret }`, shown only this once, or 404 `not_found`.

Related files: `packages/domain/src/server/publicApi/webhooks.ts`, `apps/admin/src/components/live-webhooks-surface.tsx`.

**`apps/admin/app/api/webhook-endpoints/[endpointId]/test/route.ts`**

Sends a test event to one outgoing webhook endpoint from the webhooks page, so the receiver's handling and signature check can be tried.

- `POST /api/webhook-endpoints/{endpointId}/test`: `requireOperatorBusiness`; a non-UUID `endpointId` answers 400 `invalid_request`. `sendWebhookTestEvent` (`packages/domain/src/server/publicApi/webhooks.ts`) checks business_admin, finds the endpoint (404 `not_found`), inserts a `webhook_events` row of the test type with a short message, inserts a `webhook_deliveries` row and enqueues `webhook.deliver`. The event goes out even when the endpoint is disabled or not subscribed to it. Answers 202 `{ event_id, delivery_id }`.

Related files: `packages/domain/src/server/publicApi/webhooks.ts`, `apps/admin/src/components/live-webhooks-surface.tsx`.

**`apps/admin/app/api/webhook-deliveries/[deliveryId]/resend/route.ts`**

Resends one outgoing webhook delivery from an endpoint's delivery history on the webhooks page (`live-webhooks-surface.tsx`).

- `POST /api/webhook-deliveries/{deliveryId}/resend`: `requireOperatorBusiness`; a non-UUID `deliveryId` answers 400 `invalid_request`. `resendWebhookDelivery` (`packages/domain/src/server/publicApi/webhooks.ts`) checks business_admin, finds the business's delivery (404 `not_found`), inserts a new `webhook_deliveries` row for the same event and endpoint, so receivers see the same event id, and enqueues `webhook.deliver` attempt 1. The worker skips it while the endpoint is disabled, unless it carries a test event. Answers 202 `{ deliveryId }`.

Related files: `packages/domain/src/server/publicApi/webhooks.ts`, `apps/admin/src/components/live-webhooks-surface.tsx`.

### API keys and connected apps

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/api-keys` | List API keys | Admin+ | `apps/admin/app/api/api-keys/route.ts` |
| POST | `https://demo.alloplace.com/api/api-keys` | Create an API key (`name`, `scopes`); the key is shown once | Admin+ | `apps/admin/app/api/api-keys/route.ts` |
| DELETE | `https://demo.alloplace.com/api/api-keys/{apiKeyId}` | Revoke an API key | Admin+ | `apps/admin/app/api/api-keys/[apiKeyId]/route.ts` |
| GET | `https://demo.alloplace.com/api/oauth-grants` | Connected apps: AI assistants authorized over OAuth | Admin+ | `apps/admin/app/api/oauth-grants/route.ts` |
| DELETE | `https://demo.alloplace.com/api/oauth-grants/{grantId}` | Disconnect an app and revoke every token it holds | Admin+ | `apps/admin/app/api/oauth-grants/[grantId]/route.ts` |
| POST | `https://demo.alloplace.com/api/oauth/consent` | The consent page's answer (`oauth_query`, `accept`, `business_id`, `scopes`); returns where to send the browser | Signed in; approving needs Admin+ of the chosen business | `apps/admin/app/api/oauth/consent/route.ts` |

#### Entry files

**`apps/admin/app/api/api-keys/route.ts`**

Backs the API keys settings page (`live-api-keys-surface.tsx`), where owners and admins list and create the per-business bearer keys that the v1 REST API and the MCP endpoint accept.

- `GET /api/api-keys`: `requireOperatorBusiness`, then `listApiKeys` (`packages/domain/src/server/publicApi/apiKeys.ts`), which checks business_admin itself with `requireBusinessAdmin` (403 `forbidden`). It reads the business's `api_keys` rows, revoked ones included, newest first, with the creator's name and email. Answers 200 `{ keys }`, each with id, name, prefix, scopes, createdAt, createdBy, lastUsedAt and revokedAt. No hash or key is returned.
- `POST /api/api-keys`: `requireOperatorBusiness`, then `readJson` with `name` and `scopes`. `createApiKey` (`packages/domain/src/server/publicApi/apiKeys.ts`) checks the name (1 to 120 characters) and scopes (`normalizeScopes`: at least one, all known, none platform-only), each failure a 400 `invalid_request`, then checks business_admin. It generates an `lsk_` key, stores only its HMAC-SHA256 (peppered from `ENCRYPTION_KEY`) in `api_keys`, and writes an `api_key.created` audit row. Answers 201 `{ apiKey, key }`; the plaintext `key` appears only in this response.

Related files: `apps/admin/src/components/live-api-keys-surface.tsx`, `packages/domain/src/server/publicApi/apiKeys.ts`, `packages/domain/src/authz/index.ts`.

**`apps/admin/app/api/api-keys/[apiKeyId]/route.ts`**

Revokes one business API key from the API keys settings page. Revoking is permanent: the key stops resolving for the v1 API and MCP.

- `DELETE /api/api-keys/{apiKeyId}`: `requireOperatorBusiness`; a non-UUID `apiKeyId` answers 400 `invalid_request`. `revokeApiKey` (`packages/domain/src/server/publicApi/apiKeys.ts`) checks business_admin, locks the business's key row, sets `revoked_at` and `revoked_by_user_id`, and writes an `api_key.revoked` audit row; revoking an already revoked key succeeds without change. Answers 200 `{ ok: true }`, or 404 `not_found` when the business has no such key.

Related files: `packages/domain/src/server/publicApi/apiKeys.ts`, `apps/admin/src/components/live-api-keys-surface.tsx`.

**`apps/admin/app/api/oauth-grants/route.ts`**

Lists connected apps on the connected apps settings page: the MCP clients that owners or admins authorized for the business through OAuth.

- `GET /api/oauth-grants`: `requireOperatorBusiness`, then `listOAuthGrants` (`packages/domain/src/server/oauth/grants.ts`), which checks business_admin (403). It reads the business's `oauth_consents` rows (keyed by `reference_id`) joined with `oauth_clients`, newest first, and the grantors' names through `app.list_oauth_grantors`. Answers 200 `{ grants }`, each with client id, name, URI, discovery kind, scopes, grantor, and created, updated and last-used times.

Related files: `packages/domain/src/server/oauth/grants.ts`, `apps/admin/src/components/live-connected-apps-surface.tsx`.

**`apps/admin/app/api/oauth-grants/[grantId]/route.ts`**

Revokes a connected app from the connected apps settings page, cutting off that MCP client's access to the business at once.

- `DELETE /api/oauth-grants/{grantId}`: `requireOperatorBusiness`; a non-UUID `grantId` answers 400 `invalid_request`. `revokeOAuthGrant` (`packages/domain/src/server/oauth/grants.ts`) checks business_admin, finds the business's `oauth_consents` row, marks every unrevoked `oauth_access_tokens` and `oauth_refresh_tokens` row for that client, user and business revoked, deletes the consent and writes an `oauth_grant.revoked` audit row. Answers 200 `{ ok: true }`, or 404 `not_found`.

Related files: `packages/domain/src/server/oauth/grants.ts`, `apps/admin/src/components/live-connected-apps-surface.tsx`.

**`apps/admin/app/api/oauth/consent/route.ts`**

Receives the OAuth consent screen's answer (`oauth-consent-surface.tsx`) when an MCP client asks for access: allow for one business with chosen scopes, or deny. It answers with the URL to send the browser to.

- `POST /api/oauth/consent`: `requireApiSession` and `readJson`; `oauth_query` is required (400 `invalid_request`). `decideConsent` (`apps/admin/src/lib/oauth-consent.ts`) needs the query's `client_id`. A denial goes straight to Better Auth's `/oauth2/consent`. An approval needs a `business_id` (400 `business_required`) the user owns or administers (403), scopes the client requested (400 `invalid_scope`) and at least one besides `offline_access`. It runs the consent endpoint in process inside `withSelectedBusiness`, tying the grant to that business, and writes an `oauth_grant.approved` audit row. Answers 200 `{ url }` with `no-store`; a 4xx from Better Auth becomes 400 `invalid_request`.

Related files: `apps/admin/src/lib/oauth-consent.ts`, `apps/admin/src/lib/oauth-provider.ts`, `packages/domain/src/server/oauth/grants.ts`, `apps/admin/src/components/oauth-consent-surface.tsx`.

### Website widget keys

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/widget-keys` | Widget keys, with their install snippets | Member | `apps/admin/app/api/widget-keys/route.ts` |
| POST | `https://demo.alloplace.com/api/widget-keys` | Create a widget key (`label`, `allowedOrigins`, `config`, and `receptionistId` for who answers it). Needs `WIDGET_KEY_ISSUANCE_ENABLED=true` (403 otherwise). | Admin+ | `apps/admin/app/api/widget-keys/route.ts` |
| PATCH | `https://demo.alloplace.com/api/widget-keys` | Change a widget key (`?id=`): label, allowed websites, look, status, who answers it (`receptionistId`). A revoked key stays off. | Admin+ | `apps/admin/app/api/widget-keys/route.ts` |

#### Entry files

**`apps/admin/app/api/widget-keys/route.ts`**

Backs the website widget settings page (`live-widget-settings-surface.tsx`): it lists the business's chat widget keys with their embed key, creates keys, and edits allowed origins, configuration, label and status.

- `GET /api/widget-keys`: Any member: `withOperatorTransaction` without `minimumRole`. It reads all of the business's `widget_keys`, newest first. Answers 200 `{ keys }`, each serialized by `serializeWidgetKeyConfig` (`apps/admin/src/lib/widget-keys.ts`) with configuration defaults filled in, plus the public `key` itself (null when revoked, or for older keys that kept only a hash) and, since fork PR #129, `receptionistId`, the receptionist that answers its chats.
- `POST /api/widget-keys`: `withOperatorTransaction` with `minimumRole: "business_admin"`. Without widget key issuance (`isWidgetKeyIssuanceEnabled`) it answers 403 `widget_issuance_disabled`. It normalizes `allowedOrigins`, validates `config` with `widgetConfigSchema` and trims `label` to 120 characters. `insertWidgetKeyInTransaction` (`packages/domain/src/server/widgetKeys.ts`) creates a `wk_live_` key and stores it with its SHA-256 hash in `widget_keys`; it names the default receptionist unless `receptionistId` names another, which `setWidgetKeyReceptionistInTransaction` (`packages/domain/src/server/receptionistEntryPoints.ts`) checks like a number's (400 `invalid_receptionist`, 404 `receptionist_not_found`, 409 `receptionist_archived`) and records as `widget_key.receptionist_changed`. Answers 200 `{ ok: true, key: { id, key }, record }`.
- `PATCH /api/widget-keys`: `withOperatorTransaction` with `minimumRole: "business_admin"`; the key's `id` comes from the query. It loads the business's key, then applies any of `label`, `allowedOrigins`, `config` and `status` (`active`, `disabled` or `revoked`); turning a revoked key back on answers 409. `updateWidgetKeyInTransaction` (`packages/domain/src/server/widgetKeys.ts`) writes the patch to `widget_keys`. Since fork PR #129, `receptionistId` changes who answers the key's chats first, through `setWidgetKeyReceptionistInTransaction`, and may be the only field sent. The v1 API's widget key fields don't show it. Answers 200 `{ ok: true, record }`.

Related files: `packages/domain/src/server/widgetKeys.ts`, `apps/admin/src/lib/widget-keys.ts`, `apps/admin/src/components/live-widget-settings-surface.tsx`.

### Public profile

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/business-profile` | The public profile's settings and address | Member | `apps/admin/app/api/business-profile/route.ts` |
| PUT | `https://demo.alloplace.com/api/business-profile` | Save or publish the public profile | Admin+ | `apps/admin/app/api/business-profile/route.ts` |

#### Entry files

**`apps/admin/app/api/business-profile/route.ts`**

Reads and saves the settings of the business's public page at `/profile/<slug>` for the public profile settings page; the QR code settings page reads them too.

- `GET /api/business-profile`: Any member: `withOperatorTransaction` without `minimumRole`, then `requireBusinessMembership` for the role. `getBusinessPublicProfileSettings` (`packages/domain/src/server/publicProfiles.ts`) returns the saved `business_public_profiles` row or defaults (unpublished, the receptionist summary as description, the most recently used active widget key, and on `develop/r3` since fork PR #279 `widgetMode` `chat`), plus the active widget keys to choose from; a missing business answers 404. Answers 200 with that view, `url` (`publicProfileUrl`) and `canEdit` (business_admin and up).
- `PUT /api/business-profile`: `withOperatorTransaction` with `minimumRole: "business_admin"`. The body must pass `publicProfileSettingsSchema` (400 `public_profile_invalid` with the failing `field`); on `develop/r3` since fork PR #279 a body without `widgetMode` saves `chat`, so an older dashboard's save keeps the chat. `updateBusinessPublicProfile` checks business_admin again; `savePublicProfileInTransaction` takes a per-business advisory lock, refuses a newly chosen widget key that isn't an active key of the business (400 `widget_key_unavailable`), upserts `business_public_profiles` (setting `published_at` on first publish) and, when that changes, writes a `public_profile.published` or `public_profile.unpublished` audit row and queues `snapshot.refresh`, since the snapshot holds the page's links. Answers 200 with the view, `url` and `canEdit: true`.

Related files: `packages/domain/src/server/publicProfiles.ts`, `apps/admin/src/components/live-public-profile-settings-surface.tsx`, `apps/admin/src/lib/public-profile-page.ts`.

### QR links

The QR links on the QR code page (fork PR #129): short `/q/{code}` addresses printed signs carry, each opening one receptionist's page and counting its scans (section 6, [use QR links](../features/receptionists.md#use-qr-links)).

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/entry-links` | A page of 10 QR links, newest first, with their scans over 30 days (`receptionist`, `status`, `search`, `page`) | Member | `apps/admin/app/api/entry-links/route.ts` |
| POST | `https://demo.alloplace.com/api/entry-links` | Add a QR link with a new code (`receptionistId`, or since fork PR #325 `externalUrl` for an external link, optional `label`; answers 201) | Admin+ | `apps/admin/app/api/entry-links/route.ts` |
| GET | `https://demo.alloplace.com/api/entry-links/{linkId}` | One link, with its scans per day | Member | `apps/admin/app/api/entry-links/[linkId]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/entry-links/{linkId}` | Change a link's receptionist, or an external link's web address, its label or status (`active` or `paused`) | Admin+ | `apps/admin/app/api/entry-links/[linkId]/route.ts` |

#### Entry files

**`apps/admin/app/api/entry-links/route.ts`**

The QR code page's table of links (`qr-links.tsx`), and making a link.

- `GET /api/entry-links`: Any member: `withOperatorTransaction` without `minimumRole`. `receptionist` must be an id (400 `invalid_receptionist`) and `status` `active` or `paused` (400 `invalid_status`); `page` runs from 1 to 10,000. `listEntryLinksInTransaction` (`packages/domain/src/server/entryLinks.ts`) searches the label and the code, and since fork PR #325 an external link's web address, and returns each link with the receptionist it names and the one it opens now (`opensReceptionistId`: the default one when the link or that receptionist is paused or archived; for an external link, `receptionistId` is null, `externalUrl` its address, and `opensReceptionistId` null while it's active), its scans over the last 30 UTC days (`scansLast30Days`, and `recentScans`, a count for each day), the scans kept (`scansKept`) and the last day it was scanned (`lastScannedOn`). Changes nothing. Answers 200 `{ links, total, page, pageSize }`.
- `POST /api/entry-links`: business_admin or higher. `readEntryLinkCreateInput` needs a `receptionistId` (400 `invalid_receptionist`) and takes a `label` of up to 80 characters (400 `invalid_label`). Since fork PR #325, on `develop/locations`, it takes an `externalUrl` instead, never both (400 `invalid_body`): `externalLinkUrl` tidies it with `readExternalLinkUrl` (`packages/shared/src/externalLinks.ts`), https only, on a public domain name, without a user name or password and up to 2,000 characters (400 `invalid_external_url`, with a message naming the rule), and refuses the deployment's own host names, from `APP_BASE_URL`, `AUTH_TRUSTED_ORIGINS` and the request (`ownHostnames` in `apps/admin/src/lib/app-origins.ts`; 400 `external_url_own_site`); such a link names no receptionist, and `entry_link.created` records the address. `createEntryLinkInTransaction` needs an active or paused receptionist of the business (404 `receptionist_not_found`), refuses a 1,001st link (409 `entry_link_limit`), makes a code of 6 characters from `abcdefghjkmnpqrstuvwxyz23456789`, unique across the deployment, and writes `entry_link.created` to `audit_logs`. Answers 201 `{ link }`.

Related files: `packages/domain/src/server/entryLinks.ts`, `packages/shared/src/receptionists.ts`, `apps/admin/src/components/qr-code/qr-links.tsx`, `apps/admin/src/components/qr-code/qr-link-dialog.tsx`.

**`apps/admin/app/api/entry-links/[linkId]/route.ts`**

One QR link: its scans chart under the sign, and each row's menu. A link's code never changes, and links are paused rather than deleted, so a printed sign always opens a page.

- `GET /api/entry-links/{linkId}`: Any member. `getEntryLinkInTransaction` reads the link (404 `entry_link_not_found`), and `listEntryLinkScansInTransaction` its scans per UTC day over the chart's 30 days, days without scans left out. Changes nothing. Answers 200 `{ link, scans }`.
- `PATCH /api/entry-links/{linkId}`: business_admin or higher. `readEntryLinkPatch` takes any of `receptionistId`, `label` and `status` (400 `invalid_body` when none is sent, or naming the bad field), and since fork PR #325, on `develop/locations`, an external link's `externalUrl`, checked as on `POST`; a link keeps its kind, so a `receptionistId` for an external link, or an `externalUrl` for any other, is a 400 `invalid_body`, and an address is compared once tidied. `updateEntryLinkInTransaction` needs an active or paused receptionist (404 `receptionist_not_found`) and the business's link (404 `entry_link_not_found`), and writes `entry_link.updated` with what changed. A paused link opens the business page. Answers 200 `{ link }`.

Related files: `packages/domain/src/server/entryLinks.ts`, `apps/admin/src/components/qr-code/qr-links.tsx`, `apps/admin/src/components/qr-code/scans-chart.tsx`.

### Branding

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/branding` | The deployment's app name and logo address | Public | `apps/admin/app/api/branding/route.ts` |
| POST | `https://demo.alloplace.com/api/branding/initial` | Save the name and logo chosen at `/onboarding/brand`. Refused (409) where a brand file sets them, as on demo.alloplace.com, realinfobot.com's addresses, and any address `BRAND_PRESET` gives a brand. | The deployment's first owner | `apps/admin/app/api/branding/initial/route.ts` |
| GET | `https://demo.alloplace.com/api/branding/logo` | The logo uploaded at onboarding (`?v=` makes it cacheable for good; 404 when there is none) | Public | `apps/admin/app/api/branding/logo/route.ts` |

#### Entry files

**`apps/admin/app/api/branding/route.ts`**

Tells prerendered pages the deployment's name and logo. `branding-provider.tsx` fetches it when a page was built before the database could say, with the browser's cookies since fork PR #176 so that a deployment closed with `PROTECTION_TOKEN` answers it, and the onboarding brand screen reads the current choice.

- `GET /api/branding`: Public: no session or business. `loadBranding` (`apps/admin/src/lib/branding.ts`) uses the brand file the deployment picks, else what onboarding saved in `deployment_branding` (`getSavedBranding`), else the defaults. It caches the result for 30 seconds and falls back to the brand file or defaults when the database read fails. Answers 200 `{ appName, logoUrl }`.

Related files: `apps/admin/src/lib/branding.ts`, `apps/admin/src/components/branding-provider.tsx`, `packages/domain/src/server/branding.ts`.

**`apps/admin/app/api/branding/initial/route.ts`**

Saves the deployment's own name and logo from the onboarding brand step (`onboarding-brand-surface.tsx`). Only the deployment's first owner may choose, and only once.

- `POST /api/branding/initial`: `requireApiSession`. When a brand file applies to the deployment, by its domain, `BRAND_PRESET` or as the only brand besides the default, it answers 409 `branding_set_by_brand_file`. The body is read up to a logo-sized limit (413 `logo_too_large`) and must be JSON (400 `invalid_json`) with `appName` as text and `logo` as base64, either null (400 `invalid_branding`). `saveInitialBranding` (`packages/domain/src/server/branding.ts`) checks name length, logo size and image type (400 or 413), then calls `app.save_initial_branding`, which inserts the single `deployment_branding` row only if none exists (409 `branding_already_saved`) and the caller owns every business (403 `branding_not_allowed`). It clears the branding cache and answers 200 `{ appName, logoUrl }`.

Related files: `packages/domain/src/server/branding.ts`, `packages/db/migrations/0098_deployment_branding.sql`, `apps/admin/src/components/onboarding-brand-surface.tsx`, `apps/admin/src/lib/branding.ts`.

**`apps/admin/app/api/branding/logo/route.ts`**

Serves the logo the deployment's first owner uploaded in onboarding. Pages link to it with the logo's digest in `?v=`, so browsers can cache that address for good.

- `GET /api/branding/logo`: Public: no session. `getSavedBrandLogo` (`packages/domain/src/server/branding.ts`) reads the bytes, content type and SHA-256 version from `deployment_branding`; no logo answers 404 with `no-store`. The ETag is the version, and a matching `If-None-Match` answers 304. `Cache-Control` is one year and immutable when `v` equals the version, else `max-age=0, must-revalidate`. Every answer carries `BRAND_LOGO_SECURITY_HEADERS` (a sandboxing CSP and `nosniff`) because the logo may be an SVG. A database error goes through `asApiResponse` with `no-store`.

Related files: `packages/domain/src/server/branding.ts`, `apps/admin/security-headers.ts`, `packages/shared/src/branding.ts`.

### Feedback and affiliate program

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| POST | `https://demo.alloplace.com/api/feedback` | Send feedback from the dashboard (`message`, `pagePath`) | Signed in (Member when it names a business) | `apps/admin/app/api/feedback/route.ts` |
| GET | `https://demo.alloplace.com/api/affiliate` | Your affiliate profile (made on first visit), referral link, stats, commissions and payouts | Signed in | `apps/admin/app/api/affiliate/route.ts` |
| PATCH | `https://demo.alloplace.com/api/affiliate` | Set your payout email | Signed in | `apps/admin/app/api/affiliate/route.ts` |
| POST | `https://demo.alloplace.com/api/affiliate/click` | Record a visit from a referral link (the sign-up page calls it) | Public | `apps/admin/app/api/affiliate/click/route.ts` |

#### Entry files

**`apps/admin/app/api/feedback/route.ts`**

Receives messages from the dashboard's feedback widget (`dashboard-feedback-widget.tsx`), stores them and emails them to the address in `FEEDBACK_TO_EMAIL`.

- `POST /api/feedback`: `requireApiSession` and `readJson`; `message` must be a string (400). A `businessId` from the query, `x-business-id` or the body is optional; when given, `requireFeedbackAccess` requires active membership in any role (403). `assertFeedbackSubmissionAllowed` (`apps/admin/src/lib/feedback-rate-limit.ts`) allows 10 per user and 50 per business per hour. `submitFeedback` (`packages/domain/src/server/feedback.ts`) trims the message (1 to 2,000 characters), inserts a `feedback_submissions` row and, when `FEEDBACK_TO_EMAIL` is set, enqueues an `email.send` outbox job with the `feedback_submission` template; otherwise the row is saved as `email_failed`. Answers 200 `{ feedbackSubmissionId }`.

Related files: `packages/domain/src/server/feedback.ts`, `apps/admin/src/lib/feedback-rate-limit.ts`, `apps/admin/src/components/dashboard-feedback-widget.tsx`.

**`apps/admin/app/api/affiliate/route.ts`**

Backs the dashboard's affiliate page (`live-affiliate-surface.tsx`): the signed-in user's referral link, counters and history, and the payout email. It belongs to the user, not to a business.

- `GET /api/affiliate`: Any signed-in user (`requireApiSession`); no business is involved. Inside `withBusinessTransaction` with only the user's id, it reads the user's `affiliate_profiles` row and, on the first visit, creates it with a referral code made from the name or email by `normalizeAffiliateReferralCode` (`packages/domain/src/server/affiliates.ts`), trying numbered variants when a code is taken, plus an `affiliate_profile_stats` row. It then reads the stats, the last 20 clicks, 20 attributions, 50 commissions and 20 payout items. Answers 200 `{ profile, stats, clicks, attributions, commissions, payouts }`, the profile carrying `referralLink` (`<SITE_URL>/signup?via=<code>`).
- `PATCH /api/affiliate`: Any signed-in user. It parses the body with `request.json()`, lowercases `payoutEmail` and checks its shape with a regular expression (400 when invalid). It updates `payout_email` on the user's own `affiliate_profiles` row and answers 200 `{ profile: { id, payoutEmail } }`, or `{ profile: null }` when the user has no profile yet.

Related files: `apps/admin/src/components/live-affiliate-surface.tsx`, `packages/domain/src/server/affiliates.ts`.

**`apps/admin/app/api/affiliate/click/route.ts`**

Counts a referral-link visit. The sign-up page (`auth-card.tsx`) posts here when it opens with a referral code, so the affiliate's click statistics grow. It needs no session.

- `POST /api/affiliate/click`: Public: no session, though the proxy's CSRF origin check applies. It requires a string `referralCode` (400). `enforceFixedWindow` allows 500 clicks per code per hour and 30 per trusted client IP (IPv6 /64); a limited click, or one Redis can't count in production, answers 200 `{ recorded: false }`. Otherwise `recordAffiliateClick` (`packages/domain/src/server/affiliates.ts`) runs as the system actor: the code must belong to an active profile, a `visitorId` seen in the last 24 hours is skipped, and it inserts an `affiliate_clicks` row and increments `affiliate_profile_stats.click_count`. Answers 200 `{ recorded }`.

Related files: `apps/admin/src/components/auth-card.tsx`, `packages/domain/src/server/affiliates.ts`, `apps/admin/src/lib/fixed-window-limit.ts`, `apps/admin/src/lib/trusted-client-ip.ts`.

### Prospect demos

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/demos` | List prospect demos | Demo operator | `apps/admin/app/api/demos/route.ts` |
| POST | `https://demo.alloplace.com/api/demos` | Create a prospect demo from a business name and website | Demo operator | `apps/admin/app/api/demos/route.ts` |
| GET | `https://demo.alloplace.com/api/demos/{demoId}` | Where a demo stands | Demo operator | `apps/admin/app/api/demos/[demoId]/route.ts` |
| POST | `https://demo.alloplace.com/api/demos/{demoId}` | `action` = `rotate` (new link), `revoke` or `publish` | Demo operator | `apps/admin/app/api/demos/[demoId]/route.ts` |
| POST | `https://demo.alloplace.com/api/demo/preview` | What a demo link shows (`token`) | Public (with a demo token) | `apps/admin/app/api/demo/preview/route.ts` |
| POST | `https://demo.alloplace.com/api/demo/claim` | Turn a demo into your own business (`token`) | Signed in | `apps/admin/app/api/demo/claim/route.ts` |

#### Entry files

**`apps/admin/app/api/demos/route.ts`**

Backs the internal Demos page (`live-demos-surface.tsx`), where the single configured prospect-demo operator lists demos and creates a new demo business from a prospect's website.

- `GET /api/demos`: `requireProspectDemoOperator`: the session's email must equal `PROSPECT_DEMO_OPERATOR_EMAIL` (503 `demo_operator_unconfigured` when unset, 403 `forbidden` otherwise). `listProspectDemos` (`packages/domain/src/server/demos.ts`) lists the operator's demos through `app.list_operator_prospect_demos()` and loads each with `getProspectDemoStatus`. Answers 200 `{ demos }`, each with status, expiry, website ingestion status and readiness flags.
- `POST /api/demos`: Same guard, then `readJson`; `name` and `websiteUrl` must be strings. `createProspectDemo` normalizes the URL (422 `website_url_invalid`), then, as the system actor, creates a business, the operator's business_owner membership, a receptionist profile with demo-only instructions, a default staff member and optional services, a queued `website_ingestion_jobs` row, and a `prospect_demos` row holding the token's hash and a 30-day expiry. It enqueues `knowledge.crawlWebsite` and `snapshot.refresh`. Answers 201 `{ demoId, businessId, slug, token, status: "preparing", websiteIngestionJobId }`.

Related files: `packages/domain/src/server/demos.ts`, `apps/admin/src/components/live-demos-surface.tsx`, `apps/admin/src/lib/api-helpers.ts`.

**`apps/admin/app/api/demos/[demoId]/route.ts`**

One prospect demo for the Demos page: its readiness status, and the operator's actions on it (rotate the link token, revoke, publish).

- `GET /api/demos/{demoId}`: `requireProspectDemoOperator` (the session's email must equal `PROSPECT_DEMO_OPERATOR_EMAIL`; 503 or 403). `getProspectDemoStatus` (`packages/domain/src/server/demos.ts`) resolves the demo through `app.resolve_operator_prospect_demo`, which finds only the caller's own demos, and reads it with its business slug, ingestion status, greeting and latest snapshot. Answers 200 with the status and the `greetingReady`, `snapshotReady` and `promptsReady` flags.
- `POST /api/demos/{demoId}`: Same guard, then `readJson` with an `action`. `rotate`: `rotateProspectDemoToken` replaces the token hash on an open demo and answers `{ token }`. `revoke`: `revokeProspectDemo` refuses a claimed demo, sets it revoked and detaches the operator (`app.detach_prospect_demo_operator`), answering `{ status: "revoked" }`. `publish`: needs the current `token`; `publishProspectDemo` requires an open, unexpired demo, a matching token hash, at least two prompts, a completed crawl with an indexed document, a greeting and a snapshot, then sets it active and answers `{ status: "active", expiresAt }`.

Related files: `packages/domain/src/server/demos.ts`, `apps/admin/src/components/live-demos-surface.tsx`.

**`apps/admin/app/api/demo/preview/route.ts`**

Lets the public demo page and the claim-demo page show a prospect demo from the token in their address. The demo page polls it every 1.5 seconds while the demo is still being prepared.

- `POST /api/demo/preview`: Public: no session; the unguessable token is the only key, and the proxy's CSRF origin check applies. It reads `token` from the body. `previewProspectDemo` (`packages/domain/src/server/demos.ts`) looks the demo up by the token's SHA-256 through the SECURITY DEFINER function `app.resolve_prospect_demo_by_token`. An empty or unknown token answers 200 `{ state: "invalid" }`. Otherwise it answers 200 with `state` (`expired` once an active demo passes `expires_at`), `businessName`, `businessSlug`, `websiteUrl`, `locale` and `suggestedPrompts`, and records a `prospect_demo.viewed` product event when the demo is active.

Related files: `packages/domain/src/server/demos.ts`, `apps/admin/src/components/demo-surface.tsx`, `apps/admin/src/components/claim-demo-surface.tsx`.

**`apps/admin/app/api/demo/claim/route.ts`**

Lets a signed-in prospect take over a prospect demo from the public claim-demo page (`claim-demo-surface.tsx`): the demo's business becomes theirs and the demo operator leaves it.

- `POST /api/demo/claim`: `requireApiSession`; the body must carry a `token` string. `claimProspectDemo` (`packages/domain/src/server/demos.ts`) finds the demo by the token's SHA-256 through `app.resolve_prospect_demo_by_token`, then, as the system actor, locks its row. A demo the caller already claimed just becomes their active business (`already_claimed`). Otherwise the demo must be active and unexpired and its business active, and the caller under the business limit, as `POST /api/businesses` checks it, not counting this business but counting its plan (409 `business_limit`, the demo staying unclaimed): the caller becomes business_owner, the operator's membership is deleted, onboarding restarts at `create_business`, the demo is marked claimed and the caller's active business is set. It records a `prospect_demo.claim_succeeded` or `prospect_demo.claim_failed` event, whose `reason` is `business_limit` for that refusal. Answers 200 `{ businessId, status }`.

Related files: `packages/domain/src/server/demos.ts`, `apps/admin/src/components/claim-demo-surface.tsx`.

## 9. Public API (v1)

The published API, for integrations and the `lobbystack` command line tool. Base address: `https://demo.alloplace.com/api/v1`.

- **Keys.** `Authorization: Bearer lsk_...` is a business's own API key, made at Settings > API keys. `Authorization: Bearer lsp_...` is a platform key from the deployment's `PLATFORM_API_KEYS` setting; it names the business in a `LobbyStack-Business` header.
- **Scopes.** Each key carries scopes, and each operation needs the one in the **Scope** column.
- **Limits.** 120 requests a minute per key by default (`PUBLIC_API_RATE_LIMIT_PER_MINUTE`).
- **Retries.** Operations marked `Idempotency-Key` accept that header, and some require it.
- **Errors.** An address under `/api/v1` that isn't listed answers JSON 404, and a listed address called with the wrong method answers 405.
- **OpenAPI.** `GET https://demo.alloplace.com/api/v1/openapi.json` is public and allows any origin. The **Operation** column is each operation's `operationId` there and its key in `packages/shared/src/publicApi/operations.ts`, the registry the routes, the OpenAPI document and the command line tool share.
- **Docs today:** `api/overview.mdx`, `api/authentication.mdx`, `api/requests.mdx`, `api/webhooks.mdx` and `api/cli.mdx`, plus the reference built from `mintlify/api-reference/openapi.json`.
- **Entry files:** each address has its own `apps/admin/app/api/v1/<path>/route.ts`, which only binds methods to `v1.<operationId>` in `apps/admin/src/lib/public-api/routes.ts` and answers 405 for the rest. The summaries after each table follow every method into that handler and the `packages/domain` function it calls. An unknown address reaches the catch-all `apps/admin/app/api/v1/[...path]/route.ts`.

### Business

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/me` | `getMe` | Check an API key | Any valid key | Platform key may leave out `LobbyStack-Business` | `apps/admin/app/api/v1/me/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/business` | `getBusiness` | Get the business | `business:read` | | `apps/admin/app/api/v1/business/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/business` | `updateBusiness` | Update the business | `business:write` | | `apps/admin/app/api/v1/business/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/services` | `listServices` | List services | `business:read` | Query: `include_inactive` | `apps/admin/app/api/v1/services/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/services` | `createService` | Add a service | `business:write` | `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/services/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/services/{service_id}` | `updateService` | Update a service | `business:write` | | `apps/admin/app/api/v1/services/[service_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/services/{service_id}` | `deleteService` | Delete a service | `business:write` | | `apps/admin/app/api/v1/services/[service_id]/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/staff` | `listStaff` | List staff | `business:read` | | `apps/admin/app/api/v1/staff/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/me/route.ts`**

Public API (v1) endpoint that checks an API key and names the business it acts on. The `lobbystack` CLI calls it in `login`, `whoami` and `lobbystack onboard`, and integrations use it to test a connection.

- `GET /api/v1/me`: Any valid key, whatever its scopes; a platform key may leave out the `LobbyStack-Business` header. `v1.getMe` sends a per-business key to `getMeForApi`, which reads its `api_keys` row joined to `businesses`, and a platform key to `getPlatformMeForApi`, which reports the `PLATFORM_API_KEYS` entry, its partner and access, and the named business or null. Both are in `packages/domain/src/server/publicApi/operations.ts`. Answers 200 `{ data: { api_key, business } }`, plus `platform` for platform keys. Other methods get 405 `method_not_allowed` (`Allow: GET, HEAD, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/platformKeys.ts`, `packages/cli/src/account.ts`.

**`apps/admin/app/api/v1/business/route.ts`**

Public API (v1) endpoint for the business record: name, time zone, caller language, website, type and weekly hours. Integrations and the `lobbystack` CLI (`business get`, `business update`, `business use`, `hours get`, `hours set`, `lobbystack onboard`) read and change it.

- `GET /api/v1/business`: Needs `business:read`. `v1.getBusiness` calls `getBusinessForApi` (`packages/domain/src/server/publicApi/operations.ts`), whose `loadBusinessResource` (`packages/domain/src/server/publicApi/resources.ts`) reads `businesses`, the receptionist's booking mode and `business_hours`, and resolves the onboarding stage the dashboard shows. Since fork PR #84 the business carries `call_transcript_recipients` and `call_transcript_content`, who on the team can get the email after each call and what it holds, and on `develop/r3` `translation_locale`, the language conversations are translated into, or null for Off. Answers 200 `{ data }` with the business, or 404 if its row is gone.
- `PATCH /api/v1/business`: Needs `business:write`. `readApiBody` checks `apiBusinessUpdateSchema`, whose `locale` takes the 13 languages calls open in since fork PR #82. `updateBusinessForApi` answers 400 for an empty body or a time zone that isn't IANA. `updateBusinessInTransaction` (`packages/domain/src/server/tenancy.ts`) updates `businesses` and, for a new time zone, the `staff` rows; `ai_traces_enabled`, `call_transcript_recipients` and `call_transcript_content` are written to `businesses` directly, with no snapshot refresh, since they're read when used, and on `develop/r3` `translation_locale` (a call language or null) goes through `saveTranslationLocaleInTransaction`, which audits `translation_settings.updated`. `hours` replace the week through `replaceBusinessHoursInTransaction` (`packages/domain/src/server/catalog.ts`), which sets `hours_source` to operator and rewrites `business_hours` (bad windows are 400). Each queues a `snapshot.refresh` outbox message. Audits `api.business.updated` and answers 200 `{ data }`. POST, PUT and DELETE get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/tenancy.ts`, `packages/domain/src/server/catalog.ts`.

**`apps/admin/app/api/v1/services/route.ts`**

Public API (v1) endpoint for the services customers can book: list them and add new ones. The `lobbystack` CLI uses it in `services list`, `services add` and `lobbystack onboard`.

- `GET /api/v1/services`: Needs `business:read`. `booleanParam` reads `include_inactive` (true or false, else 400). `listServicesForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `listServiceResources` (`packages/domain/src/server/publicApi/resources.ts`): services not deleted, only active ones unless `include_inactive=true`, sorted by name, each with its `staff_ids` from `staff_service_assignments`. Answers 200 `{ data, next_cursor: null, has_more: false }`.
- `POST /api/v1/services`: Needs `business:write`; `Idempotency-Key` optional. `readApiBody` checks `apiServiceCreateSchema`. `createServiceForApi` makes a slug from the name when none is sent (400 if it can't), answers 409 when a live service has the slug, and inserts the `services` row with `insertServiceInTransaction` (`packages/domain/src/server/catalog.ts`), which queues `snapshot.refresh`. `staff_ids` go through `replaceServiceStaffInTransaction` (unknown staff is 400). Audits `api.service.created` and answers 201 `{ data }`. PUT, PATCH and DELETE get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/catalog.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/services/[service_id]/route.ts`**

Public API (v1) endpoint for changing or deleting one bookable service. The `lobbystack` CLI uses it in `services update`, `services remove` and `lobbystack onboard`.

- `PATCH /api/v1/services/{service_id}`: Needs `business:write`. `uuidParam` checks `service_id`; `readApiBody` checks `apiServiceUpdateSchema`. `updateServiceForApi` (`packages/domain/src/server/publicApi/operations.ts`) answers 400 for an empty body, locks the live service (404 when missing or deleted) and keeps only changed fields; a slug another service uses is 409. `updateServiceInTransaction` and, for `staff_ids`, `replaceServiceStaffInTransaction` (`packages/domain/src/server/catalog.ts`) write `services` and `staff_service_assignments` and queue `snapshot.refresh`. Audits `api.service.updated` when anything changed and answers 200 `{ data }`.
- `DELETE /api/v1/services/{service_id}`: Needs `business:write`. `uuidParam` checks `service_id`. `deleteServiceForApi` calls `deleteServiceInTransaction`, which marks the service inactive and deleted (404 when missing) while the row stays for its appointments, removes its `staff_service_assignments` and queues `snapshot.refresh`. Audits `api.service.deleted` and answers 200 `{ data: { id, deleted: true } }`. GET, POST and PUT get 405 `method_not_allowed` (`Allow: PATCH, DELETE, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/catalog.ts`.

**`apps/admin/app/api/v1/staff/route.ts`**

Public API (v1) endpoint that lists the people who take appointments, with the services each can be booked for. The `lobbystack` CLI uses it in `staff list`; integrations pass a staff id to availability and booking.

- `GET /api/v1/staff`: Needs `business:read`. `listStaffForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `listStaffResources` (`packages/domain/src/server/publicApi/resources.ts`), which reads every `staff` row by name, active or not, and computes `service_ids`: active services with no assigned staff or with this person assigned, and none for inactive staff. Answers 200 `{ data, next_cursor: null, has_more: false }`. Other methods get 405 `method_not_allowed` (`Allow: GET, HEAD, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/resources.ts`.

### Platform

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| POST | `https://demo.alloplace.com/api/v1/businesses` | `createBusiness` | Create a business | `businesses:create` | Platform keys only; `Idempotency-Key` required; answers 201 | `apps/admin/app/api/v1/businesses/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/businesses` | `listBusinesses` | List onboarded businesses | `business:read` | Platform keys only; Query: `limit`, `cursor` | `apps/admin/app/api/v1/businesses/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/users` | `createUser` | Create a user | `users:create` | Platform keys only; `Idempotency-Key` required; answers 201 | `apps/admin/app/api/v1/users/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/starter-knowledge/upgrades` | `upgradeStarterKnowledge` | Move businesses to an industry's current starter knowledge | `knowledge:write` | An operator's platform key only, without `LobbyStack-Business`; 200 with `dry_run`, else 202 | `apps/admin/app/api/v1/starter-knowledge/upgrades/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/businesses/route.ts`**

Public API (v1) endpoint for platform partners: list the businesses their partner onboarded and create new ones, owned by the key's owner account until handed over. The `lobbystack` CLI uses it in `business list`, `business create` and `lobbystack onboard`.

- `GET /api/v1/businesses`: Platform keys only (`business:read`); a per-business key gets 403 `forbidden`, and the `LobbyStack-Business` header is ignored. `pageQuery` reads `limit` (1 to 100, default 25) and `cursor`. `listBusinessesForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls the SQL function `app.list_platform_partner_businesses` for the key's partner (active businesses, newest first) and resolves each one's onboarding stage. Answers 200 `{ data, next_cursor, has_more }`; a bad `limit` or `cursor` is 400.
- `POST /api/v1/businesses`: Platform keys only (`businesses:create`); `Idempotency-Key` required (400 without). `readApiBody` checks `apiBusinessCreateSchema`, whose `locale` takes the 13 languages calls open in since fork PR #82 (default `en`). `createBusinessForApi` checks the time zone (400) and derives the business id from the key and Idempotency-Key, so a retry replays it with `Idempotent-Replayed: true` and another body is 422. Otherwise `insertBusinessInTransaction` (`packages/domain/src/server/tenancy.ts`) adds the business, an owner membership for the key's account, a staff row, a receptionist profile and a `snapshot.refresh` message; it links `platform_partner_businesses` and audits. A taken slug is 409. Answers 201 `{ data }`. Other methods get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/tenancy.ts`, `packages/db/migrations/0093_platform_business_listing.sql`.

**`apps/admin/app/api/v1/users/route.ts`**

Public API (v1) endpoint for platform partners to create a dashboard account for a business owner who has none, before sending a claim link. The `lobbystack` CLI calls it in `users create`.

- `POST /api/v1/users`: Platform keys only (`users:create`; others get 403 `forbidden`); `Idempotency-Key` required. Reads `{ email, name, locale }`. `createUserForApi` (`packages/domain/src/server/publicApi/users.ts`) runs on the auth database: one valid address (400), an id derived from key and Idempotency-Key (a retry replays with `Idempotent-Replayed: true`; another email is 422), 20 new accounts an hour per key (429), then a `users` row with no password and an unverified email; a taken email is 409. While unverified, `enqueueAccountSetupEmail` queues a set-password `email.send` message. Answers 201 `{ data }`. Other methods get 405, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/users.ts`, `apps/admin/src/lib/fixed-window-limit.ts`.

**`apps/admin/app/api/v1/starter-knowledge/upgrades/route.ts`**

An operator's upgrade run, for `lobbystack starter upgrade` (fork PR #265, on `develop/r3`): the businesses on an older version of an industry's starter knowledge, or in another language than their calls, moved to the current one ([starter knowledge](../features/starter-knowledge.md#move-businesses-to-a-new-version)).

- `POST /api/v1/starter-knowledge/upgrades`: 403 where the switch is off, then `requireOperatorKey`: only an operator's platform key. `readApiBody` checks `apiStarterKnowledgeUpgradeCreateSchema`: `industry`, `dry_run`, `limit` (1 to 500, 100 by default) and `per_hour` (1 to 1,000, 60 by default). `upgradeStarterKnowledgeForApi` reads the candidates with `app.list_starter_knowledge_upgrades` (migration `0160`, `SECURITY DEFINER`, only `lobbystack_worker`) as the worker, then for each business, in a transaction of its own, plans with `planStarterKnowledgeUpgradeInTransaction`, or queues a `knowledge.upgradeStarter` job with `scheduleStarterKnowledgeUpgradeInTransaction` for a start time spread by `per_hour`, auditing `api.starter_knowledge.upgrade_queued` on the live load. Until the job runs, the business's starter knowledge stays as it is and the listing leaves it out; the job (`runStarterKnowledgeUpgrade`) plans again and queues the load with `upgradeStarterKnowledgeInTransaction`, unless the starter knowledge was removed, moved to another industry or brought up to date since. A business that fails is reported to error tracking and listed as `skipped` with reason `error`. Answers 200 for a dry run, else 202, with each business and `has_more`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/starterKnowledgeApi.ts`, `packages/domain/src/server/starterKnowledge.ts`, `packages/db/migrations/0160_starter_knowledge.sql`.

### Receptionist

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/receptionist` | `getReceptionist` | Get the receptionist settings | `business:read` | | `apps/admin/app/api/v1/receptionist/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/receptionist` | `updateReceptionist` | Update the receptionist settings | `business:write` | | `apps/admin/app/api/v1/receptionist/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/receptionists` | `listReceptionists` | List receptionists | `business:read` | `?archived=true` for the archived ones | `apps/admin/app/api/v1/receptionists/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/receptionists` | `createReceptionist` | Add a receptionist | `business:write` | `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/receptionists/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/receptionists/reorder` | `reorderReceptionists` | Put the receptionists in order | `business:write` |  | `apps/admin/app/api/v1/receptionists/reorder/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}` | `getReceptionistProfile` | Get a receptionist | `business:read` |  | `apps/admin/app/api/v1/receptionists/[receptionist_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}` | `updateReceptionistProfile` | Update a receptionist | `business:write` |  | `apps/admin/app/api/v1/receptionists/[receptionist_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/pause` | `pauseReceptionist` | Pause a receptionist | `business:write` |  | `apps/admin/app/api/v1/receptionists/[receptionist_id]/pause/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/resume` | `resumeReceptionist` | Resume a receptionist | `business:write` |  | `apps/admin/app/api/v1/receptionists/[receptionist_id]/resume/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/archive` | `archiveReceptionist` | Archive a receptionist | `business:write` |  | `apps/admin/app/api/v1/receptionists/[receptionist_id]/archive/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/restore` | `restoreReceptionist` | Restore a receptionist | `business:write` |  | `apps/admin/app/api/v1/receptionists/[receptionist_id]/restore/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/make-default` | `makeDefaultReceptionist` | Make a receptionist the default | `business:write` |  | `apps/admin/app/api/v1/receptionists/[receptionist_id]/make-default/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/location` | `getReceptionistLocation` | Get a receptionist's location | `business:read` | On `develop/locations`; 404 when it has none | `apps/admin/app/api/v1/receptionists/[receptionist_id]/location/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/location` | `updateReceptionistLocation` | Set a receptionist's location | `business:write` | On `develop/locations`; creates it, or changes the fields sent | `apps/admin/app/api/v1/receptionists/[receptionist_id]/location/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/location` | `deleteReceptionistLocation` | Remove a receptionist's location | `business:write` | On `develop/locations`; answers the same whether or not it had one | `apps/admin/app/api/v1/receptionists/[receptionist_id]/location/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/hours` | `getReceptionistHours` | Get a receptionist's opening hours | `business:read` | On `develop/locations` since fork PR #317; its own week, or the business's with `own: false` | `apps/admin/app/api/v1/receptionists/[receptionist_id]/hours/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/hours` | `replaceReceptionistHours` | Set a receptionist's opening hours | `business:write` | On `develop/locations` since fork PR #317; replaces its whole week; 409 for the default | `apps/admin/app/api/v1/receptionists/[receptionist_id]/hours/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/receptionists/{receptionist_id}/hours` | `deleteReceptionistHours` | Remove a receptionist's opening hours | `business:write` | On `develop/locations` since fork PR #317; answers the same whether or not it had them | `apps/admin/app/api/v1/receptionists/[receptionist_id]/hours/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/rules` | `listRules` | List rules | `business:read` | | `apps/admin/app/api/v1/rules/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/rules` | `createRule` | Add a rule | `business:write` | `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/rules/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/rules/{rule_id}` | `updateRule` | Update a rule | `business:write` | | `apps/admin/app/api/v1/rules/[rule_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/rules/{rule_id}` | `deleteRule` | Delete a rule | `business:write` | | `apps/admin/app/api/v1/rules/[rule_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/rules/reorder` | `reorderRules` | Put the rules in order | `business:write` | | `apps/admin/app/api/v1/rules/reorder/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/text-reply-settings` | `getTextReplySettings` | Get whether the receptionist answers texts | `business:read` | On `develop/sms` since fork PR #345, each receptionist's switch since fork PR #347; 404 while `AI_TEXT_REPLIES_ENABLED` is off | `apps/admin/app/api/v1/text-reply-settings/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/text-reply-settings` | `updateTextReplySettings` | Turn answering texts on or off | `business:write` | On `develop/sms` since fork PR #345, each receptionist's switch since fork PR #347; 404 while `AI_TEXT_REPLIES_ENABLED` is off; 409 to turn it on without a Canadian local number or to switch an archived receptionist; 404 for a receptionist the business doesn't have | `apps/admin/app/api/v1/text-reply-settings/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/receptionist/route.ts`**

Public API (v1) endpoint for the receptionist settings: greeting, tone, summary, booking policy, channel instructions, call transfer, booking mode and appointment change policy. The `lobbystack` CLI uses it in `receptionist get`, `receptionist set` and `lobbystack onboard`.

- `GET /api/v1/receptionist`: Needs `business:read`. `?receptionist_id=` (a UUID, else 400) names another receptionist that isn't archived (404 for another business's or an archived one), and the answer's `receptionist_id` says whose settings they are. Without it, `getReceptionistForApi` (`packages/domain/src/server/publicApi/operations.ts`) reads the business's default receptionist, which every business has from the moment it exists (migration `0143`), with the settings every receptionist shares from the business (`loadReceptionistView`, `packages/domain/src/server/receptionistProfile.ts`). `serializeReceptionist` reports the transfer mode, booking mode and change policy as calls use them, and since fork PR #84 `recording_notice`, whether calls say after the greeting that they're with an AI and recorded. Answers 200 `{ data }`, or 404 if the business is gone.
- `PATCH /api/v1/receptionist`: Needs `business:write`. `?receptionist_id=` names the receptionist to change, as on `GET`; `summary`, `recording_notice` and `appointment_change_policy` are the business's, so they change for every receptionist. `readApiBody` checks `apiReceptionistUpdateSchema` (`summary` and `regenerate_summary` can't both be sent). `updateReceptionistForApi` answers 400 for an empty body, locks the default receptionist's row and drops unchanged fields; with nothing left and no regeneration it returns the current settings. Otherwise `saveReceptionistProfileInTransaction` updates the default receptionist's row and, for the summary, the AI notice and the appointment change rules, `businesses` (a sent summary becomes `operator`), queues `snapshot.refresh` and, with `regenerate_summary`, `business.generateSummary`. Audits `api.receptionist.updated` and answers 200 `{ data }`. POST, PUT and DELETE get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/receptionistProfile.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/receptionists/route.ts`**

Public API (v1) endpoint for the business's receptionists: list them and add one. The `lobbystack` CLI uses it in `receptionists list` and `receptionists add`.

- `GET /api/v1/receptionists`: Needs `business:read`. `booleanParam` reads `archived`. `listReceptionistsForApi` (`packages/domain/src/server/publicApi/operations.ts`) reads every page of `listReceptionistsInTransaction` (`packages/domain/src/server/receptionists.ts`): those that aren't archived, or the archived ones, the default first, then by `sort_order`, each with how many numbers, widget keys and QR links open it. Answers 200 `{ data, next_cursor: null, has_more: false }`.
- `POST /api/v1/receptionists`: Needs `business:write`; `Idempotency-Key` optional. `readApiBody` checks `apiReceptionistCreateSchema` (`name`, `description`, `handle`, `locale`, `knowledge_scope`, `listed`, `copy_from_id` and, on `develop/locations`, `location`). `createReceptionistForApi` (`packages/domain/src/server/publicApi/receptionistCreate.ts` on `develop/locations`) calls `createReceptionistInTransaction`, the dashboard's own, which takes the receptionists lock and answers 409 `plan_limit_reached` when the plan's active receptionists are all in use, and 409 `conflict` when the business keeps the deployment's cap or the page address is taken. An `api.receptionist_profile.created` audit row follows the dashboard's `receptionist.created`. On `develop/locations` it saves `location` in the same transaction, with one snapshot refresh for both; a location the rules refuse is a 400 `invalid_request` whose `details` name the field under `location` (`locationApiError`), and adds nothing. Where receptionists are listings, a body without `location`, or with a country alone, is a 400 naming `location.street_name`, code `listing_address`. Answers 201 with the receptionist.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/receptionists.ts`.

**`apps/admin/app/api/v1/receptionists/reorder/route.ts`**

Public API (v1) endpoint that puts the receptionists in a new order. The `lobbystack` CLI calls it in `receptionists reorder`.

- `POST /api/v1/receptionists/reorder`: Needs `business:write`. `readApiBody` checks `{ receptionist_ids }` (`apiReceptionistReorderSchema`). `reorderReceptionistsForApi` answers 400 with details unless the list names every receptionist that isn't archived once, changes nothing when the positions already match, and otherwise calls `reorderReceptionistsInTransaction`. Answers 200 with the receptionists as `GET /receptionists` lists them, the default first.

**`apps/admin/app/api/v1/receptionists/[receptionist_id]/route.ts`**

Public API (v1) endpoint for one receptionist: read it, archived ones too, and change its name, what it helps with, page address, language, knowledge or listing. The `lobbystack` CLI uses it in `receptionists get` and `receptionists update`.

- `GET /api/v1/receptionists/{receptionist_id}`: Needs `business:read`. `uuidParam` checks the id; `getReceptionistProfileForApi` answers 404 for another business's.
- `PATCH /api/v1/receptionists/{receptionist_id}`: Needs `business:write`. `readApiBody` checks `apiReceptionistProfileUpdateSchema`. `updateReceptionistProfileForApi` answers 400 for an empty body and 409 for an archived receptionist, drops unchanged fields, and calls `updateReceptionistInTransaction`, which answers 409 when the default would be unlisted or given a language, or the page address is taken. An `api.receptionist_profile.updated` audit row names the fields.

**`apps/admin/app/api/v1/receptionists/[receptionist_id]/pause/route.ts`**, **`resume`**, **`archive`**, **`restore`** and **`make-default`**

Public API (v1) endpoints that pause, resume, archive, restore or make default one receptionist. The `lobbystack` CLI calls them in `receptionists pause`, `resume`, `archive`, `restore` and `make-default`.

- `POST /api/v1/receptionists/{receptionist_id}/<action>`: Needs `business:write`. `changeReceptionistForApi` returns the receptionist unchanged when it's already in that state, answers 409 for an archived one until it's restored, and otherwise calls the dashboard's `setReceptionistStatusInTransaction`, `archiveReceptionistInTransaction`, `restoreReceptionistInTransaction` or `makeDefaultReceptionistInTransaction`, whose refusals answer 409 `conflict`: the default can't be paused or archived, and a paused receptionist can't be the default; a resume with no room in the plan answers 409 `plan_limit_reached`. An `api.receptionist_profile.<action>` audit row follows.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/receptionists.ts`.

**`apps/admin/app/api/v1/receptionists/[receptionist_id]/location/route.ts`**

On `develop/locations` (fork PR #315). Public API (v1) endpoints for one receptionist's own location, its address and About this location ([receptionists](../features/receptionists.md#give-each-receptionist-its-location)). The `lobbystack` CLI calls them in `receptionists location`, `set-location` and `remove-location` and in `lobbystack onboard`, and the MCP tool `update_receptionist_location` calls `PATCH`.

- `GET /api/v1/receptionists/{receptionist_id}/location`: Needs `business:read`. `uuidParam` checks the id; `getReceptionistLocationForApi` (`packages/domain/src/server/publicApi/receptionistLocations.ts`) answers 404 for another business's receptionist and for one without a location of its own.
- `PATCH /api/v1/receptionists/{receptionist_id}/location`: Needs `business:write`. `readApiBody` checks `apiReceptionistLocationUpdateSchema` (`packages/shared/src/publicApi/locationSchemas.ts`): known fields only, within their lengths, plain text. `updateReceptionistLocationForApi` refuses an empty body (400), then saves through the dashboard's `saveReceptionistLocationInTransaction`, which holds the receptionist row, refuses an archived one (409) and checks the location's rules; a refusal is a 400 `invalid_request` whose `details` give the field and the rule's code. A change writes `api.receptionist_location.saved` to the audit log and queues a snapshot refresh.
- `DELETE /api/v1/receptionists/{receptionist_id}/location`: Needs `business:write`. `deleteReceptionistLocationForApi` answers 404 for another business's receptionist and, through the dashboard's `deleteReceptionistLocationInTransaction`, a 409 `conflict` for an archived one; otherwise it removes the location and answers `{ id, deleted: true }` either way, writing `api.receptionist_location.removed` only when there was one. Where receptionists are listings (RealInfoBot's `brand.json`), a listing keeps its address: one with a location is a 409 `conflict` whose `details` name `street_name` with the code `listing_address`, and one without answers `{ id, deleted: true }` and writes nothing.
- `POST` and `PUT`: 405.

Related files: `apps/admin/src/lib/public-api/location-routes.ts`, `packages/domain/src/server/publicApi/receptionistLocations.ts`, `packages/domain/src/server/receptionistLocations.ts`, `packages/shared/src/receptionistLocations.ts`.

**`apps/admin/app/api/v1/receptionists/[receptionist_id]/hours/route.ts`**

On `develop/locations` (fork PR #317). Public API (v1) endpoints for one receptionist's own opening hours ([receptionists](../features/receptionists.md#give-a-receptionist-its-own-opening-hours)). The `lobbystack` CLI calls them in `receptionists hours`, `set-hours` and `remove-hours` and in `lobbystack onboard`, and the MCP tool `update_receptionist_hours` calls `PATCH`, or `DELETE` then `GET` for an empty week.

- `GET /api/v1/receptionists/{receptionist_id}/hours`: Needs `business:read`. `uuidParam` checks the id; `getReceptionistHoursForApi` (`packages/domain/src/server/publicApi/receptionistHours.ts`) answers 404 for another business's receptionist, and otherwise `{ own, hours }`: its own week, or the business's with `own: false`, as for the default receptionist. Archived receptionists' too.
- `PATCH /api/v1/receptionists/{receptionist_id}/hours`: Needs `business:write`. `readApiBody` checks `apiReceptionistHoursUpdateSchema` (`packages/shared/src/publicApi/receptionistHoursSchemas.ts`): `hours`, 1 to 28 windows. `replaceReceptionistHoursForApi` saves through the dashboard's `saveReceptionistHoursInTransaction`: an archived receptionist and the default one are a 409 `conflict`, checked before the windows, and windows that aren't a week a 400 `invalid_request` naming `hours`. The same week again writes nothing; a change writes `api.receptionist_hours.saved`, with the number of windows, beside `receptionist.hours_saved`, and queues a snapshot refresh.
- `DELETE /api/v1/receptionists/{receptionist_id}/hours`: Needs `business:write`. `deleteReceptionistHoursForApi` removes its own week and answers `{ id, deleted: true }` either way, writing `api.receptionist_hours.removed` only when it had one.
- `POST` and `PUT`: 405.

Related files: `apps/admin/src/lib/public-api/receptionist-hours-routes.ts`, `packages/domain/src/server/publicApi/receptionistHours.ts`, `packages/domain/src/server/receptionistHours.ts`, `packages/shared/src/publicApi/receptionistHoursSchemas.ts`.

**`apps/admin/app/api/v1/rules/route.ts`**

Public API (v1) endpoint for the instructions the receptionist follows on calls and in chats: list them in order and add new ones. The `lobbystack` CLI uses it in `rules list`, `rules add` and `lobbystack onboard`.

- `GET /api/v1/rules`: Needs `business:read`. `listRulesForApi` (`packages/domain/src/server/publicApi/operations.ts`) reads every `agent_rules` row, active or not, through `listAgentRulesInTransaction` (`packages/domain/src/server/rules.ts`), ordered by `sort_order`. Answers 200 `{ data, next_cursor: null, has_more: false }` with all rules in one page.
- `POST /api/v1/rules`: Needs `business:write`; `Idempotency-Key` optional. `readApiBody` checks `{ title, content, active }` (`apiRuleCreateSchema`, content up to 4,000 characters). `createRuleForApi` takes the rules lock and answers 409 when the business already has 100 rules. `insertAgentRuleInTransaction` adds the rule last and queues `snapshot.refresh` and `realtime.publish` outbox messages. Audits `api.rule.created` and answers 201 `{ data }` with the rule. PUT, PATCH and DELETE get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/rules.ts`.

**`apps/admin/app/api/v1/rules/[rule_id]/route.ts`**

Public API (v1) endpoint for changing or deleting one receptionist rule. The `lobbystack` CLI uses it in `rules update`, `rules remove` and `lobbystack onboard`, which updates rules that already exist.

- `PATCH /api/v1/rules/{rule_id}`: Needs `business:write`. `uuidParam` checks `rule_id`; `readApiBody` checks `apiRuleUpdateSchema`. `updateRuleForApi` (`packages/domain/src/server/publicApi/operations.ts`) answers 400 for an empty body, locks the business's rule (404 when missing) and returns it unchanged when the values already match. Otherwise `updateAgentRuleInTransaction` (`packages/domain/src/server/rules.ts`) writes `agent_rules` and queues `snapshot.refresh` and `realtime.publish`; an `api.rule.updated` audit row follows. Answers 200 `{ data }` with the rule.
- `DELETE /api/v1/rules/{rule_id}`: Needs `business:write`. `uuidParam` checks `rule_id`. `deleteRuleForApi` calls `deleteAgentRuleInTransaction`, which deletes the `agent_rules` row (404 when missing) and queues `snapshot.refresh` and `realtime.publish`; an `api.rule.deleted` audit row follows. Answers 200 `{ data: { id, deleted: true } }`. GET, POST and PUT get 405 `method_not_allowed` (`Allow: PATCH, DELETE, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/rules.ts`.

**`apps/admin/app/api/v1/rules/reorder/route.ts`**

Public API (v1) endpoint that puts all of the receptionist's rules in a new order, the order calls read them in. The `lobbystack` CLI calls it in `rules reorder`.

- `POST /api/v1/rules/reorder`: Needs `business:write`. `readApiBody` checks `{ rule_ids }` (1 to 100 UUIDs, `apiRuleReorderSchema`). `reorderRulesForApi` (`packages/domain/src/server/publicApi/operations.ts`) takes the rules lock and answers 400 with details unless the list names every rule of the business exactly once. The current order, with no tied positions, changes nothing. Otherwise `reorderAgentRulesInTransaction` (`packages/domain/src/server/rules.ts`) rewrites `sort_order` and queues `snapshot.refresh` and `realtime.publish`; an `api.rules.reordered` audit row follows. Answers 200 `{ data, next_cursor: null, has_more: false }` in the new order. Other methods get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/rules.ts`.

**`apps/admin/app/api/v1/text-reply-settings/route.ts`**

On `develop/sms` (fork PR #345). Public API (v1) endpoints for the business's **Answer texts**, whether the receptionist answers the texts people send the business's number ([let the receptionist answer texts](../roadmap/sms-ai-replies.md)). The `lobbystack` CLI calls them in `text-replies get` and `set`, and the MCP tools `get_text_reply_settings` and `update_text_reply_settings` call them too. Both methods answer 404 `not_found` while `AI_TEXT_REPLIES_ENABLED` is off, after the key's own checks (`requireOn` in `apps/admin/src/lib/public-api/text-reply-routes.ts`), as `GET` and `PUT /api/text-reply-settings` do.

- `GET /api/v1/text-reply-settings`: Needs `business:read`. `getTextReplySettingsForApi` (`packages/domain/src/server/publicApi/textReplySettings.ts`) answers `{ mode, canadian_number, receptionists }`: the dashboard's `loadTextReplyModeInTransaction`, `off` when the business has no row; `textsFromCanadianNumberInTransaction`, whether the number the business texts from is a Canadian local number, the only kind replies go out from; and, since fork PR #347, each receptionist that isn't archived, the default first, with `receptionist_id`, `name`, `is_default` and `answers` (`listTextReplyReceptionistsInTransaction`).
- `PATCH /api/v1/text-reply-settings`: Needs `business:write`. `readApiBody` checks `apiTextReplySettingsUpdateSchema` (`packages/shared/src/publicApi/textReplySchemas.ts`): `mode`, `off` or `always`, and since fork PR #347 `receptionists`, 1 to 500 of `receptionist_id` and `answers`, each receptionist once; at least one of the two, and nothing else. `updateTextReplySettingsForApi` refuses to turn the mode on, with 409 `conflict`, for a business without a Canadian local number of its own, as **AI settings** does; turning it off, or keeping `always` after the number went, is never refused. It saves the mode through the dashboard's `saveTextReplyModeInTransaction`, then each receptionist through `saveTextReplyReceptionistInTransaction`, in one transaction: what already is writes nothing, and a change writes `text_reply_settings.updated` or `text_reply_settings.receptionist_updated` with the key in its payload (`callerAudit`). A receptionist the business doesn't have is a 404 `not_found` and an archived one a 409 `conflict`, and then nothing in the request is saved. Turning the mode, or a receptionist, on leaves with the team the open text conversations a team member wrote in during the last 12 hours, and the answer counts them in `kept_with_team`.
- `POST`, `PUT` and `DELETE`: 405.

Related files: `apps/admin/src/lib/public-api/text-reply-routes.ts`, `packages/domain/src/server/publicApi/textReplySettings.ts`, `packages/domain/src/server/textReplies/settings.ts`, `packages/shared/src/publicApi/textReplySchemas.ts`.

### Billing

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/billing` | `getBilling` | Get the plan and spending | `billing:manage` | `packs` lists the prepaid packs bought, and `plan` is `prepaid` while an active one has time left; `top_ups` lists the top-ups | `apps/admin/app/api/v1/billing/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/billing` | `updateBilling` | Set the spending cap | `billing:manage` | | `apps/admin/app/api/v1/billing/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/billing/plans` | `listBillingPlans` | List the plans | `billing:manage` | The standard plans as the plan cards show them; every business sees the same | `apps/admin/app/api/v1/billing/plans/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/checkout` | `createCheckout` | Start a checkout, or a plan change for a business that already pays | `billing:manage` | `Idempotency-Key` optional; answers 202; the work finishes in the background. `plan` may be `promo`, with `promo_code`; optional `billing_email`; 429 past the hourly limits | `apps/admin/app/api/v1/billing/checkout/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/billing/checkout/{checkout_id}` | `getCheckout` | Check a checkout | `billing:manage` | `status` is `pending`, `processing`, `ready`, `changed` or `error` | `apps/admin/app/api/v1/billing/checkout/[checkout_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/packs/checkout` | `createPackCheckout` | Start a checkout for a prepaid pack | `billing:manage` | `Idempotency-Key` optional; answers 202; the work finishes in the background. `pack` is the pack's code; optional `billing_email`; each refusal is a 409; 429 past the hourly limits | `apps/admin/app/api/v1/billing/packs/checkout/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/billing/packs/checkout/{checkout_id}` | `getPackCheckout` | Check a checkout for a prepaid pack | `billing:manage` | `status` is `pending`, `processing`, `ready`, `paid`, `failed` or `expired`; `pack_status` says what became of a paid one's pack | `apps/admin/app/api/v1/billing/packs/checkout/[checkout_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/cancellation` | `cancelBillingPlan` | Cancel the plan at its renewal | `billing:manage` | `Idempotency-Key` optional; answers 202. Stripe only: 409 on Polar | `apps/admin/app/api/v1/billing/cancellation/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/billing/cancellation` | `resumeBillingPlan` | Resume a cancelled plan | `billing:manage` | `Idempotency-Key` optional; answers 202. Stripe only | `apps/admin/app/api/v1/billing/cancellation/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/billing/scheduled-change` | `keepBillingPlan` | Drop a change waiting for the renewal | `billing:manage` | `Idempotency-Key` optional; answers 202. Stripe only | `apps/admin/app/api/v1/billing/scheduled-change/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/billing/subscription-changes/{change_id}` | `getSubscriptionChange` | Check a subscription change | `billing:manage` | `status` is `pending`, `processing`, `changed` or `error`; `done` once `GET /billing` shows it | `apps/admin/app/api/v1/billing/subscription-changes/[change_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/managed-plan` | `setManagedPlan` | Put the business on a managed plan | `billing:manage` | Operator platform keys only (access to every business). | `apps/admin/app/api/v1/billing/managed-plan/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/billing/managed-plan` | `endManagedPlan` | End the managed plan | `billing:manage` | Operator platform keys only (access to every business). | `apps/admin/app/api/v1/billing/managed-plan/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/top-ups` | `createTopUp` | Grant a top-up | `billing:manage` | Operator platform keys only (access to every business). `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/billing/top-ups/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/billing/top-ups/{top_up_id}` | `revokeTopUp` | Revoke a top-up | `billing:manage` | Operator platform keys only (access to every business). What it still holds stops counting | `apps/admin/app/api/v1/billing/top-ups/[top_up_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/top-ups/checkout` | `createTopUpCheckout` | Start a checkout for a top-up | `billing:manage` | `Idempotency-Key` optional; answers 202; the work finishes in the background. `top_up` is the top-up's code; optional `billing_email`; only on Free or a prepaid pack, and each refusal is a 409 | `apps/admin/app/api/v1/billing/top-ups/checkout/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/billing/top-ups/checkout/{checkout_id}` | `getTopUpCheckout` | Check a checkout for a top-up | `billing:manage` | `status` as a pack checkout's; `top_up_id` and `top_up_status` say what became of a paid one's top-up | `apps/admin/app/api/v1/billing/top-ups/checkout/[checkout_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/billing/promo-plan` | `endPromoPlan` | End the promo plan at the next renewal | `billing:manage` | Operator platform keys only. 404 without a promo plan in force | `apps/admin/app/api/v1/billing/promo-plan/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/billing/catalog` | `getBillingCatalog` | Get the billing catalog | `billing:manage` | Operator platform keys only. Empty until the first apply | `apps/admin/app/api/v1/billing/catalog/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/billing/catalog/runs` | `listBillingCatalogRuns` | List billing runs | `billing:manage` | Operator platform keys only. Query: `limit`, `cursor`, `kind` | `apps/admin/app/api/v1/billing/catalog/runs/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/catalog/runs` | `applyBillingCatalog` | Apply a `billing.json` | `billing:manage` | Operator platform keys only. `Idempotency-Key` required unless `dry_run` is true | `apps/admin/app/api/v1/billing/catalog/runs/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/catalog/links` | `linkBillingCatalog` | Link the provider's objects to the catalog | `billing:manage` | Operator platform keys only. `Idempotency-Key` required unless `dry_run` is true; a mismatch is a 409 listing each reason | `apps/admin/app/api/v1/billing/catalog/links/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/catalog/polar-links` | `linkBillingCatalog` | The same, at its path before the Stripe plan's step 6 | `billing:manage` | As above | `apps/admin/app/api/v1/billing/catalog/polar-links/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/billing/codes` | `listBillingCodes` | List promo codes | `billing:manage` | Operator platform keys only. Query: `limit`, `cursor`, `plan`, `kind` (`plan` or `top_up`), `business_id` | `apps/admin/app/api/v1/billing/codes/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/billing/codes` | `createBillingCode` | Issue a promo code | `billing:manage` | Operator platform keys only. `plan`, or `top_up` for a top-up code. `Idempotency-Key` optional; answers 201; a code that is taken is a 409 | `apps/admin/app/api/v1/billing/codes/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/billing/codes/{code_id}` | `revokeBillingCode` | Revoke a promo code | `billing:manage` | Operator platform keys only. Businesses already on its plan keep it, and top-ups it added stay | `apps/admin/app/api/v1/billing/codes/[code_id]/route.ts` |

The operator-only operations check the key with `requireOperatorKey` (`apps/admin/src/lib/public-api/routes.ts`): anything but a platform key with access to every business gets a 403 `forbidden`. `pnpm billing plan`, `apply` and `verify` (`scripts/billing.ts`) call the catalog and link operations. The command line names the rest: `pnpm lobbystack billing plans`, `end-promo-plan`, `catalog`, `catalog-preview`, `catalog-apply`, `catalog-link`, `catalog-runs`, `codes`, `code-create` and `code-revoke`.

#### Entry files

**`apps/admin/app/api/v1/billing/route.ts`**

Public API (v1) endpoint for a business's plan and overage spending cap. Integrations and the `lobbystack` CLI (`billing status`, `billing cap`; `lobbystack onboard` reads it) use it to check the plan and set or remove the cap without the dashboard.

- `GET /api/v1/billing`: Needs a key with the `billing:manage` scope. `v1.getBilling` (`apps/admin/src/lib/public-api/routes.ts`) calls `getBillingForApi` (`packages/domain/src/server/publicApi/operations.ts`), which reads the effective plan through `loadBillingContext`, the `billing_accounts` row and this month's overage in `billing_usage_months`. Answers 200 `{ data }`: `plan`, `managed`, `subscription_state`, interval and period end (Starter or Pro only), `spending_cap_cents`, `overage_spend_cents` and `spending_cap_reached`. Since migration `0148` it also has `packs`, the prepaid packs the business bought (`listBusinessPacks` in `packages/domain/src/server/billingPacks.ts`): active and frozen ones first, the one that ends first first, then the latest 20 that ended, newest first, each with its code, names, status, voice seconds (`seconds_total` after refunds, `seconds_used`, `seconds_left`), days, payment and end dates, and what was paid and refunded. `plan` is `prepaid` while an active pack has time left and the business would otherwise be on Free, and a subscription a pack replaced reads as ended: `subscription_state`, `cancels_at`, `next_change` and `payment_action_url` are null. Since migration `0154` it also has `top_ups`, the business's top-ups in the order `GET /api/billing` lists them (`serializeBillingTopUp`), each with `source`, `code`, `note`, `gives`, `used`, `status`, `starts_at`, `ends_at`, `created_at` and `revoked_at`.
- `PATCH /api/v1/billing`: Needs `billing:manage`. `readApiBody` checks `{ spending_cap_cents }` (whole cents, or null to remove the cap) against `apiBillingUpdateSchema`. `updateBillingForApi` answers 409 `conflict` unless the effective plan is starter or pro. When the cap differs, `setOverageSpendingCapInTransaction` (`packages/domain/src/server/billing.ts`) updates `billing_accounts.overage_spending_cap_cents` and an `api.billing.updated` row goes to `audit_logs`. Answers 200 `{ data }` with the billing view. POST, PUT and DELETE get `methodNotAllowed`: 405 `method_not_allowed` with `Allow: GET, PATCH, HEAD, OPTIONS`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/billing.ts`, `packages/domain/src/server/usage.ts`, `packages/domain/src/server/billingPacks.ts`.

**`apps/admin/app/api/v1/billing/checkout/route.ts`**

Public API (v1) endpoint that starts a Polar checkout for the Starter or Pro plan, or for the plan a promo code unlocks. Integrations and the `lobbystack` CLI (`billing checkout`, `lobbystack onboard`) use it to get a payment page to send whoever pays. A business that already pays gets its subscription changed instead, with no page.

- `POST /api/v1/billing/checkout`: Needs `billing:manage`; `Idempotency-Key` optional. `v1.createCheckout` reads `{ plan, interval, promo_code, billing_email }` (`apiCheckoutCreateSchema`: `promo_code` is required with `plan` `promo` and refused otherwise). For a standard plan it checks that the catalog sells that price; for `promo`, that Polar checkout is configured, and each code tried counts as a guess (10 an hour per business, 20 per key and per person). `createCheckoutForApi` (`packages/domain/src/server/publicApi/operations.ts`) picks the payer: a per-business key's creator (403 `key_owner_inactive` unless still owner or admin), or for a platform key another active owner (409 if none). As in the dashboard, a free business or one on a prepaid pack can buy either plan, the new subscription ending its packs, live and frozen, with the minutes left on them, and a Starter business can move to Pro; other changes, a managed plan and a plan the deployment doesn't sell are 409, and a code that doesn't work is a 400 on `promo_code`. The person's open checkout for the same plan, interval and billing email comes back and counts nothing; otherwise a business that already pays changes plan one checkout at a time (409), a pack checkout still pending or processing holds any business (409), and a new checkout counts against the hourly limit (10 per business, 20 per person; 429). It inserts `billing_checkout_requests`, queues `billing.createCheckout` for the worker to ask Polar, audits, and answers 202 `{ data }`. Other methods get 405 `method_not_allowed`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/billing.ts`, `apps/admin/src/lib/billing-limit.ts`, `apps/admin/src/lib/promo-code-limit.ts`.

**`apps/admin/app/api/v1/billing/checkout/[checkout_id]/route.ts`**

Public API (v1) endpoint for polling a checkout started with POST /api/v1/billing/checkout. The `lobbystack` CLI uses it in `billing checkout-status`, `billing checkout --wait` and `lobbystack onboard`, until the Polar page is ready or the plan is paid.

- `GET /api/v1/billing/checkout/{checkout_id}`: Needs `billing:manage`. `v1.getCheckout` checks `checkout_id` with `uuidParam` (400 if not a UUID) and calls `getCheckoutForApi` (`packages/domain/src/server/publicApi/operations.ts`). Its `loadCheckout` reads the business's `billing_checkout_requests` row (404 when missing) and `billing_accounts`. A canceled request reads as `error`, `checkout_url` is set only when `ready`, and `paid` turns true once Polar's webhook has put the business on that plan and interval. Answers 200 `{ data }`. Other methods get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`.

**`apps/admin/app/api/v1/billing/packs/checkout/route.ts`** and **`apps/admin/app/api/v1/billing/packs/checkout/[checkout_id]/route.ts`**

Public API (v1) endpoints that start and follow a checkout for a prepaid minute pack, as the dashboard's `POST` and `GET /api/billing/packs/checkout` do ([prepaid packs](../features/prepaid-packs.md#buy-a-pack)). The `lobbystack` CLI uses them in `billing buy-pack <pack>`, which waits for the payment page with `--wait`, and `billing pack-status <checkout_id>`.

- `POST /api/v1/billing/packs/checkout`: Needs `billing:manage`; `Idempotency-Key` optional. `v1.createPackCheckout` reads `{ pack, billing_email }` (`apiPackCheckoutCreateSchema`), and `createPackCheckoutForApi` (`packages/domain/src/server/publicApi/packCheckouts.ts`) answers 409 unless the deployment's provider is set up (`packCheckoutConfigured`: Stripe's key and account, or Polar's token and organization). It picks the payer as a plan checkout does: a per-business key's creator (403 `key_owner_inactive` unless still owner or admin), or for a platform key another active owner (409 if none). `createPackCheckoutRequestInTransaction` (`packages/domain/src/server/billingPackCheckout.ts`) then refuses what the dashboard's route refuses, another open purchase of the business included, each with a 409 `conflict`. The payer's open checkout for the same pack and billing email comes back and counts nothing; a new one counts against the same hourly limit as plan checkouts (10 per business, 20 per person; 429). It inserts `billing_pack_checkouts`, queues `billing.createPackCheckout`, audits `api.billing.pack_checkout_started` for a new one, and answers 202 `{ data }` with the checkout. Other methods get 405 `method_not_allowed`, without a key check.
- `GET /api/v1/billing/packs/checkout/{checkout_id}`: Needs `billing:manage`. `v1.getPackCheckout` checks `checkout_id` with `uuidParam` (400 if not a UUID), and `getPackCheckoutForApi` reads the business's `billing_pack_checkouts` row through `readPackCheckoutInTransaction` (404 when missing, or since migration `0155` a top-up's). A ready page past `expires_at` reads as `expired`, `checkout_url` is set only while `ready`, and `paid` turns true once `billing.reconcile` has recorded the payment. `pack_status` is the status of the pack the payment added, null before it arrived and for a checkout paid before migration `0149`: `active` or `frozen` while the business has it, then `expired`, `replaced` or `refunded` once it ended, which it does on arrival when a plan the business bought started first (`replaced`) or the payment went back first (`refunded`). Answers 200 `{ data }`: `id`, `pack`, `status`, `pack_status`, `checkout_url`, `error`, `paid`, `expires_at`, `created_at` and `updated_at`. Other methods get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/billingPackCheckout.ts`, `packages/cli/src/commands.ts`, `packages/cli/src/waits.ts`.

**`apps/admin/app/api/v1/billing/cancellation/route.ts`**, **`apps/admin/app/api/v1/billing/scheduled-change/route.ts`** and **`apps/admin/app/api/v1/billing/subscription-changes/[change_id]/route.ts`**

Public API (v1) endpoints for cancelling a plan at its renewal, resuming it and keeping it on a deployment billed through Stripe (step 15 of Stripe billing), which `lobbystack billing cancel`, `resume`, `keep-plan` and `change-status` call.

- `POST` and `DELETE /api/v1/billing/cancellation`, `DELETE /api/v1/billing/scheduled-change`: Need `billing:manage`. `changeBillingSubscriptionForApi` (`packages/domain/src/server/publicApi/operations.ts`) makes the request in the name of the key's person, or the business's owner for a platform key, through `createBillingSubscriptionRequestInTransaction`, the dashboard's rules and limits (`requireCheckoutAllowed`), and writes an `api.billing.plan_<action>_requested` audit row for a new one. Answers 202 with the change.
- `GET /api/v1/billing/subscription-changes/{change_id}`: Needs `billing:manage`. `getSubscriptionChangeForApi` reads the request (404 when missing or a checkout) and the account: `done` once the account shows the change.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/billingSubscription.ts`.

**`apps/admin/app/api/v1/billing/managed-plan/route.ts`**

Public API (v1) endpoint for the deployment operator to bill a business directly: it puts the business on the managed enterprise plan outside Polar, or ends it. Operator platform keys call it, as `lobbystack billing managed-plan`, `billing end-managed-plan` and `lobbystack onboard` do.

- `POST /api/v1/billing/managed-plan`: Needs `billing:manage`, and `requireOperatorKey` (routes.ts) refuses anything but a platform key whose `access` is `all` (403 `forbidden`). The body must be `{ "plan": "enterprise" }` (`apiManagedPlanCreateSchema`). `setManagedPlanForApi` calls `setManagedPlanInTransaction` (`packages/domain/src/server/billing.ts`): a live Polar subscription is 409; otherwise it upserts `billing_accounts` as an active managed enterprise plan with no cap, cancels open `billing_checkout_requests`, fails the business's pack checkouts still pending or processing, takes back a number release the end of its last prepaid pack set (`reclaim_reason` `pack_ended`), so the number answers again, queues a `realtime.publish` `billing.updated` message and audits. A plan already in place changes nothing. Answers 200 `{ data }` with the billing view.
- `DELETE /api/v1/billing/managed-plan`: Same operator-key check. `endManagedPlanForApi` calls `endManagedPlanInTransaction`, which marks the live managed `billing_accounts` row canceled with `current_period_end` set to now, putting the business back on the free plan, and queues `realtime.publish`. A business without a managed plan is 404. Writes an `api.billing.managed_plan_ended` audit row and answers 200 `{ data }` with the billing view. GET, PUT and PATCH get 405 `method_not_allowed` (`Allow: POST, DELETE, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/billing.ts`.

**`apps/admin/app/api/v1/billing/top-ups/route.ts`** and **`apps/admin/app/api/v1/billing/top-ups/[top_up_id]/route.ts`**

Public API (v1) endpoints for the deployment operator to give a business a top-up, extra voice seconds, alert text segments, transfers and website chats on top of its plan, or to take one back, as `pnpm lobbystack billing top-up` and `billing top-up-revoke` do, since migration `0154` ([top-ups](../features/top-ups.md)).

- `POST /api/v1/billing/top-ups`: Needs `billing:manage`, and `requireOperatorKey` refuses anything but a platform key whose `access` is `all` (403 `forbidden`). `readApiBody` checks the body against `apiBillingTopUpCreateSchema` (`packages/shared/src/publicApi/topUpSchemas.ts`): `voice_seconds`, `alert_sms_segments`, `outbound_call_attempts` and `chat_units`, at least one above 0, `starts_at` up to 366 days ahead, `ends_at` or `days` (up to 1,095), and `note`. `grantTopUpForApi` (`packages/domain/src/server/publicApi/operatorBilling.ts`) starts a past `starts_at` now and refuses an end that isn't after the start or comes more than 1,095 days after it (400). `grantTopUpInTransaction` adds the `billing_top_ups` row with the key and its partner and queues `realtime.publish` (`billing.updated`); an `api.billing.top_up_granted` audit row follows. `Idempotency-Key` optional: a retry for the same business returns the same top-up. Answers 201 `{ data }` with the top-up. Other methods get 405 `method_not_allowed` (`Allow: POST, OPTIONS`), without a key check.
- `DELETE /api/v1/billing/top-ups/{top_up_id}`: Same operator-key check. `revokeTopUpForApi` calls `revokeTopUpInTransaction`, which under the business's top-up lock sets an active top-up's `status` to `revoked`, so what it still holds stops counting, and writes an `api.billing.top_up_revoked` audit row. A revoked top-up comes back as it is; one the business doesn't have is 404. Answers 200 `{ data }`. Other methods get 405 `method_not_allowed` (`Allow: DELETE, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operatorBilling.ts`, `packages/domain/src/server/billingTopUps.ts`, `packages/db/migrations/0154_billing_top_ups.sql`.

**`apps/admin/app/api/v1/billing/top-ups/checkout/route.ts`** and **`apps/admin/app/api/v1/billing/top-ups/checkout/[checkout_id]/route.ts`**

Public API (v1) endpoints that start and follow a checkout for a top-up on sale, as the dashboard's `POST` and `GET /api/billing/top-ups/checkout` do, since migration `0155` ([top-ups](../features/top-ups.md#buy-one-through-the-api-or-the-cli)). The `lobbystack` CLI uses them in `billing buy-top-up <top-up>`, which waits for the payment page with `--wait`, and `billing top-up-status <checkout_id>`.

- `POST /api/v1/billing/top-ups/checkout`: Needs `billing:manage`; `Idempotency-Key` optional. `v1.createTopUpCheckout` reads `{ top_up, billing_email }` (`apiTopUpCheckoutCreateSchema`), and `createTopUpCheckoutForApi` (`packages/domain/src/server/publicApi/packCheckouts.ts`) answers 409 unless the deployment's provider is set up, picks the payer as a pack checkout does, and runs `createTopUpCheckoutRequestInTransaction`, whose refusals, another open purchase of the business included, are each a 409 `conflict`. The payer's open checkout for the same top-up and billing email comes back and counts nothing; a new one counts against the checkout limits (429), queues `billing.createPackCheckout`, audits `api.billing.top_up_checkout_started`, and answers 202 `{ data }` with the checkout.
- `GET /api/v1/billing/top-ups/checkout/{checkout_id}`: Needs `billing:manage`. `v1.getTopUpCheckout` checks `checkout_id` with `uuidParam` (400 if not a UUID), and `getTopUpCheckoutForApi` reads the business's `billing_pack_checkouts` row, 404 when missing or a pack's. Answers 200 `{ data }`: `id`, `top_up`, `status`, `top_up_id`, `top_up_status`, `checkout_url`, `error`, `paid`, `expires_at`, `created_at` and `updated_at`. `top_up_status` is the status of the top-up the payment added, null before it arrived: `active`, `used_up` or `expired` as any top-up's, `frozen` while a dispute holds its payment, and `refunded` once all of it went back.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/packCheckouts.ts`, `packages/domain/src/server/billingPackCheckout.ts`, `packages/shared/src/publicApi/topUpSchemas.ts`, `packages/cli/src/commands.ts`.

**`apps/admin/app/api/v1/billing/plans/route.ts`**

Public API (v1) endpoint for the plans a deployment offers, as the dashboard's plan cards show them. `pnpm lobbystack billing plans` prints it.

- `GET /api/v1/billing/plans`: Needs `billing:manage`. `v1.listBillingPlans` calls `listBillingPlansForApi` (`packages/domain/src/server/billingPlans.ts`), which reads the billing catalog once a `billing.json` has been applied, in its currency, and before that the running code's plans: the brand's `billing.json` as the build carries it, in the file's currency, or for a brand without one the code's own plans in US dollars (fork PR #88). Each plan has what it includes, its receptionists among it since fork PR #129 (`included.receptionists`, null on a custom plan, which gets the deployment's cap), its overage rates and its prices, each marked with whether checkout can sell it here; an annual price's `monthly_amount_cents` is the price over twelve months, rounded to the nearest whole unit of the currency (fork PR #89). On `develop/sms`, since fork PR #341, each plan also has `included.ai_sms_segments`, the SMS segments of the receptionist's replies to texts it includes a month (null on a custom plan), with no overage rate, since replies stop at the allowance, and the list has `text_replies_enabled`, whether the deployment answers texts (`AI_TEXT_REPLIES_ENABLED`), which `pnpm lobbystack billing plans` reads to add its **AI replies** column. Every business sees the same plans. Answers 200 `{ data }`. Other methods get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/billingPlans.ts`, `packages/domain/src/server/billingCatalog.ts`.

**`apps/admin/app/api/v1/billing/promo-plan/route.ts`**

Public API (v1) endpoint for the deployment operator to end a business's promo plan early, as `pnpm lobbystack billing end-promo-plan` does.

- `DELETE /api/v1/billing/promo-plan`: Needs `billing:manage` and an operator platform key (`requireOperatorKey`, else 403). `endPromoPlanForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `endPromoPlanInTransaction`, which ends the plan at the subscription's next renewal, as the plan's months running out would: its owners get an email, and the worker then moves the Polar subscription to the plan's tier without its discount, or cancels it for a plan that ends that way. A business without a promo plan in force is 404. Writes an `api.billing.promo_plan_ended` audit row and answers 200 `{ data }` with the billing view, whose `plan_ends` and `plan_ends_with` say what happens. Other methods get 405 `method_not_allowed`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/billing.ts`, `apps/worker/src/handlers.ts`.

**`apps/admin/app/api/v1/billing/catalog/route.ts`**

Public API (v1) endpoint for the billing catalog, the brand's `billing.json` as the deployment holds it. `pnpm billing plan` and `verify`, and `pnpm lobbystack billing catalog`, read it.

- `GET /api/v1/billing/catalog`: Needs `billing:manage` and an operator platform key. `getBillingCatalogForApi` (`packages/domain/src/server/billingCatalog.ts`) reads every plan in `billing_plans`, standard or not, with its allowances (`receptionists` among them since fork PR #129, and on `develop/sms` since fork PR #338 `ai_sms_seg` and `ai_sms_rate`, the receptionist's reply segments a month and the cents for each past them), its `billing_prices` and their Polar products, the file they came from, whether it matches the deployed code, and the Polar settings the deployment runs with, the webhook secret only as a hash. Since migration `0148` it also lists `packs`, every prepaid pack in `billing_pack_plans`, retired ones too, each with its minutes, days, allowances (`ai_sms_seg` among them since fork PR #338) and status, and its prices in `billing_pack_prices` with the provider object a link recorded for each (`billingCatalogPacks`). Empty until the first apply. Answers 200 `{ data }`. Other methods get 405 `method_not_allowed`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/billingCatalog.ts`, `scripts/billing.ts`.

**`apps/admin/app/api/v1/billing/catalog/runs/route.ts`**

Public API (v1) endpoint for applying a `billing.json` and for the record of every run, used by `pnpm billing apply`.

- `GET /api/v1/billing/catalog/runs`: Needs `billing:manage` and an operator platform key. `listBillingCatalogRunsForApi` lists `billing_runs`, newest first, with the rows each changed and, for a verify, what it found. Query: `limit`, `cursor` and `kind`. Answers 200 `{ data, next_cursor, has_more }`.
- `POST /api/v1/billing/catalog/runs`: Same key check. `readApiBody` checks the body against `apiBillingCatalogApplySchema`. `applyBillingCatalogForApi` writes the file's plans and prices into `billing_plans` and `billing_prices` in one transaction and records the run in `billing_runs`; plans and prices the file leaves out are retired, never deleted, and nothing in Polar changes. Since migration `0148` the same run writes the file's prepaid packs into `billing_pack_plans` and `billing_pack_prices`, after the plans, and retires the packs a file leaves out, a file without `packs` included; it refuses a pack whose code a plan has (`code_taken`) and new minutes or days for a pack already bought (`plan_frozen`) (`diffBillingPackCatalog`). An instance built before `0148` refuses a body with `packs`, since its schema takes no key it doesn't know. Since migration `0187`, on `develop/sms`, it writes each plan's and pack's reply segments and rate too, and refuses (`plan_frozen`) fewer reply segments or a higher reply rate on a plan that has had subscribers, and fewer reply segments on a pack already bought; an instance built before `0187` refuses a body with `aiSmsSegments` or `aiSmsSegment`. With `dry_run` true it changes nothing and answers 200 with what the apply would change and anything that would stop it. Otherwise `Idempotency-Key` is required: a retry with the same value returns the same run (`Idempotent-Replayed: true`), and a different body with that value is a 422. Other methods get 405 `method_not_allowed`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/billingCatalog.ts`, `packages/db/migrations/0108_billing_catalog.sql`, `scripts/billing.ts`.

**`apps/admin/app/api/v1/billing/catalog/links/route.ts`**

Public API (v1) endpoint that records which billing provider object sells each price, once `pnpm billing apply` has made the provider sell what the file says.

- `POST /api/v1/billing/catalog/links`: Needs `billing:manage` and an operator platform key. `readApiBody` checks the body against `apiBillingCatalogLinkSchema`: every live price of every sold plan, the catalog hash, the provider and its account, in the provider's names or, for Polar, Polar's (`polar_env`, `polar_org`, `polar_disc` and `polar_id`), which `billingCatalogLinkRequest` translates. `linkBillingCatalogForApi` (`packages/domain/src/server/billingCatalog.ts`) records each price's provider object and each plan's discount, then makes every sold plan active; anything that doesn't fit is a 409 listing each reason in `details`. Since migration `0148` a link also names, under `packs`, every pack that isn't retired with the provider object that sells its live price (`links_incomplete` otherwise), and makes each pack it links active; a pack price already linked to another object needs `replace_ids` (`id_changed`), as a plan's price does (`diffBillingPackLinks`). A link without packs hashes as it did before them, so a retry sent either way matches. Nothing at the provider changes. `dry_run` and `Idempotency-Key` work as for an apply. Other methods get 405 `method_not_allowed`.

**`apps/admin/app/api/v1/billing/catalog/polar-links/route.ts`**

The same operation at its path before the Stripe plan's step 6, kept for clients written before it.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/billingCatalog.ts`, `scripts/billing.ts`.

**`apps/admin/app/api/v1/billing/codes/route.ts`**

Public API (v1) endpoint for promo codes, issued by the deployment operator (`pnpm lobbystack billing code-create` and `billing codes`).

- `GET /api/v1/billing/codes`: Needs `billing:manage` and an operator platform key. `listBillingCodesForApi` (`packages/domain/src/server/billingCodes.ts`) lists `billing_codes`, newest first. Query: `limit`, `cursor`, `plan`, `kind` (`plan` or `top_up`, since migration `0154`; anything else is 400) and `business_id`. Answers 200 `{ data, next_cursor, has_more }`, each code with its link on the deployment's address.
- `POST /api/v1/billing/codes`: Same key check. `readApiBody` checks the body against `apiBillingCodeCreateSchema`. `createBillingCodeForApi` inserts a `billing_codes` row for a plan whose access is `code` in `billing.json`, or, with `top_up` in place of `plan` since migration `0154`, a top-up code that carries what it adds and its `days`. A shared code needs `max_uses` and `expires_at`; a code bound to one business needs neither. A business that enters it buys that plan through Polar with the plan's discount, once (migration `0113`). With an `Idempotency-Key`, a retry returns the same code and a different body with that value is a 422; a code that is taken is a 409. Answers 201 `{ data }`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/billingCodes.ts`, `packages/db/migrations/0109_billing_codes.sql`, `packages/db/migrations/0113_billing_code_redemptions.sql`.

**`apps/admin/app/api/v1/billing/codes/[code_id]/route.ts`**

Public API (v1) endpoint that revokes a promo code (`pnpm lobbystack billing code-revoke`).

- `DELETE /api/v1/billing/codes/{code_id}`: Needs `billing:manage` and an operator platform key. `revokeBillingCodeForApi` sets the code's `status` to `revoked`, so no new checkout can use it and no one can add its top-up; businesses already on its plan keep it, and top-ups it added stay. Revoking a revoked code returns it as it is; an unknown one is 404. Answers 200 `{ data }`. Other methods get 405 `method_not_allowed`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/billingCodes.ts`.

### Phone numbers

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/phone-numbers` | `listPhoneNumbers` | List phone numbers | `phone_numbers:manage` | | `apps/admin/app/api/v1/phone-numbers/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/phone-numbers/search` | `searchPhoneNumbers` | Find numbers to claim | `phone_numbers:manage` | | `apps/admin/app/api/v1/phone-numbers/search/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/phone-numbers/claims` | `createPhoneNumberClaim` | Claim a number | `phone_numbers:manage` | `Idempotency-Key` required; answers 202; the work finishes in the background | `apps/admin/app/api/v1/phone-numbers/claims/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/phone-numbers/claims/{claim_id}` | `getPhoneNumberClaim` | Check a claim | `phone_numbers:manage` | | `apps/admin/app/api/v1/phone-numbers/claims/[claim_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/phone-numbers/{phone_number_id}` | `updatePhoneNumber` | Choose who answers a number | `phone_numbers:manage` | | `apps/admin/app/api/v1/phone-numbers/[phone_number_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/phone-numbers/{phone_number_id}` | `releasePhoneNumber` | Release a number | `phone_numbers:manage` | Answers 202; the work finishes in the background | `apps/admin/app/api/v1/phone-numbers/[phone_number_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/phone-numbers/{phone_number_id}/replace` | `replacePhoneNumber` | Replace a number | `phone_numbers:manage` | `Idempotency-Key` required; answers 202; the work finishes in the background | `apps/admin/app/api/v1/phone-numbers/[phone_number_id]/replace/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/phone-numbers/route.ts`**

Public API (v1) endpoint that lists every phone number the business has or had. The `lobbystack` CLI uses it in `numbers list` and in `lobbystack onboard`, which looks for an active number before claiming one.

- `GET /api/v1/phone-numbers`: Needs `phone_numbers:manage`. `v1.listPhoneNumbers` calls `listPhoneNumbersForApi` (`packages/domain/src/server/publicApi/operations.ts`), whose `listPhoneNumberResources` (`packages/domain/src/server/publicApi/resources.ts`) reads the business's `phone_numbers` rows, newest first, shows the worker's reclaim steps as `releasing` and `released`, and includes `release_scheduled_at`. Answers 200 `{ data, next_cursor: null, has_more: false }`, everything in one page. Other methods get 405 `method_not_allowed` (`Allow: GET, HEAD, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/phone-numbers/search/route.ts`**

Public API (v1) endpoint that searches the carrier for numbers the business can claim and returns offers signed for five minutes. The `lobbystack` CLI uses it in `numbers search` and `lobbystack onboard`, before a claim or a replacement.

- `POST /api/v1/phone-numbers/search`: Needs `phone_numbers:manage`. A deployment without `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN` answers 503 `phone_numbers_unavailable` first, before the search counts against the limit (fork PR #105). Reads `apiPhoneNumberSearchSchema` (location filters, `limit`, `replaces`), resolves the acting account (403 `key_owner_inactive` if a per-business key's creator lost owner or admin) and loads the Twilio provider and `NUMBER_CLAIM_TOKEN_SECRET`. `searchPhoneNumbersForApi` (`packages/domain/src/server/publicApi/operations.ts`) answers 409 without a paid plan on cloud, 404 or 409 for an unusable `replaces`, counts the account's searches (20 per 10 minutes, then 429), asks Twilio (a refused filter is 400), keeps voice and SMS numbers and signs offers. Answers 200 `{ data, next_cursor: null, has_more: false }`. Other methods get 405, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/phoneNumbers.ts`, `apps/admin/src/lib/phone-number-search-limit.ts`.

**`apps/admin/app/api/v1/phone-numbers/claims/route.ts`**

Public API (v1) endpoint that buys an offered phone number for the business and connects it to the receptionist. The `lobbystack` CLI calls it in `numbers claim` and `lobbystack onboard`, then polls the claim.

- `POST /api/v1/phone-numbers/claims`: Needs `phone_numbers:manage`; `Idempotency-Key` required. Resolves the acting account (403 `key_owner_inactive` if a per-business key's creator lost owner or admin). `claimPhoneNumberForApi` (`packages/domain/src/server/publicApi/operations.ts`) refuses a bad, expired, replacement or foreign `offer_token` (400). `app.reserve_api_number_claim` answers 409 for a claim in progress, an existing number or, on cloud, no paid plan; 429 past 3 an hour, 2 a day or 5 in 30 days (per business for platform keys). Inserts an `onboarding_number_claim_events` row, moves `onboarding_stage` up to `phone_number_claiming`. Queues `phoneNumber.provision`, audits, answers 202 `{ data }`. Other methods get 405, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/phoneNumbers.ts`, `packages/db/migrations/0094_api_number_claims.sql`.

**`apps/admin/app/api/v1/phone-numbers/claims/[claim_id]/route.ts`**

Public API (v1) endpoint for polling a phone number claim until it is claimed or failed. The `lobbystack` CLI uses it in `numbers claim-status`, the `--wait` option of `numbers claim` and `numbers replace`, and `lobbystack onboard`.

- `GET /api/v1/phone-numbers/claims/{claim_id}`: Needs `phone_numbers:manage`. `uuidParam` checks `claim_id`. `getPhoneNumberClaimForApi` (`packages/domain/src/server/publicApi/operations.ts`) first runs `expireAbandonedNumberClaimsInTransaction` (`packages/domain/src/server/phoneNumbers.ts`), so this GET writes: claims reserved over 15 minutes, or provisioning with no progress for 30, become failed, and the business goes back to its number step or frees its replacement reservation. It then reads the `onboarding_number_claim_events` row (404 when missing). Answers 200 `{ data }` with status pending, provisioning, claimed or failed. Other methods get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/phoneNumbers.ts`.

**`apps/admin/app/api/v1/phone-numbers/[phone_number_id]/route.ts`**

Public API (v1) endpoint that points a business's phone number at a receptionist, or gives it back to the carrier, which can't be undone. The `lobbystack` CLI calls it in `numbers update` and `numbers release`; once the release finishes, the business can claim a new number.

- `PATCH /api/v1/phone-numbers/{phone_number_id}`: Needs `phone_numbers:manage`. `uuidParam` checks `phone_number_id`; `readApiBody` checks `{ receptionist_id }` (`apiPhoneNumberUpdateSchema`). `updatePhoneNumberForApi` (`packages/domain/src/server/publicApi/operations.ts`) answers 404 for a number the business doesn't have or released, changes nothing when the number names that receptionist already, and otherwise calls the dashboard's `setPhoneNumberReceptionistInTransaction` (`packages/domain/src/server/receptionistEntryPoints.ts`): 404 for another business's receptionist, 409 `conflict` for an archived one. An `api.phone_number.receptionist_changed` audit row follows the dashboard's own. Answers 200 with the number and its `receptionist_id`.

- `DELETE /api/v1/phone-numbers/{phone_number_id}`: Needs `phone_numbers:manage`. `uuidParam` checks `phone_number_id`. `releasePhoneNumberForApi` (`packages/domain/src/server/publicApi/operations.ts`) takes the number-claim lock and loads the number (404 if not this business's); one already releasing, released or past its release time comes back as it is. Otherwise `schedulePhoneNumberReleaseInTransaction` (`packages/domain/src/server/compliance.ts`) answers 409 while a replacement is being bought, sets `reclaim_scheduled_at` to now and queues `phoneNumber.reclaim`, which the worker carries out with Twilio. Audits and answers 202 `{ data }`. Other methods get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/compliance.ts`.

**`apps/admin/app/api/v1/phone-numbers/[phone_number_id]/replace/route.ts`**

Public API (v1) endpoint that claims a replacement for the business's active number, using an offer from a search with `replaces`. The `lobbystack` CLI calls it in `numbers replace`; the old number is released 30 days after the new one goes live.

- `POST /api/v1/phone-numbers/{phone_number_id}/replace`: Needs `phone_numbers:manage`; `Idempotency-Key` required. Checks `phone_number_id`, reads `{ offer_token }` and resolves the acting account (403 `key_owner_inactive` if a per-business key's creator lost owner or admin). `claimPhoneNumberForApi` (`packages/domain/src/server/publicApi/operations.ts`) refuses a bad, expired, foreign or non-replacement offer (400), a number not this business's (404), and one inactive or scheduled for release (409). It reserves through `app.reserve_api_number_claim` (409 for a used or pending replacement or, on cloud, no paid plan; 429 past the claim limits), queues `phoneNumber.provision`, audits, and answers 202 `{ data }`. Other methods get 405, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/phoneNumbers.ts`, `packages/db/migrations/0094_api_number_claims.sql`.

### Onboarding

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/onboarding` | `getOnboarding` | Get onboarding progress | `business:read` | | `apps/admin/app/api/v1/onboarding/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/onboarding` | `updateOnboarding` | Skip setup steps | `business:write` | | `apps/admin/app/api/v1/onboarding/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/onboarding/complete` | `completeOnboarding` | Finish onboarding | `business:write` | | `apps/admin/app/api/v1/onboarding/complete/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/onboarding/route.ts`**

Public API (v1) endpoint for onboarding progress: what the receptionist has, what finishing still requires, and which setup-guide steps are skipped. The `lobbystack` CLI uses it in `onboarding status`, `onboarding skip` and `lobbystack onboard`.

- `GET /api/v1/onboarding`: Needs `business:read`. `getOnboardingForApi` (`packages/domain/src/server/publicApi/operations.ts`) runs `loadOnboarding`, which reads `businesses`, the receptionist greeting, the plan, indexed `knowledge_documents`, active `knowledge_snippets`, the setup guide (`loadSetupGuideInTransaction`) and whether a phone call was answered. Answers 200 `{ data }` with the dashboard's `stage`, `complete`, a seven-item `checklist` (each done, missing or skipped, and whether required) and `missing`.
- `PATCH /api/v1/onboarding`: Needs `business:write`. `readApiBody` checks `{ skip_steps }` (knowledge, phone_number, full_site_read, test_call) against `apiOnboardingUpdateSchema`. `updateOnboardingForApi` maps them to setup-guide steps, and `updateSetupGuideSkippedStepsInTransaction` (`packages/domain/src/server/activation.ts`) locks the business row and replaces the guide entries in `businesses.setup_guide_skipped_steps`. Audits `api.onboarding.updated` only when the list changed and answers 200 `{ data }` with the onboarding view. POST, PUT and DELETE get 405 `method_not_allowed`, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/activation.ts`.

**`apps/admin/app/api/v1/onboarding/complete/route.ts`**

Public API (v1) endpoint that finishes a business's onboarding, so the dashboard opens on the business instead of its onboarding steps. The `lobbystack` CLI calls it in `onboarding complete` and `lobbystack onboard`.

- `POST /api/v1/onboarding/complete`: Needs `business:write`. Reads `{ source, referral_code, skip_number }`; `referral_code` is 400 from a platform key and 403 from a per-business key whose creator lost owner or admin. `completeOnboardingForApi` (`packages/domain/src/server/publicApi/operations.ts`) returns a finished business unchanged, refuses a referral for a partner-onboarded business (400), and answers 409 listing missing required items. It credits the referral with `attributeBusiness` as the system actor, sets `onboarding_stage` complete and `onboarding_attribution`, queues `onboarding.sendFollowup` a day later for per-business keys on non-partner businesses, audits, and answers 200 `{ data }`. Other methods get 405, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/affiliates.ts`, `packages/domain/src/server/onboarding.ts`.

### Team

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/team` | `getTeam` | Get the team | `team:manage` | | `apps/admin/app/api/v1/team/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/team/invitations` | `createTeamInvitation` | Invite someone | `team:manage` | `Idempotency-Key` required; answers 201 | `apps/admin/app/api/v1/team/invitations/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/team/invitations/{invitation_id}` | `revokeTeamInvitation` | Revoke an invitation | `team:manage` | | `apps/admin/app/api/v1/team/invitations/[invitation_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/team/members/{membership_id}` | `updateTeamMember` | Change someone's role | `team:manage` | | `apps/admin/app/api/v1/team/members/[membership_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/team/members/{membership_id}` | `removeTeamMember` | Remove someone from the team | `team:manage` | | `apps/admin/app/api/v1/team/members/[membership_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/team/claim-link` | `createClaimLink` | Hand the business over | `team:manage` | `Idempotency-Key` required; answers 201 | `apps/admin/app/api/v1/team/claim-link/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/team/route.ts`**

Public API (v1) endpoint that shows the business's team and its open invitations. The `lobbystack` CLI uses it in `team list` and `lobbystack onboard`, which checks whether the owner already owns the business or has a claim link.

- `GET /api/v1/team`: Needs `team:manage`. `getTeamForApi` (`packages/domain/src/server/publicApi/operations.ts`) reads active `business_memberships` joined to `users` (name, email, role), earliest first, and pending `business_invitations`, newest first; an invitation past `expires_at` reads as `expired`, and `transfers_ownership` marks a claim link. Answers 200 `{ data: { members, invitations } }`. Other methods get 405 `method_not_allowed` (`Allow: GET, HEAD, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`.

**`apps/admin/app/api/v1/team/invitations/route.ts`**

Public API (v1) endpoint that emails someone an invitation to join the business's team as admin, scheduler or viewer. The `lobbystack` CLI calls it in `team invite`.

- `POST /api/v1/team/invitations`: Needs `team:manage`; `Idempotency-Key` required. Reads `{ email, role }` (business_admin, scheduler or viewer) and resolves the acting account (403 `key_owner_inactive` if a per-business key's creator lost owner or admin). `createTeamInvitationForApi` (`packages/domain/src/server/publicApi/operations.ts`) requires one valid address (400) and counts the invitation against the account's 20 an hour, shared with the dashboard (429, or 503 when the limiter is down). `insertInvitationInTransaction` (`packages/domain/src/server/tenancy.ts`) inserts a `business_invitations` row valid 7 days, audits `team.invitation_created` and queues an `email.send` outbox message. Answers 201 `{ data }`. Other methods get 405, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/tenancy.ts`, `apps/admin/src/lib/fixed-window-limit.ts`.

**`apps/admin/app/api/v1/team/invitations/[invitation_id]/route.ts`**

Public API (v1) endpoint that revokes an open team invitation or claim link. The `lobbystack` CLI calls it in `team revoke`.

- `DELETE /api/v1/team/invitations/{invitation_id}`: Needs `team:manage`. `uuidParam` checks `invitation_id`. `revokeTeamInvitationForApi` (`packages/domain/src/server/publicApi/operations.ts`) takes the team lock and, for a per-business key, checks its creator is still owner or admin (403 `key_owner_inactive`). `revokeInvitationInTransaction` (`packages/domain/src/server/tenancy.ts`) sets a pending `business_invitations` row to revoked and audits `team.invitation_revoked`; one already accepted, revoked or missing is 404. Answers 200 `{ data: { id, deleted: true } }`. Other methods get 405 `method_not_allowed` (`Allow: DELETE, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/tenancy.ts`.

**`apps/admin/app/api/v1/team/members/[membership_id]/route.ts`**

Public API (v1) endpoint for changing a team member's role or removing them from the business. The `lobbystack` CLI calls it in `team role` and `team remove`.

- `PATCH /api/v1/team/members/{membership_id}`: Needs `team:manage`. `uuidParam` checks `membership_id`; `readApiBody` reads `{ role }` (business_admin, scheduler or viewer). `updateTeamMemberForApi` (`packages/domain/src/server/publicApi/operations.ts`) takes the team lock, checks a per-business key's creator is still owner or admin (403 `key_owner_inactive`) and loads the active member (404); the same role changes nothing. `updateMemberRoleInTransaction` (`packages/domain/src/server/tenancy.ts`) refuses the last owner (409), updates `business_memberships.role`, revokes the member's `api_keys` unless the new role is business_admin, and audits `team.member_updated`. Answers 200 `{ data }` with the member.
- `DELETE /api/v1/team/members/{membership_id}`: Needs `team:manage`, with the same lock and creator check. `removeTeamMemberForApi` calls `removeMemberInTransaction`, which refuses a missing member (404) or the last owner (409), revokes pending invitations the member sent or received and their `api_keys`, audits `team.member_removed` and sets the membership to removed. Answers 200 `{ data: { id, deleted: true } }`. GET, POST and PUT get 405 `method_not_allowed` (`Allow: PATCH, DELETE, OPTIONS`), without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/tenancy.ts`.

**`apps/admin/app/api/v1/team/claim-link/route.ts`**

Public API (v1) endpoint that hands a business over to its owner: an owner invitation whose acceptance also takes the sending account off the team. Partners and operators use it after setting a business up, as `lobbystack team transfer-owner` and `lobbystack onboard` do.

- `POST /api/v1/team/claim-link`: Needs `team:manage`; `Idempotency-Key` required. Reads `{ email }` and resolves the acting account (403 `key_owner_inactive` if a per-business key's creator lost owner or admin). `createClaimLinkForApi` (`packages/domain/src/server/publicApi/operations.ts`) checks the address (400) and that the acting account owns the business (409), counts the account's invitations (20 an hour, then 429), then under the team lock revokes any pending claim link and inserts a `business_owner` invitation with `transfers_ownership` through `insertInvitationInTransaction` (`packages/domain/src/server/tenancy.ts`), which audits `team.claim_link_created` and queues `email.send`. Answers 201 `{ data: { invitation, url } }`. Other methods get 405, without a key check.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/tenancy.ts`.

### Website chat

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/widget-keys` | `listWidgetKeys` | List widget keys | `business:read` | | `apps/admin/app/api/v1/widget-keys/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/widget-keys` | `createWidgetKey` | Add the chat widget to a website | `business:write` | `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/widget-keys/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/widget-keys/{widget_key_id}` | `updateWidgetKey` | Update a widget key | `business:write` | | `apps/admin/app/api/v1/widget-keys/[widget_key_id]/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/widget-keys/route.ts`**

Public API (v1) endpoint for website chat widget keys: list them with their script tags and create new ones. The `lobbystack` CLI uses it in `widget list` and `widget create`.

- `GET /api/v1/widget-keys`: Needs `business:read`. `listWidgetKeysForApi` (`packages/domain/src/server/publicApi/operations.ts`) reads the business's `widget_keys` rows, newest first, and `serializeWidgetKey` (`packages/domain/src/server/publicApi/resources.ts`) fills in default config values, the key (null once revoked) and an embed snippet served from the origin of `APP_BASE_URL`, or the request's. Answers 200 `{ data, next_cursor: null, has_more: false }`.
- `POST /api/v1/widget-keys`: Needs `business:write`; `Idempotency-Key` optional. `isWidgetKeyIssuanceEnabled` answers 403 `forbidden` unless `WIDGET_KEY_ISSUANCE_ENABLED=true`, since website chat is a restricted capability. `readApiBody` checks `apiWidgetKeyCreateSchema` (label, `allowed_origins`, config). `createWidgetKeyForApi` calls `insertWidgetKeyInTransaction` (`packages/domain/src/server/widgetKeys.ts`), which stores a new `wk_live_` key, its hash and the normalized origins in `widget_keys`, then audits `api.widget_key.created`. Answers 201 `{ data }` with `key` and `embed_snippet`. PUT, PATCH and DELETE get 405 `method_not_allowed`, without a key check. A `receptionist_id` names who answers its chats, through `setWidgetKeyReceptionistInTransaction`: 404 for another business's receptionist, 409 `conflict` for an archived one; without it the key names the default receptionist.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/widgetKeys.ts`, `packages/shared/src/product-capabilities.ts`.

**`apps/admin/app/api/v1/widget-keys/[widget_key_id]/route.ts`**

Public API (v1) endpoint for changing one website chat widget key: its label, allowed origins, configuration, or status (active, disabled, revoked). The `lobbystack` CLI calls it in `widget update`.

- `PATCH /api/v1/widget-keys/{widget_key_id}`: Needs `business:write`. `uuidParam` checks `widget_key_id`; `readApiBody` checks `apiWidgetKeyUpdateSchema`. `updateWidgetKeyForApi` (`packages/domain/src/server/publicApi/operations.ts`) answers 400 for an empty body, locks the business's key (404 when missing) and answers 409 for turning a revoked key back on. It compares label, normalized origins, configuration and status with the stored key and returns it unchanged when nothing differs. Otherwise `updateWidgetKeyInTransaction` updates `widget_keys` and an `api.widget_key.updated` audit row follows. Answers 200 `{ data }`. Other methods get 405 `method_not_allowed` (`Allow: PATCH, OPTIONS`), without a key check. A new `receptionist_id` goes through `setWidgetKeyReceptionistInTransaction`, with the same 404 and 409, and the audit row names it among the fields.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/widgetKeys.ts`.

### Public profile

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/public-profile` | `getPublicProfile` | Get the public profile page | `business:read` | | `apps/admin/app/api/v1/public-profile/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/public-profile` | `updatePublicProfile` | Update or publish the public profile page | `business:write` | | `apps/admin/app/api/v1/public-profile/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/public-profile/route.ts`**

Reads and updates the business's public page at `/profile/<slug>`, including publishing it or taking it down, as Settings > Public profile does. API integrations, the CLI (`lobbystack public-profile get`, `set`, `publish`, `unpublish`, `address`) and `lobbystack onboard` use it.

- `GET /api/v1/public-profile`: Needs `business:read`. `v1.getPublicProfile` calls `getPublicProfileForApi` (`packages/domain/src/server/publicApi/operations.ts`) with the app origin (`APP_BASE_URL` or the request's). `getBusinessPublicProfileSettings` (`packages/domain/src/server/publicProfiles.ts`) reads `business_public_profiles`, or the dashboard's defaults when nothing is saved (the receptionist summary as description, the most recently used active widget key). `serializePublicProfile` adds the page `url` and, on `develop/r3` since fork PR #279, `widget_mode` (`chat` or `talk`). Answers 200 `{ data }`.
- `PATCH /api/v1/public-profile`: Needs `business:write`. Body: `apiPublicProfileUpdateSchema`. `updatePublicProfileForApi` answers 400 for an empty body, takes the save lock and merges the sent fields over the saved settings or the defaults; a saved page that already has those values comes back unchanged. A widget other than the saved one must be active (400). On `develop/r3` since fork PR #279, `widget_mode` (`chat` or `talk`) picks what the page shows; left out, the saved choice stays. `savePublicProfileInTransaction` upserts `business_public_profiles`, sets `published_at` whenever the page becomes published and audits publish changes; an `api.public_profile.updated` audit row lists the fields. Answers 200 `{ data }`. POST, PUT and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicProfiles.ts`, `packages/domain/src/server/publicApi/resources.ts`.

### QR links

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/qr-links` | `listQrLinks` | List QR links | `business:read` | `?receptionist_id=` and `?status=` keep some; all in one page | `apps/admin/app/api/v1/qr-links/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/qr-links` | `createQrLink` | Make a QR link | `business:write` | `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/qr-links/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/qr-links/{qr_link_id}` | `getQrLink` | Get a QR link | `business:read` | `?days=` of scans, 1 to 400, 30 by default | `apps/admin/app/api/v1/qr-links/[qr_link_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/qr-links/{qr_link_id}` | `updateQrLink` | Update a QR link | `business:write` | | `apps/admin/app/api/v1/qr-links/[qr_link_id]/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/qr-links/route.ts`**

Public API (v1) endpoint for the business's QR links (fork PR #129): the short `/q/<code>` addresses that **Settings > QR code** makes for printed signs, each opening one receptionist's page, or since fork PR #325, on `develop/locations`, a web address on another website. The `lobbystack` CLI uses it in `qr-links list` and `qr-links create`.

- `GET /api/v1/qr-links`: Needs `business:read`. `?receptionist_id=` must be a UUID and `?status=` `active` or `paused` (400 otherwise). `listQrLinksForApi` (`packages/domain/src/server/publicApi/qrLinks.ts`) reads every link, newest first, 50 at a time with `listEntryLinksInTransaction` (`packages/domain/src/server/entryLinks.ts`), the QR code page's own, each with the receptionist it names, the one it opens now and its scans, and adds its `url` on the app origin (`APP_BASE_URL` or the request's). Answers 200 `{ data, next_cursor: null, has_more: false }`.
- `POST /api/v1/qr-links`: Needs `business:write`; `Idempotency-Key` optional. `readApiBody` checks `apiQrLinkCreateSchema` (`receptionist_id`, or since fork PR #325 `external_url`, exactly one of them, and `label` up to 80 characters, its whitespace runs made one space). An `external_url` follows the dashboard's rules, with the host names of the app origin and `AUTH_TRUSTED_ORIGINS` and the request's refused; a refused one is a 400 `invalid_request` with the dashboard's message. `createQrLinkForApi` calls `createEntryLinkInTransaction`, which takes the links lock, answers 404 `not_found` for a receptionist that's unknown or archived and 409 `conflict` at the business's 1,000th link, and picks a code no other link uses. An `api.qr_link.created` audit row follows the domain's `entry_link.created`. Answers 201 `{ data }`. PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/entryLinks.ts`.

**`apps/admin/app/api/v1/qr-links/[qr_link_id]/route.ts`**

Public API (v1) endpoint for one QR link. The `lobbystack` CLI uses it in `qr-links get` and `qr-links update`.

- `GET /api/v1/qr-links/{qr_link_id}`: Needs `business:read`. `?days=` must be a whole number from 1 to 400 (400 otherwise). `getQrLinkForApi` answers 404 `not_found` for an unknown link or another business's, and adds its scans per UTC day from `entry_link_daily_scans` (`listEntryLinkScansInTransaction`) over the last 30 days, or the days asked. Answers 200 `{ data }`.
- `PATCH /api/v1/qr-links/{qr_link_id}`: Needs `business:write`. `readApiBody` checks `apiQrLinkUpdateSchema` (`receptionist_id`, `label`, `status`, and since fork PR #325 an external link's `external_url`, never with `receptionist_id`); an empty body answers 400, and so does a field of the other kind of link. Values the link already has change nothing and write no audit row. `updateEntryLinkInTransaction` changes the rest and answers 404 `not_found` for a receptionist that's unknown or archived; the code never changes, so printed signs keep working. An `api.qr_link.updated` audit row lists the fields. Answers 200 `{ data }`. POST, PUT and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/entryLinks.ts`.

### Calendars

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| POST | `https://demo.alloplace.com/api/v1/calendars/google/connect` | `createCalendarConnectLink` | Get a link that connects Google Calendar | `business:write` | Answers 201 | `apps/admin/app/api/v1/calendars/google/connect/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/calendars/microsoft/connect` | `createOutlookCalendarConnectLink` | Get a link that connects Outlook Calendar | `business:write` | Answers 201; 403 `forbidden` without the Microsoft variables | `apps/admin/app/api/v1/calendars/microsoft/connect/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/calendars` | `listCalendarConnections` | List calendar connections | `business:read` | | `apps/admin/app/api/v1/calendars/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/calendars/{connection_id}/calendars` | `listAccountCalendars` | List a connected account's calendars | `business:read` | | `apps/admin/app/api/v1/calendars/[connection_id]/calendars/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/calendars/{connection_id}` | `updateCalendarConnection` | Pick a calendar or a staff member | `business:write` | | `apps/admin/app/api/v1/calendars/[connection_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/calendars/{connection_id}` | `deleteCalendarConnection` | Disconnect a calendar | `business:write` | | `apps/admin/app/api/v1/calendars/[connection_id]/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/calendars/google/connect/route.ts`**

Creates a signed link that starts the Google Calendar consent flow in the dashboard. API integrations and the CLI (`lobbystack calendar connect`) send it to the calendar's owner, because Google needs that person to agree in a browser.

- `POST /api/v1/calendars/google/connect`: Needs `business:write`. `v1.createCalendarConnectLink` answers 403 `forbidden` unless `ENCRYPTION_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` and a signing secret (`BETTER_AUTH_SECRET` or `INTERNAL_SERVICE_SECRET`) are set. `createCalendarConnectLinkForApi` calls `createCalendarConnectLink` (`apps/admin/src/lib/google-calendar-oauth.ts`), which builds `/api/calendar/google/connect` on the app origin with the `businessId` and an HMAC-signed `token` valid for 7 days, and writes an `api.calendar.connect_link_created` audit row. Answers 201 `{ data: { url, expires_at } }`. GET, PUT, PATCH and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `apps/admin/src/lib/google-calendar-oauth.ts`, `packages/domain/src/server/publicApi/operations.ts`.

**`apps/admin/app/api/v1/calendars/route.ts`**

Lists the business's Google Calendar connections, the business's own and its staff's, for API integrations and the CLI (`lobbystack calendar list`), showing which calendar each uses and whether it syncs.

- `GET /api/v1/calendars`: Needs `business:read`. `v1.listCalendarConnections` calls `listCalendarConnectionsForApi` (`packages/domain/src/server/publicApi/operations.ts`), which runs `listCalendarConnectionsInTransaction` (`packages/domain/src/server/calendar.ts`): every `calendar_connections` row that isn't disconnected, oldest first. `serializeCalendarConnection` (`resources.ts`) reports any status other than `connected` or `syncing` as `error`. Answers 200 `{ data, next_cursor: null, has_more: false }`, all in one page. POST, PUT, PATCH and DELETE answer 405 with `Allow: GET, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/calendar.ts`.

**`apps/admin/app/api/v1/calendars/[connection_id]/calendars/route.ts`**

Lists the calendars inside one connected Google account, read live from Google, so API integrations and the CLI (`lobbystack calendar calendars`) can pick a writable `calendar_id` for the connection.

- `GET /api/v1/calendars/{connection_id}/calendars`: Needs `business:read`. `v1.listAccountCalendars` checks `connection_id` with `uuidParam`. `listAccountCalendarsForApi` (`packages/domain/src/server/publicApi/operations.ts`) answers 404 for an unknown connection, then `calendarAccess` answers 403 without `ENCRYPTION_KEY` and the Google OAuth settings. `resolveCalendarAccessToken` (`calendar.ts`) refreshes and re-encrypts a token near expiry in `calendar_connections`, and `googleCalendarProvider` lists the calendars, retrying once with a forced refresh after a 401. A connection Google refuses is 409. Answers 200 `{ data: [{ id, name, primary, writable, selected }], next_cursor: null, has_more: false }`. POST, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/calendar.ts`, `apps/admin/src/lib/google-calendar-provider.ts`.

**`apps/admin/app/api/v1/calendars/[connection_id]/route.ts`**

Changes or removes one Google Calendar connection for API integrations and the CLI (`lobbystack calendar set` and `disconnect`): picks the calendar it uses, assigns it to a staff member or the business, or disconnects it.

- `PATCH /api/v1/calendars/{connection_id}`: Needs `business:write`. `v1.updateCalendarConnection` checks `connection_id` with `uuidParam` and the body with `apiCalendarConnectionUpdateSchema` (`calendar_id`, `staff_id`). `updateCalendarConnectionForApi` answers 400 for an empty body and 404 for an unknown connection. A new `calendar_id` is checked with Google through `calendarAccess`: 403 without Google Calendar setup, 409 when Google refuses the connection, 400 if absent or not writable. `selectCalendarInTransaction` and `assignCalendarStaffInTransaction` (`calendar.ts`) update `calendar_connections` (400 for an inactive staff member) and queue `calendar.reconcileBusiness`; changes are audited. Answers 200 `{ data }`.
- `DELETE /api/v1/calendars/{connection_id}`: Needs `business:write`. `v1.deleteCalendarConnection` checks `connection_id` and calls `deleteCalendarConnectionForApi`, which runs `disconnectCalendarInTransaction` (`packages/domain/src/server/calendar.ts`): it marks the connection `disconnected`, clears its stored tokens and deletes its `calendar_busy_blocks`, then writes an `api.calendar_connection.disconnected` audit row. An unknown or already disconnected connection is 404. Answers 200 `{ data: { id, deleted: true } }`. GET, POST and PUT answer 405 with `Allow: PATCH, DELETE, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/calendar.ts`.

### Notifications

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/notification-preferences` | `getNotificationPreferences` | Get alert settings | `business:read` | | `apps/admin/app/api/v1/notification-preferences/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/notification-preferences` | `updateNotificationPreferences` | Change alert settings | `business:write` | | `apps/admin/app/api/v1/notification-preferences/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/notification-preferences/route.ts`**

Reads and changes the email and text alerts that the key's acting account gets about the business, for API integrations and the CLI (`lobbystack alerts get` and `set`). Each team member has their own settings.

- `GET /api/v1/notification-preferences`: Needs `business:read`. `resolveActingUserId` finds the acting account: a platform key's owner, or a per-business key's creator while business_owner or business_admin (else 403 `key_owner_inactive`). `hasVerifiedPhone` (`apps/admin/src/lib/verified-phone.ts`) reads its phone status from the auth database. `getNotificationPreferencesForApi` (`packages/domain/src/server/publicApi/operations.ts`) runs as that account on the app database role: 409 if it isn't on the team, else it reads `operator_notification_preferences`, showing texts off until they can be sent. Since fork PR #84 the answer has the `call_transcript` event and `call_transcript` (`available`, `unavailable_reason`, `content`), whether the business sends this account the email after each call. Since fork PR #273, on `develop/r3`, its `events` also name `survey_cohort` and `survey_burst`, the two alerts about a survey's responses ([surveys](../features/surveys.md#know-what-the-team-is-told-of-a-cohort)), and `PATCH` changes them like the others. Since fork PR #345, on `develop/sms`, they also name `text_reply_failed`, the alert for a reply the receptionist couldn't send to a text (`aiReplyFailed`). Answers 200 `{ data }`.
- `PATCH /api/v1/notification-preferences`: Needs `business:write`. Body: `apiNotificationPreferencesUpdateSchema`; the acting account is resolved as for GET. `updateNotificationPreferencesForApi` answers 400 for an empty body or a daily summary without `send_time`, and 409 for turning a text on while `sms.available` is false, or for turning on the email after each call while `call_transcript.available` is false and it was off; `events.call_transcript.sms: true` is 400. Unchanged settings come back as they are; otherwise `saveNotificationPreferencesInTransaction` (`packages/domain/src/server/notifications.ts`) upserts the row and an audit row lists the fields. Answers 200 `{ data }`. POST, PUT and DELETE answer 405 with `Allow: GET, PATCH, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/notifications.ts`, `apps/admin/src/lib/verified-phone.ts`.

### Calls and AI debug traces

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/calls` | `listCalls` | List calls | `calls:read` | Query: `limit`, `cursor`, `started_after`, `started_before` | `apps/admin/app/api/v1/calls/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/calls/{call_id}` | `getCall` | Get a call | `calls:read` | | `apps/admin/app/api/v1/calls/[call_id]/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/ai-traces` | `listAiTraces` | List AI debug traces | `calls:read` | Query: `limit`, `cursor`, `call_id`, `conversation_id`. Kept only while the business's `ai_traces_enabled` setting is on. Replies to texts' traces only with `texts:read` too | `apps/admin/app/api/v1/ai-traces/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/ai-traces/{trace_id}` | `getAiTrace` | Get an AI debug trace | `calls:read` | A reply to a text's trace needs `texts:read` too | `apps/admin/app/api/v1/ai-traces/[trace_id]/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/calls/route.ts`**

Lists the receptionist's phone and web calls, newest first, for API integrations and the CLI (`lobbystack calls list`), with each call's outcome, summary, caller and duration.

- `GET /api/v1/calls`: Needs `calls:read`. `v1.listCalls` reads `limit` and `cursor` (`pageQuery`) and the `started_after` and `started_before` timestamps (400 if unparseable). `listCallsForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `listCallResources` (`resources.ts`), which reads `calls` joined to their contact, conversation, conversation session and recording `storage_objects` row, newest start first. `serializeCall` derives `outcome`, `summary` and `recording_available`. Answers 200 `{ data, next_cursor, has_more }`. POST, PUT, PATCH and DELETE answer 405 with `Allow: GET, HEAD, OPTIONS`. `?receptionist_id=` (a UUID, else 400) keeps the calls that receptionist answered, by plain equality on `calls.receptionist_id`, which every call has since migration `0143`; each call shows its `receptionist_id`, as `call.completed` does.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/calls/[call_id]/route.ts`**

Returns one call with its transcript to API integrations and the CLI (`lobbystack calls get`).

- `GET /api/v1/calls/{call_id}`: Needs `calls:read`. `v1.getCall` checks `call_id` with `uuidParam` and calls `getCallForApi` (`packages/domain/src/server/publicApi/operations.ts`). `loadCallDetailResource` (`resources.ts`) loads the call as the list does, then adds its final `transcripts` lines in order, leaving out lines past their expiry, with speakers mapped to `caller`, `receptionist` or `other`. On `develop/r3`, each line adds `language`, the language it was in once translated, and `translation`, its translation into the business's current translation language, or null. A missing call is 404. Answers 200 `{ data }`. POST, PUT, PATCH and DELETE answer 405 with `Allow: GET, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/ai-traces/route.ts`**

Lists the AI debug traces of the business's calls and website chats, newest first: what the receptionist's models were given and did on each turn, to find out why it said something (ADR 0009, fork PR #51).

- `GET /api/v1/ai-traces`: Needs `calls:read`. `v1.listAiTraces` reads `limit` and `cursor`, and `call_id` or `conversation_id` to narrow the list (400 unless a UUID). `listAiTracesForApi` (`packages/domain/src/server/publicApi/operations.ts`) reads the business's `ai_traces` rows. Traces are written only while the business's `ai_traces_enabled` setting is on and expire after the `ai_traces` retention period. Each list item leaves out its input, steps, instructions and snapshot. Since fork PR #363, the traces of replies to texts (`channel` `sms`), whose input holds the customer's texts, are listed only for a key that also has `texts:read` (`includeTexts`, from `credential.scopes`). Answers 200 `{ data, next_cursor, has_more }`. Other methods get 405 `method_not_allowed`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `docs/adr/0009-ai-conversation-traces.md`.

**`apps/admin/app/api/v1/ai-traces/[trace_id]/route.ts`**

Returns one AI debug trace with everything the turn was built from.

- `GET /api/v1/ai-traces/{trace_id}`: Needs `calls:read`. `v1.getAiTrace` checks `trace_id` with `uuidParam` and calls `getAiTraceForApi`, which loads the trace with its input, each model step with its tool calls and results, the instructions and the business snapshot. A missing trace is 404, and since fork PR #363 so is a reply to a text's trace (`channel` `sms`) for a key without `texts:read`. Answers 200 `{ data }`. Other methods get 405 `method_not_allowed`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`.

### Contacts

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/contacts` | `listContacts` | List contacts | `contacts:read` | Query: `limit`, `cursor`, `phone`, `email`, `name` | `apps/admin/app/api/v1/contacts/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/contacts` | `createContact` | Create a contact | `contacts:write` | `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/contacts/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/contacts/{contact_id}` | `getContact` | Get a contact | `contacts:read` | | `apps/admin/app/api/v1/contacts/[contact_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/contacts/{contact_id}` | `updateContact` | Update a contact | `contacts:write` | | `apps/admin/app/api/v1/contacts/[contact_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/contacts/passcodes` | `setContactPasscodes` | Set or remove keypad PINs | `contacts:write` | | `apps/admin/app/api/v1/contacts/passcodes/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/contacts/passcodes/generate` | `generateContactPasscodes` | Generate keypad PINs | `contacts:write` | | `apps/admin/app/api/v1/contacts/passcodes/generate/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/contacts/route.ts`**

Lists and creates the business's contacts for API integrations and the CLI (`lobbystack contacts list` and `add`), with search by phone, email or name.

- `GET /api/v1/contacts`: Needs `contacts:read`. `v1.listContacts` reads `limit` and `cursor` (`pageQuery`), `phone`, `email` and `name` (up to 200 characters, else 400). `listContactsForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `listContactResources` (`resources.ts`): `contacts` left-joined to `contact_passcodes` (never the hash), with an exact phone, a case-insensitive email and a substring name match, newest first. Answers 200 `{ data, next_cursor, has_more }`.
- `POST /api/v1/contacts`: Needs `contacts:write`; honors `Idempotency-Key`. `readApiBody` checks `apiContactCreateSchema` (a phone or an email is required). `createContactForApi` answers 400 for an unknown IANA `timezone` and 409 for a phone number already in use, inserts the `contacts` row, writes an `api.contact.created` audit row and emits `contact.created` through `emitWebhookEventInTransaction` (`webhooks.ts`), which stores a `webhook_events` row and queues a `webhook.deliver` outbox message per subscribed endpoint. Answers 201 `{ data }`. PUT, PATCH and DELETE answer 405 with `Allow: GET, POST, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/resources.ts`, `packages/domain/src/server/publicApi/webhooks.ts`.

**`apps/admin/app/api/v1/contacts/[contact_id]/route.ts`**

Reads and edits one contact for API integrations and the CLI (`lobbystack contacts get` and `update`).

- `GET /api/v1/contacts/{contact_id}`: Needs `contacts:read`. `v1.getContact` checks `contact_id` with `uuidParam` and calls `getContactForApi` (`packages/domain/src/server/publicApi/operations.ts`), which loads the contact with its PIN status (never the hash) through `loadContactResource` (`resources.ts`). A missing contact is 404. Answers 200 `{ data }`.
- `PATCH /api/v1/contacts/{contact_id}`: Needs `contacts:write`. `v1.updateContact` checks `contact_id` and the body with `apiContactUpdateSchema`. `updateContactForApi` answers 400 for an unknown IANA `timezone` or a body with no fields, updates the `contacts` row (404 if missing, 409 if another contact has the phone number) and writes an `api.contact.updated` audit row listing the fields. Answers 200 `{ data }` with the reloaded contact. POST, PUT and DELETE answer 405 with `Allow: GET, PATCH, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/contacts/passcodes/route.ts`**

Sets or removes contacts' keypad PINs in bulk. Callers type the PIN to change appointments by phone when verification needs a passcode. API integrations and the CLI (`lobbystack contacts set-pins`) use it.

- `POST /api/v1/contacts/passcodes`: Needs `contacts:write`; `resolveActingUserId` gives a per-business key whose creator is no longer business_owner or business_admin 403 `key_owner_inactive`. `readApiBody` checks `apiContactPasscodesUpdateSchema` (1 to 100 `{ contact_id, passcode }`, null removes). `setContactPasscodesForApi` answers 400 for repeated or foreign contacts and weak PINs, scrypt-hashes the PINs (`hashContactPasscodes` in `contactPasscodes.ts`), then upserts or deletes `contact_passcodes` rows and audits each contact. It ignores `Idempotency-Key`. Answers 200 `{ data, next_cursor: null, has_more: false }` with the contacts in the order sent. GET, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/contactPasscodes.ts`.

**`apps/admin/app/api/v1/contacts/passcodes/generate/route.ts`**

Gives contacts random keypad PINs and returns each PIN once, since only a hash is stored, for API integrations and the CLI (`lobbystack contacts generate-pins`).

- `POST /api/v1/contacts/passcodes/generate`: Needs `contacts:write`; a per-business key whose creator is no longer business_owner or business_admin gets 403 `key_owner_inactive`. Body: `apiContactPasscodesGenerateSchema` (optional `contact_ids`, `length` 4 to 8). `generateContactPasscodesForApi` takes the named contacts (400 if repeated or unknown) or up to 100 contacts with a phone and no PIN, oldest first, scrypt-hashes random PINs, saves them in `contact_passcodes` (replacing PINs only for named contacts) and audits each. It ignores `Idempotency-Key`. Answers 200 `{ data: { contacts, remaining } }`, each contact with `new_passcode`, marked no-store. GET, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/contactPasscodes.ts`.

### Appointments

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/appointments` | `listAppointments` | List appointments | `appointments:read` | Query: `limit`, `cursor`, `status`, `starts_after`, `starts_before`, `contact_id` | `apps/admin/app/api/v1/appointments/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/availability` | `getAvailability` | List open appointment times | `appointments:read` | Query: `service_id`, `start_date`, `end_date`, `staff_id` | `apps/admin/app/api/v1/availability/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/appointments` | `createAppointment` | Book an appointment | `appointments:write` | `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/appointments/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/appointments/{appointment_id}` | `getAppointment` | Get an appointment | `appointments:read` | | `apps/admin/app/api/v1/appointments/[appointment_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/appointments/{appointment_id}/cancel` | `cancelAppointment` | Cancel an appointment | `appointments:write` | | `apps/admin/app/api/v1/appointments/[appointment_id]/cancel/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/appointments/{appointment_id}/reschedule` | `rescheduleAppointment` | Reschedule an appointment | `appointments:write` | | `apps/admin/app/api/v1/appointments/[appointment_id]/reschedule/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/appointments/route.ts`**

Lists and books appointments for API integrations and the CLI (`lobbystack appointments list` and `book`). Booking follows the receptionist's rules: instant booking mode, an open slot, and the same confirmation texts, calendar sync and webhook events.

- `GET /api/v1/appointments`: Needs a key with `appointments:read`. `v1.listAppointments` (`apps/admin/src/lib/public-api/routes.ts`) reads `limit` and `cursor` (`pageQuery`), `status` (`confirmed` or `cancelled`), `starts_after`, `starts_before` and a UUID `contact_id`; bad values are 400. `listAppointmentsForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `listAppointmentResources` (`resources.ts`), which reads `appointments` joined to their service, staff member and contact, newest booking first. Answers 200 `{ data, next_cursor, has_more }`.
- `POST /api/v1/appointments`: Needs `appointments:write`; honors `Idempotency-Key`. `readApiBody` checks `apiAppointmentCreateSchema`. `createAppointmentForApi` refuses a past `starts_at` or a bad contact or staff member (400) and any booking mode but instant (409 `booking_disabled` or `booking_requires_confirmation`). `bookAppointment` (`packages/domain/src/server/booking.ts`) then finds or creates the contact, inserts `appointments` plus a confirmation (and, over a day ahead, a reminder) in `notifications`, queues calendar sync, realtime and text outbox messages, and emits `appointment.booked`. A taken slot is 409 `slot_unavailable`. Answers 201 `{ data }`. PUT, PATCH and DELETE answer 405 with `Allow: GET, POST, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/booking.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/availability/route.ts`**

Lists open start times for one service over up to seven days, so API integrations and the CLI (`lobbystack appointments availability`) can offer slots before booking.

- `GET /api/v1/availability`: Needs `appointments:read`. `v1.getAvailability` requires a UUID `service_id` and a `start_date`, and takes `end_date` and a UUID `staff_id` (400 otherwise). `getAvailabilityForApi` (`packages/domain/src/server/publicApi/operations.ts`) answers 400 for an inactive service, staff who don't take it, bad dates or a range over 7 days. It builds future 30-minute starts within `business_hours` (`candidateStartTimes`) and checks each with `findAvailability` (`packages/domain/src/server/booking.ts`), six at a time. Answers 200 `{ data: [{ starts_at, ends_at }], next_cursor: null, has_more: false }`. POST, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/booking.ts`, `packages/domain/src/server/receptionistActions.ts`.

**`apps/admin/app/api/v1/appointments/[appointment_id]/route.ts`**

Returns one appointment to API integrations and the CLI (`lobbystack appointments get`), with its service, staff member, contact and calendar sync status.

- `GET /api/v1/appointments/{appointment_id}`: Needs a key with `appointments:read`. `v1.getAppointment` (`apps/admin/src/lib/public-api/routes.ts`) checks `appointment_id` with `uuidParam` (400 if not a UUID) and calls `getAppointmentForApi` (`packages/domain/src/server/publicApi/operations.ts`), which loads the row with `loadAppointmentResource` (`resources.ts`) from `appointments` joined to services, staff and contacts. A missing appointment is 404. Answers 200 `{ data }`. POST, PUT, PATCH and DELETE answer 405 `method_not_allowed` with `Allow: GET, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/appointments/[appointment_id]/cancel/route.ts`**

Cancels an appointment for API integrations and the CLI (`lobbystack appointments cancel`), with the same side effects as a dashboard cancellation: reminders skipped, the customer's cancellation text, calendar removal and a webhook event.

- `POST /api/v1/appointments/{appointment_id}/cancel`: Needs `appointments:write`. `v1.cancelAppointment` checks `appointment_id` with `uuidParam` and calls `cancelAppointmentForApi`, which runs `cancelAppointmentInTransaction` (`packages/domain/src/server/booking.ts`). That closes open cancellation requests in `inbox_items`, sets the appointment to `canceled`, audits, skips pending reminders, queues a cancellation text for a future appointment plus `calendar.syncAppointment` and `realtime.publish` outbox messages, and emits `appointment.cancelled`. An appointment already cancelled comes back unchanged; a missing one is 404. Answers 200 `{ data }`. GET, PUT, PATCH and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/booking.ts`.

**`apps/admin/app/api/v1/appointments/[appointment_id]/reschedule/route.ts`**

Moves an appointment to a new open time, optionally to another staff member, for API integrations and the CLI (`lobbystack appointments reschedule`).

- `POST /api/v1/appointments/{appointment_id}/reschedule`: Needs `appointments:write`. `v1.rescheduleAppointment` checks `appointment_id` with `uuidParam` and the body with `apiAppointmentRescheduleSchema` (`starts_at`, optional `staff_id`). `rescheduleAppointmentForApi` answers 400 for a past time or bad staff, 404 for a missing appointment, and 409 outside instant booking mode, for a cancelled appointment, or for a staff move when either has a connected calendar. `rescheduleAppointmentInTransaction` (`packages/domain/src/server/booking.ts`) rechecks the slot (409 `slot_unavailable`), updates `appointments`, moves the reminder, audits, queues calendar sync and realtime outbox messages and emits `appointment.rescheduled`. Answers 200 `{ data }`. GET, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/booking.ts`.

### Messages

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/messages` | `listMessages` | List messages | `messages:read` | Query: `limit`, `cursor`, `status` | `apps/admin/app/api/v1/messages/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/messages/route.ts`**

Lists the messages the receptionist took for the team, newest first, for API integrations and the CLI (`lobbystack messages list`).

- `GET /api/v1/messages`: Needs `messages:read`. `v1.listMessages` reads `limit` and `cursor` (`pageQuery`) and `status` (`open` or `done`, else 400). `listMessagesForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `listMessageResources` (`resources.ts`), which reads `inbox_items` of kind `voice_message`, newest first. `serializeMessage` takes the caller, callback and urgency fields from the item's metadata and withholds content past its retention date, as the dashboard does. Answers 200 `{ data, next_cursor, has_more }`. POST, PUT, PATCH and DELETE answer 405 with `Allow: GET, HEAD, OPTIONS`. `?receptionist_id=` keeps the messages from that receptionist's calls and chats (`inbox_items.receptionist_id`), and each message shows its `receptionist_id`, as `message.taken` does.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/publicApi/resources.ts`.

### Texts

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/texts/{text_id}` | `getText` | Get a text | `texts:read` | On `develop/sms` since fork PR #351; the text a `text.received` or `text.sent` event carries | `apps/admin/app/api/v1/texts/[text_id]/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/texts/[text_id]/route.ts`**

On `develop/sms` (fork PR #351). Reads one text of the business's conversations, either way, for API integrations that got a text webhook event and the CLI (`lobbystack texts get`) ([read texts](../features/api-cli-integrations.md#read-texts)).

- `GET /api/v1/texts/{text_id}`: Needs `texts:read`. `v1.getText` (`apps/admin/src/lib/public-api/text-routes.ts`) checks `text_id` with `uuidParam` (400) and calls `getTextForApi` (`packages/domain/src/server/publicApi/texts.ts`), which opens the business's worker transaction (`inBusiness`) and calls `loadTextResource` (`textResources.ts`): the `messages` row of channel `sms` with that id, joined to its conversation and, if it still has one, its contact. `sent_by` is `customer` for an inbound text, `receptionist` for one with `ai_generated`, `team` for one with `sent_by_user_id` and `automatic` for the rest; a body past `content_expires_at` reads `[Expired by the retention policy]`. Since fork PR #357, `media` gives the type of each file in the text's `messages.media`, and none past `content_expires_at`. A website chat's message, another business's text and an unknown id answer 404 `not_found`. Answers 200 `{ data }`. POST, PUT, PATCH and DELETE answer 405 with `Allow: GET, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/text-routes.ts`, `packages/domain/src/server/publicApi/texts.ts`, `packages/domain/src/server/publicApi/textResources.ts`, `packages/shared/src/publicApi/textSchemas.ts`.

### Knowledge

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/knowledge` | `listKnowledgeEntries` | List knowledge entries | `knowledge:read` | Query: `limit`, `cursor`, `type` | `apps/admin/app/api/v1/knowledge/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge` | `createKnowledgeEntry` | Add a knowledge entry | `knowledge:write` | `Idempotency-Key` optional; answers 201; `audience` and `receptionist_ids` choose who it's for | `apps/admin/app/api/v1/knowledge/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/knowledge/{entry_id}` | `getKnowledgeEntry` | Get a knowledge entry | `knowledge:read` | | `apps/admin/app/api/v1/knowledge/[entry_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/knowledge/{entry_id}` | `updateKnowledgeEntry` | Update a knowledge entry | `knowledge:write` | | `apps/admin/app/api/v1/knowledge/[entry_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/knowledge/{entry_id}` | `deleteKnowledgeEntry` | Delete a knowledge entry | `knowledge:write` | | `apps/admin/app/api/v1/knowledge/[entry_id]/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/knowledge/sources` | `listKnowledgeSources` | List knowledge sources | `knowledge:read` | Query: `limit`, `cursor`, `type`, `status` | `apps/admin/app/api/v1/knowledge/sources/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/sources` | `createKnowledgeSource` | Add a website | `knowledge:write` | Answers 202; the work finishes in the background | `apps/admin/app/api/v1/knowledge/sources/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/knowledge/sources/{source_id}` | `getKnowledgeSource` | Get a knowledge source | `knowledge:read` | | `apps/admin/app/api/v1/knowledge/sources/[source_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/knowledge/sources/{source_id}` | `updateKnowledgeSource` | Update a knowledge source | `knowledge:write` | `active`, or who it's for | `apps/admin/app/api/v1/knowledge/sources/[source_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/knowledge/sources/{source_id}` | `deleteKnowledgeSource` | Delete a knowledge source | `knowledge:write` | | `apps/admin/app/api/v1/knowledge/sources/[source_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/sources/{source_id}/expand` | `expandKnowledgeSource` | Read the rest of a website | `knowledge:write` | Answers 202; the work finishes in the background | `apps/admin/app/api/v1/knowledge/sources/[source_id]/expand/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/sources/{source_id}/retry` | `retryKnowledgeSource` | Read a source again | `knowledge:write` | Answers 202; the work finishes in the background | `apps/admin/app/api/v1/knowledge/sources/[source_id]/retry/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/uploads` | `createKnowledgeUpload` | Start a file upload | `knowledge:write` | Answers 201 | `apps/admin/app/api/v1/knowledge/uploads/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/uploads/{upload_id}/complete` | `completeKnowledgeUpload` | Finish a file upload | `knowledge:write` | Answers 202; the work finishes in the background | `apps/admin/app/api/v1/knowledge/uploads/[upload_id]/complete/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/sources/{source_id}/cancel` | `cancelKnowledgeSource` | Stop reading a source | `knowledge:write` | | `apps/admin/app/api/v1/knowledge/sources/[source_id]/cancel/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/audience` | `changeKnowledgeAudience` | Change who knowledge is for | `knowledge:write` | Up to 500 entries and sources at once | `apps/admin/app/api/v1/knowledge/audience/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/knowledge/questions` | `listUnansweredQuestions` | List unanswered questions | `knowledge:read` | Query: `limit` (1 to 50), `cursor`, `receptionist_id` | `apps/admin/app/api/v1/knowledge/questions/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/questions/{question_id}/answer` | `answerUnansweredQuestion` | Answer a question | `knowledge:write` | `Idempotency-Key` optional; answers 201 with the new entry | `apps/admin/app/api/v1/knowledge/questions/[question_id]/answer/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/questions/{question_id}/dismiss` | `dismissUnansweredQuestion` | Dismiss a question | `knowledge:write` | | `apps/admin/app/api/v1/knowledge/questions/[question_id]/dismiss/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/knowledge/website-rules` | `listWebsiteRules` | List website rules | `knowledge:read` | All in one page | `apps/admin/app/api/v1/knowledge/website-rules/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/website-rules` | `createWebsiteRule` | Add a website rule | `knowledge:write` | `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/knowledge/website-rules/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/knowledge/website-rules/{rule_id}` | `deleteWebsiteRule` | Delete a website rule | `knowledge:write` | | `apps/admin/app/api/v1/knowledge/website-rules/[rule_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/knowledge/search` | `searchKnowledge` | Search knowledge as the receptionist does | `knowledge:read` | Changes nothing; the search's metrics and `knowledge.search_executed` event carry `source: "api"` | `apps/admin/app/api/v1/knowledge/search/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/starter-knowledge/industries` | `listStarterIndustries` | List the starter knowledge industries | `knowledge:read` | All in one page; 403 where the deployment doesn't offer starter knowledge, as for the rows below | `apps/admin/app/api/v1/starter-knowledge/industries/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/starter-knowledge` | `getStarterKnowledge` | Get the starter knowledge | `knowledge:read` | | `apps/admin/app/api/v1/starter-knowledge/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/starter-knowledge` | `applyStarterKnowledge` | Add an industry's starter knowledge | `knowledge:write` | Answers 202; the worker adds it in the background | `apps/admin/app/api/v1/starter-knowledge/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/starter-knowledge` | `removeStarterKnowledge` | Remove the starter knowledge | `knowledge:write` | 404 without starter knowledge | `apps/admin/app/api/v1/starter-knowledge/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/knowledge/route.ts`**

Lists and adds knowledge entries, the text entries and FAQs the receptionist answers from, for API integrations, the CLI (`lobbystack knowledge list`, `add-text`, `add-faq`) and `lobbystack onboard`.

- `GET /api/v1/knowledge`: Needs `knowledge:read`. `v1.listKnowledgeEntries` reads `limit` and `cursor` (`pageQuery`) and `type` (`text` or `faq`, else 400). `listKnowledgeEntriesForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `listKnowledgeEntryResources` (`resources.ts`), which reads `knowledge_snippets` newest first; a snippet tagged `faq` is shown as an FAQ. Each entry's `audience` comes from its row and, for one chosen for some receptionists (fork PR #129), `receptionist_ids` from `knowledge_snippet_receptionists`, read once for the page. Answers 200 `{ data, next_cursor, has_more }`.
- `POST /api/v1/knowledge`: Needs `knowledge:write`; honors `Idempotency-Key`. `readApiBody` checks `apiKnowledgeEntryCreateSchema`: `type` `text` with `title` and `content`, or `faq` with `question` and `answer`. `createKnowledgeEntryForApi` calls `createKnowledgeSnippetInTransaction` (`packages/domain/src/server/knowledge.ts`), which inserts the `knowledge_snippets` row (an FAQ gets the `faq` tag) and queues `snapshot.refresh`, `business.generateSummary` and `business.extractHours` outbox messages. With `audience` `chosen` and `receptionist_ids` (400 for one without the other, or `receptionist_ids` with `everyone`), `setKnowledgeArticleAudienceInTransaction` (`packages/domain/src/server/knowledgeAudience.ts`) links it to them in the same transaction: 404 for an unknown receptionist and 409 for an archived one, either of which leaves no entry. Then it writes an `api.knowledge.created` audit row. Answers 201 `{ data }`. PUT, PATCH and DELETE answer 405 with `Allow: GET, POST, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledge.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/knowledge/[entry_id]/route.ts`**

Reads, edits and deletes one knowledge entry for API integrations and the CLI (`lobbystack knowledge get`, `update`, `remove`); `lobbystack onboard` also updates entries through it.

- `GET /api/v1/knowledge/{entry_id}`: Needs `knowledge:read`. `v1.getKnowledgeEntry` checks `entry_id` with `uuidParam`; `getKnowledgeEntryForApi` (`packages/domain/src/server/publicApi/operations.ts`) loads the `knowledge_snippets` row (404 if missing). Answers 200 `{ data }`.
- `PATCH /api/v1/knowledge/{entry_id}`: Needs `knowledge:write`. Body: `apiKnowledgeEntryUpdateSchema` (`title`, `content`, `tags`, `priority`, `active`, and `audience` with `receptionist_ids`). `updateKnowledgeEntryForApi` answers 400 for an empty body, locks the row (404 if missing) and keeps an FAQ's `faq` tag. Unchanged values, and the audience it already has, return the entry as it is; otherwise `updateKnowledgeSnippetInTransaction` (`knowledge.ts`) updates it and queues `snapshot.refresh`, `business.generateSummary` and `business.extractHours`, `setKnowledgeArticleAudienceInTransaction` changes who it's for, and an `api.knowledge.updated` audit row lists the fields. Answers 200 `{ data }`.
- `DELETE /api/v1/knowledge/{entry_id}`: Needs `knowledge:write`. `v1.deleteKnowledgeEntry` checks `entry_id`; `deleteKnowledgeEntryForApi` calls `deleteKnowledgeSnippetInTransaction` (`packages/domain/src/server/knowledge.ts`), which deletes the `knowledge_snippets` row and queues the same snapshot, summary and hours refreshes, then writes an `api.knowledge.deleted` audit row. A missing entry is 404. Answers 200 `{ data: { id, deleted: true } }`. POST and PUT answer 405 with `Allow: GET, PATCH, DELETE, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledge.ts`.

**`apps/admin/app/api/v1/knowledge/sources/route.ts`**

Lists knowledge sources (websites, the pages their crawls read, and uploaded files) and adds a website to crawl, for API integrations, the CLI (`lobbystack knowledge sources` and `add-website`) and `lobbystack onboard`.

- `GET /api/v1/knowledge/sources`: Needs `knowledge:read`. `v1.listKnowledgeSources` reads `limit` and `cursor` (`pageQuery`), `type` (`website`, `page`, `file`) and `status` (`pending`, `processing`, `indexed`, `error`, `cancelled`); other values are 400. `listKnowledgeSourcesForApi` calls `listKnowledgeSourceResources` (`packages/domain/src/server/publicApi/resources.ts`), which reads `knowledge_documents` left-joined to `website_ingestion_jobs` (a website has a crawl job, a page has none), newest first, with each one's `audience` and, for those chosen for some receptionists, `receptionist_ids` from `knowledge_document_receptionists`. Answers 200 `{ data, next_cursor, has_more }`.
- `POST /api/v1/knowledge/sources`: Needs `knowledge:write`. Body: `apiKnowledgeSourceCreateSchema` (`type` `website`, `url`). `createKnowledgeSourceForApi` normalizes the URL (400 if invalid). A page an earlier crawl read is 409. An existing website comes back as it is, re-queued at its page limit if its last crawl failed or was cancelled. Otherwise `createKnowledgeDocumentInTransaction` (`packages/domain/src/server/knowledge.ts`) inserts `knowledge_documents` and a 10-page `website_ingestion_jobs` row, sets the business website during onboarding's website step, and queues `knowledge.crawlWebsite`. Answers 202 `{ data }`. PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledge.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/knowledge/sources/[source_id]/route.ts`**

Reads, turns off or on, changes who it's for and deletes one knowledge source for API integrations and the CLI (`lobbystack knowledge source`, `source-update`, `source-remove`); the CLI's `--wait` polling and `lobbystack onboard` read it too.

- `GET /api/v1/knowledge/sources/{source_id}`: Needs `knowledge:read`. `v1.getKnowledgeSource` checks `source_id` with `uuidParam`; `getKnowledgeSourceForApi` (`packages/domain/src/server/publicApi/operations.ts`) loads it with `loadKnowledgeSourceResource` (`resources.ts`) from `knowledge_documents` and its crawl job (404 if missing). Answers 200 `{ data }`.
- `PATCH /api/v1/knowledge/sources/{source_id}`: Needs `knowledge:write`. Body: `apiKnowledgeSourceUpdateSchema` (`active`, and `audience` with `receptionist_ids`); an empty body is 400. `updateKnowledgeSourceForApi` locks the `knowledge_documents` row (404 if missing). When `active` changes, `setKnowledgeDocumentActiveInTransaction` (`knowledge.ts`) updates it and queues `snapshot.refresh`, `business.generateSummary` and `business.extractHours`. When who it's for changes, `setKnowledgeArticleAudienceInTransaction` (`knowledgeAudience.ts`) replaces its links, with the entry's 404 and 409; the same receptionists change nothing, whether someone chose them or a website rule did, so sending back what `GET` shows is safe; `POST /knowledge/audience` with `replace` makes a rule's choice someone's own. An `api.knowledge_source.updated` audit row lists the fields; current values change nothing. Answers 200 `{ data }`.
- `DELETE /api/v1/knowledge/sources/{source_id}`: Needs `knowledge:write`. `v1.deleteKnowledgeSource` checks `source_id`; `deleteKnowledgeSourceForApi` calls `deleteKnowledgeDocumentInTransaction` (`packages/domain/src/server/knowledge.ts`), which deletes the source's `knowledge_chunks` and its `knowledge_documents` row and queues the snapshot, summary and hours refreshes, then writes an `api.knowledge_source.deleted` audit row. A missing source is 404. Answers 200 `{ data: { id, deleted: true } }`. POST and PUT answer 405 with `Allow: GET, PATCH, DELETE, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledge.ts`, `packages/domain/src/server/publicApi/resources.ts`.

**`apps/admin/app/api/v1/knowledge/sources/[source_id]/expand/route.ts`**

Crawls the rest of a website whose first crawl read only a sample, for API integrations, the CLI (`lobbystack knowledge expand`) and `lobbystack onboard`.

- `POST /api/v1/knowledge/sources/{source_id}/expand`: Needs `knowledge:write`. `v1.expandKnowledgeSource` checks `source_id` with `uuidParam`. `expandKnowledgeSourceForApi` goes through `changeKnowledgeSource` (`packages/domain/src/server/publicApi/operations.ts`): 404 for a missing source, 400 for a page. `expandWebsiteCrawlInTransaction` (`knowledge.ts`) refuses a file (400), sets the document back to `processing`, resets its `website_ingestion_jobs` row to the full 50-page limit and queues `knowledge.crawlWebsite`. An `api.knowledge_source.expanded` audit row is written. Answers 202 `{ data }`. GET, PUT, PATCH and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledge.ts`.

**`apps/admin/app/api/v1/knowledge/sources/[source_id]/retry/route.ts`**

Reads a website or file source again at the page limit it last used, for example after a failure, for API integrations, the CLI (`lobbystack knowledge retry`) and `lobbystack onboard`.

- `POST /api/v1/knowledge/sources/{source_id}/retry`: Needs `knowledge:write`. `v1.retryKnowledgeSource` checks `source_id` with `uuidParam`. `retryKnowledgeSourceForApi` goes through `changeKnowledgeSource` (`packages/domain/src/server/publicApi/operations.ts`): 404 for a missing source, 400 for a page, 409 while it is `processing`. `retryKnowledgeDocumentInTransaction` (`knowledge.ts`) resets the document's status and error, re-queues a website's `website_ingestion_jobs` row at its last page limit, and queues `knowledge.crawlWebsite`, or `knowledge.extractDocument` for a file. An `api.knowledge_source.retried` audit row is written. Answers 202 `{ data }`. GET, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledge.ts`.

**`apps/admin/app/api/v1/knowledge/uploads/route.ts`**

First step of a document upload: reserves a storage object and returns a signed URL to PUT the file to. API integrations, the CLI (`lobbystack knowledge upload`) and `lobbystack onboard` use it.

- `POST /api/v1/knowledge/uploads`: Needs `knowledge:write`. Body: `apiKnowledgeUploadCreateSchema` (`file_name`, an allowed `content_type`, `length` up to 25 MB, base64 `checksum_sha256`). `createKnowledgeUploadForApi` names the object with `planUpload`, inserts a `pending` `storage_objects` row that expires after a day (`insertPendingUploadInTransaction` in `packages/domain/src/server/storage.ts`) and audits it, then asks the storage backend from `getStorageProvider` (local or S3) for a signed upload URL. Answers 201 `{ data: { upload_id, upload_url, upload_headers, expires_at } }`. GET, PUT, PATCH and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/storage.ts`, `apps/admin/src/lib/storage.ts`.

**`apps/admin/app/api/v1/knowledge/uploads/[upload_id]/complete/route.ts`**

Second step of a document upload: checks the stored file and turns it into a file knowledge source queued for reading. API integrations, the CLI (`lobbystack knowledge upload`) and `lobbystack onboard` use it.

- `POST /api/v1/knowledge/uploads/{upload_id}/complete`: Needs `knowledge:write`. `v1.completeKnowledgeUpload` checks `upload_id` with `uuidParam` and the body with `apiKnowledgeUploadCompleteSchema` (`title`, `tags`, and `audience` with `receptionist_ids`; `{}` for none). `completeKnowledgeUploadForApi` reads the `storage_objects` row (404 if missing or expired; a completed upload returns its source) and calls the storage backend's `headObject`: 409 if the file hasn't arrived, 400 if size, type or checksum differ. `completeUploadInTransaction` (`storage.ts`) answers 409 `plan_limit_reached` for a full plan, marks the object `ready`, inserts `knowledge_documents` and queues `knowledge.extractDocument`; with `audience` `chosen`, `setKnowledgeArticleAudienceInTransaction` makes the file for the receptionists named in the same transaction, as the dashboard's upload does. Answers 202 `{ data }`. GET, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/storage.ts`, `apps/admin/src/lib/storage.ts`.

**`apps/admin/app/api/v1/knowledge/sources/[source_id]/cancel/route.ts`**

Stops a website crawl or file read that is still processing, for API integrations and the CLI (`lobbystack knowledge cancel`).

- `POST /api/v1/knowledge/sources/{source_id}/cancel`: Needs `knowledge:write`. `v1.cancelKnowledgeSource` checks `source_id` with `uuidParam`. `cancelKnowledgeSourceForApi` goes through `changeKnowledgeSource` (`packages/domain/src/server/publicApi/operations.ts`): 404 for a missing source, 400 for a page. `cancelKnowledgeDocumentInTransaction` (`knowledge.ts`) sets a `processing` document to `cancelled` and marks its `website_ingestion_jobs` row cancelled; any other status is 409. An `api.knowledge_source.cancelled` audit row is written. Answers 200 `{ data }` with the source. GET, PUT, PATCH and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledge.ts`.

**`apps/admin/app/api/v1/knowledge/search/route.ts`**

Runs the receptionist's knowledge search for a query and returns every stage as JSON, to see why the receptionist answered as it did and to measure a change to how documents are read. API integrations and the CLI (`lobbystack knowledge search "<query>"`, with `--json` for the whole answer) use it.

- `POST /api/v1/knowledge/search`: Needs `knowledge:read`. `readApiBody` checks `apiKnowledgeSearchSchema`: `query`, trimmed, 1 to 2,000 characters, and an optional `receptionist_id`, which `getCachedReceptionistSnapshot` and `traceKnowledgeSearch` search as, a paused, archived or unknown one falling back to the default; the answer's `receptionist_id` names the one it ran as. The handler loads `knowledgeCallAnswer` from `@lobbystack/agent-core` with a dynamic import, so no other v1 route loads the AI SDK. `searchKnowledgeForApi` (`packages/domain/src/server/publicApi/knowledgeSearch.ts`) loads the default receptionist's view of the snapshot a new call or chat uses (`getCachedReceptionistSnapshot`, since fork PR #129) and calls `traceKnowledgeSearch` (`packages/domain/src/server/knowledge.ts`), which runs `runKnowledgeSearch`, the code behind the receptionist's `searchKnowledgeEvidence`, as the worker with the request's worker context: the same database role, Redis snapshot cache and embedding model a website chat's search uses. After the search it reads the keyword search's two `ts_rank_cd` values, the semantic search's cosine distances and the counts of indexed sources and chunks the default receptionist may use, read with the search's own receptionist filter, each with a 2-second statement timeout and `null` when the read fails, so `duration_ms` is the search's own. `knowledgeToolResult` (`packages/domain/src/receptionistKnowledge.ts`) adds the snapshot's matching text entries and FAQs exactly as the `searchKnowledge` tool does, and `knowledgeCallAnswer` (`packages/agent-core/src/live/directAnswer.ts`) gives what a phone call's voice model hears. Answers 200 `{ data }` with `evidence`, `receptionist_result`, `call_answer`, `snapshot` and `trace`; a failed stage is a code such as `embedding_timeout`, never the provider's or the database's message. GET, PUT, PATCH and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/knowledgeSearch.ts`, `packages/domain/src/server/knowledge.ts`, `packages/domain/src/receptionistKnowledge.ts`, `packages/agent-core/src/live/directAnswer.ts`, `packages/cli/src/commands.ts`.

**`apps/admin/app/api/v1/knowledge/audience/route.ts`**

Changes who many entries and sources are for at once (fork PR #129), as the Knowledge page's selection does. The CLI uses it in `lobbystack knowledge audience`.

- `POST /api/v1/knowledge/audience`: Needs `knowledge:write`. `readApiBody` checks `apiKnowledgeAudienceChangeSchema`: `entry_ids` and `source_ids`, at least one and up to 500 together, `audience`, and with `chosen` the `receptionist_ids` and a `mode` of `replace` (the default), `add` or `remove`; `mode` or `receptionist_ids` with `everyone` is 400. `changeKnowledgeAudienceForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `changeKnowledgeAudienceInTransaction` (`packages/domain/src/server/knowledgeAudience.ts`), the Knowledge page's own: 404 for an unknown receptionist and 409 for an archived one, except to remove it. It locks the business's articles named, skipping the rest, applies the change, writes one `knowledge.audience_changed` audit row and queues `snapshot.refresh` and the summary and hours refreshes; an `api.knowledge.audience_changed` audit row follows. Answers 200 `{ data: { entries, sources } }`, the counts it covered. GET, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledgeAudience.ts`.

**`apps/admin/app/api/v1/knowledge/questions/route.ts`**

Lists the questions the receptionist found nothing to answer from that are still open (fork PR #105, with who heard each since fork PR #129), as the Questions page does. The CLI uses it in `lobbystack knowledge questions`.

- `GET /api/v1/knowledge/questions`: Needs `knowledge:read`. `pageQuery` reads `limit` (1 to 50 here, 25 by default) and `cursor`, and `?receptionist_id=` must be a UUID (400 otherwise). `listUnansweredQuestionsForApi` (`packages/domain/src/server/publicApi/operations.ts`) calls `listOpenUnansweredQuestionsInTransaction` (`packages/domain/src/server/unansweredQuestions.ts`), the Questions page's query: open `unanswered_questions`, most asked first, then the latest, each with who heard it from `unanswered_question_receptionists`, and the count of those open. The order moves as questions are asked, so the cursor holds where the next page starts, and `has_more` compares it with the count. A bad cursor is 400. Answers 200 `{ data, next_cursor, has_more }`. POST, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/unansweredQuestions.ts`.

**`apps/admin/app/api/v1/knowledge/questions/[question_id]/answer/route.ts`**

Answers an open question, as the Questions page's **Answer** does. The CLI uses it in `lobbystack knowledge answer`.

- `POST /api/v1/knowledge/questions/{question_id}/answer`: Needs `knowledge:write`; `Idempotency-Key` optional. `uuidParam` checks `question_id`, and `readApiBody` checks `apiUnansweredQuestionAnswerSchema`: `answer`, trimmed, up to 5,000 characters, and `audience` `everyone` (the default), `asked` or `chosen` with `receptionist_ids`; `receptionist_ids` without `chosen` is 400. `answerUnansweredQuestionInTransaction` (`packages/domain/src/server/unansweredQuestions.ts`) locks the question (404 if the business has no such question, 409 once it's answered or dismissed), saves the answer as a text entry titled with the question, with the audience asked for (`asked` is the receptionists that heard it and aren't archived; none left is 409), and marks the question answered, resolved by the key's person. An `api.unanswered_question.answered` audit row follows. Answers 201 `{ data }` with the new knowledge entry. GET, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/unansweredQuestions.ts`.

**`apps/admin/app/api/v1/knowledge/questions/[question_id]/dismiss/route.ts`**

Takes an open question off the list without an answer, as the Questions page's **Dismiss** does. The CLI uses it in `lobbystack knowledge dismiss`.

- `POST /api/v1/knowledge/questions/{question_id}/dismiss`: Needs `knowledge:write`. `dismissUnansweredQuestionInTransaction` locks the question (404 if missing, 409 once it's answered or dismissed) and marks it dismissed, so asked again it counts on its dismissed row and stays off the list. An `api.unanswered_question.dismissed` audit row follows. Answers 200 `{ data: { id, dismissed: true } }`. GET, PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/unansweredQuestions.ts`.

**`apps/admin/app/api/v1/knowledge/website-rules/route.ts`**

Lists and adds website rules (fork PR #129), each giving a website's pages under a path to one receptionist, as the Knowledge page's **Website rules** do. The CLI uses it in `lobbystack knowledge rules` and `add-rule`.

- `GET /api/v1/knowledge/website-rules`: Needs `knowledge:read`. `listWebsiteRulesForApi` calls `listWebsiteRulesInTransaction` (`packages/domain/src/server/knowledgeAudience.ts`): `knowledge_website_rules` joined to its website's address, by site and path, each with the pages its links cover. Answers 200 `{ data, next_cursor: null, has_more: false }`.
- `POST /api/v1/knowledge/website-rules`: Needs `knowledge:write`; `Idempotency-Key` optional. `readApiBody` checks `apiWebsiteRuleCreateSchema` (`source_id`, `path_prefix`, `receptionist_id`). `normalizeWebsiteRulePath` (`@lobbystack/shared`) turns the path, or an address on the site, into an encoded path with a slash at each end, up to 300 characters (400 otherwise). `createWebsiteRuleInTransaction` answers 404 for a source or receptionist the business doesn't have, 400 for a source that isn't a website with a crawl job, and 409 for a rule the site already has or an archived receptionist, then gives the rule the pages already read and audits `website_rule.created`; an `api.website_rule.created` audit row follows. Answers 201 `{ data }`. PUT, PATCH and DELETE answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledgeAudience.ts`.

**`apps/admin/app/api/v1/knowledge/website-rules/[rule_id]/route.ts`**

Deletes one website rule. The CLI uses it in `lobbystack knowledge remove-rule`.

- `DELETE /api/v1/knowledge/website-rules/{rule_id}`: Needs `knowledge:write`. `v1.deleteWebsiteRule` checks `rule_id` with `uuidParam`; `deleteWebsiteRuleForApi` calls `deleteWebsiteRuleInTransaction` (`packages/domain/src/server/knowledgeAudience.ts`), which deletes the rule and its links, lets the receptionist's other rules cover those pages again, and puts a page left chosen for nobody back to everyone. A missing rule is 404. An `api.website_rule.deleted` audit row follows the domain's `website_rule.deleted`. Answers 200 `{ data: { id, deleted: true } }`. GET, POST, PUT and PATCH answer 405.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/operations.ts`, `packages/domain/src/server/knowledgeAudience.ts`.

**`apps/admin/app/api/v1/starter-knowledge/industries/route.ts`**

The industries onboarding offers, for `lobbystack starter industries` (fork PR #265, on `develop/r3`).

- `GET /api/v1/starter-knowledge/industries`: Needs `knowledge:read`. `requireStarterKnowledge` answers 403 `forbidden` where `STARTER_KNOWLEDGE_ENABLED` is off, as every starter knowledge handler does first. `listStarterIndustriesForApi` (`packages/domain/src/server/publicApi/starterKnowledgeApi.ts`) maps the industries the deployment offers (`listOfferedStarterIndustries`), from the catalog in `packages/starter-knowledge`: key, English name, every name, the line on what it covers in English (`summary`) and in every interface language (`summaries`), group, version and languages, all in one page.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/starterKnowledgeApi.ts`, `packages/domain/src/server/starterKnowledgeOffer.ts`, `packages/starter-knowledge/src/catalog.ts`.

**`apps/admin/app/api/v1/starter-knowledge/route.ts`**

The business's industry starter knowledge, for `lobbystack starter status`, `apply` and `remove`, and the manifest's `starter:` in `lobbystack onboard` ([starter knowledge](../features/starter-knowledge.md#use-it-from-the-api-and-the-cli)).

- `GET /api/v1/starter-knowledge`: Needs `knowledge:read`. `getStarterKnowledgeForApi` reads the view the Knowledge page reads and names each item by its API kind: `file`, `entry`, `rule` or `service`.
- `POST /api/v1/starter-knowledge`: Needs `knowledge:write`. `readApiBody` checks `apiStarterKnowledgeApplySchema` (`industry`). An industry not on offer is 400 `invalid_request`: one no template has, or one the deployment leaves out, unless the business already has it. `applyStarterKnowledgeForApi` calls `requestStarterKnowledgeInTransaction` with origin `api` and the person a platform key or OAuth grant acts for, and audits `api.starter_knowledge.applied` when it queued a load. Answers 202 with the state.
- `DELETE /api/v1/starter-knowledge`: Needs `knowledge:write`. `removeStarterKnowledgeForApi` removes it as the dashboard does and audits `api.starter_knowledge.removed`; 404 without starter knowledge.

Related files: `apps/admin/src/lib/public-api/routes.ts`, `packages/domain/src/server/publicApi/starterKnowledgeApi.ts`, `packages/domain/src/server/starterKnowledge.ts`, `packages/shared/src/publicApi/starterKnowledgeSchemas.ts`.

### Surveys

On `develop/r3` since fork PR #273. Four operations read surveys and the responses to them under `surveys:read` ([surveys](../features/surveys.md#read-surveys-through-the-api)), and eight add a survey and change it under `surveys:write` ([surveys](../features/surveys.md#change-a-survey-through-the-api)). The handlers are in `apps/admin/src/lib/public-api/survey-routes.ts`, which `routes.ts` includes in `v1`.

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/surveys` | `listSurveys` | List surveys | `surveys:read` | Query: `archived`; all in one page | `apps/admin/app/api/v1/surveys/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/surveys` | `createSurvey` | Add a survey | `surveys:write` | As a draft, from `draft` when it is sent; `Idempotency-Key` optional; answers 201 | `apps/admin/app/api/v1/surveys/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/surveys/{survey_id}` | `getSurvey` | Get a survey | `surveys:read` | With its draft and what conversations ask now | `apps/admin/app/api/v1/surveys/[survey_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/surveys/{survey_id}` | `updateSurvey` | Update a survey | `surveys:write` | Its name, repeat window, draft with `draft_revision`, or receptionists | `apps/admin/app/api/v1/surveys/[survey_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/surveys/{survey_id}` | `deleteSurvey` | Delete a survey | `surveys:write` | Only one that was never published | `apps/admin/app/api/v1/surveys/[survey_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/surveys/{survey_id}/publish` | `publishSurvey` | Publish a survey's draft | `surveys:write` | Body: `draft_revision`; a 409 lists what the draft lacks | `apps/admin/app/api/v1/surveys/[survey_id]/publish/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/surveys/{survey_id}/pause` | `pauseSurvey` | Pause a survey | `surveys:write` |  | `apps/admin/app/api/v1/surveys/[survey_id]/pause/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/surveys/{survey_id}/resume` | `resumeSurvey` | Resume a survey | `surveys:write` |  | `apps/admin/app/api/v1/surveys/[survey_id]/resume/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/surveys/{survey_id}/archive` | `archiveSurvey` | Archive a survey | `surveys:write` |  | `apps/admin/app/api/v1/surveys/[survey_id]/archive/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/surveys/{survey_id}/restore` | `restoreSurvey` | Restore a survey | `surveys:write` |  | `apps/admin/app/api/v1/surveys/[survey_id]/restore/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/surveys/{survey_id}/responses` | `listSurveyResponses` | List a survey's responses | `surveys:read` | Query: `limit`, `cursor`, `start_date`, `end_date`, `channel`, `receptionist_id`, `qr_link_id`, `language`, `cohort_id`, `include_tests`, `include_repeats` | `apps/admin/app/api/v1/surveys/[survey_id]/responses/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/surveys/{survey_id}/responses/{response_id}` | `getSurveyResponse` | Get a survey response | `surveys:read` | A test conversation or a repeat included | `apps/admin/app/api/v1/surveys/[survey_id]/responses/[response_id]/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/surveys/route.ts`**

Lists a business's surveys and adds one, for API integrations and the CLI (`lobbystack surveys list` and `surveys add`).

- `GET /api/v1/surveys`: Needs `surveys:read`. `v1.listSurveys` reads `archived` with `readSurveysApiQuery` (`true` or `false`, else 400). `listSurveysForApi` (`packages/domain/src/server/publicApi/surveys.ts`) calls `listSurveysInTransaction` (`packages/domain/src/server/surveys/surveys.ts`), which the dashboard's **Surveys** page reads with: the surveys that aren't archived, newest first, or with `archived=true` the 200 archived most recently. A business keeps at most 50 surveys in use, so the list is never cut. `serializeSurvey` (`surveyResources.ts` beside it, which writes a survey and a response out in the API's shape) gives each without its questions: its status, how many questions its draft has, the published version conversations run, whether the draft differs from it, its receptionists' ids and its `repeat_days`. Answers 200 `{ data, next_cursor: null, has_more: false }`.
- `POST /api/v1/surveys`: Needs `surveys:write`; `Idempotency-Key` optional. `readApiBody` checks `apiSurveyCreateSchema` (`packages/shared/src/publicApi/surveySchemas.ts`): `name`, up to 80 characters, and `draft`, a whole definition in the names `GET /api/v1/surveys/{survey_id}` gives one. The schema is strict about a draft's fields and their types and checks none of its limits, so a field it doesn't know or a value of the wrong type is a 400 that names where it is. `createSurveyForApi` (`publicApi/surveys.ts`) writes the draft into the editor's names with `surveyDraftBody` (`surveyResources.ts`), reads it with `readSurveyCreateInput`, the dashboard's reader, which answers 400 for a draft over 60,000 characters, and calls `createSurveyInTransaction`, the dashboard's own, which takes the business's surveys lock and answers 409 `conflict` once the business keeps 50 surveys in use. An `api.survey.created` audit row follows the dashboard's `survey.created`. Answers 201 with the survey as `GET /api/v1/surveys/{survey_id}` gives it, a draft that nobody is asked. PATCH, PUT and DELETE answer 405 with `Allow: GET, POST, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/survey-routes.ts`, `packages/domain/src/server/publicApi/surveys.ts`, `packages/domain/src/server/publicApi/surveyResources.ts`, `packages/domain/src/server/surveys/surveys.ts`, `packages/shared/src/publicApi/surveySchemas.ts`.

**`apps/admin/app/api/v1/surveys/[survey_id]/route.ts`**

Gives one survey with its questions, changes it and deletes it, for API integrations and the CLI (`lobbystack surveys get`, `surveys update` and `surveys remove`).

- `GET /api/v1/surveys/{survey_id}`: Needs `surveys:read`. `v1.getSurvey` checks `survey_id` with `uuidParam`. `getSurveyForApi` calls `getSurveyInTransaction`, which the survey's editor reads with. `serializeSurveyDetail` adds to the list's fields the survey's `draft`, its `draft_revision`, `draft_issues` (what `validateSurveyDefinition` finds in the draft, each path in the API's names) and `published`, the current version's definition, or null for a survey that was never published. `serializeSurveyDefinition` writes a definition out in snake_case with every field of a question present, null or false where its type has no use for it. Answers 200 `{ data }`, or 404 `not_found` for a survey the business doesn't have.
- `PATCH /api/v1/surveys/{survey_id}`: Needs `surveys:write`. `readApiBody` checks `apiSurveyUpdateSchema`: any of `name`, `repeat_days` (0 to 365), `draft` with `draft_revision`, and `receptionist_ids`. `draft` without `draft_revision`, or the other way round, is a 400. `updateSurveyForApi` answers 400 for a body with no field, reads the rest with `readSurveyPatch` and calls `updateSurveyInTransaction`, the dashboard's own, which holds the survey's row, saves only what differs, and answers 409 for an archived survey, for a draft saved since `draft_revision`, for a receptionist that runs another survey and for the default receptionist, and 404 for a receptionist that is unknown or archived. Saving a draft changes nothing conversations ask. An `api.survey.updated` audit row names the fields that changed, and none is written when nothing did. Answers 200 with the survey.
- `DELETE /api/v1/surveys/{survey_id}`: Needs `surveys:write`. `deleteSurveyForApi` calls `deleteSurveyInTransaction`, which deletes a survey that was never published and answers 409 for a published one, which is archived instead so its responses are kept. An `api.survey.deleted` audit row keeps the survey's name. Answers 200 `{ data: { id, deleted: true } }`, or 404 for a survey the business doesn't have. POST and PUT answer 405 with `Allow: GET, PATCH, DELETE, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/survey-routes.ts`, `packages/domain/src/server/publicApi/surveys.ts`, `packages/domain/src/server/publicApi/surveyResources.ts`, `packages/domain/src/server/surveys/surveys.ts`, `packages/shared/src/publicApi/surveySchemas.ts`.

**`apps/admin/app/api/v1/surveys/[survey_id]/publish/route.ts`**

Publishes a survey's draft as its next version, for API integrations and the CLI (`lobbystack surveys publish`).

- `POST /api/v1/surveys/{survey_id}/publish`: Needs `surveys:write`. `readApiBody` checks `apiSurveyPublishSchema`: `draft_revision`, the revision of the draft to publish. `publishSurveyForApi` calls `publishSurveyInTransaction`, the dashboard's own: it holds the survey's row, saves the draft as the next numbered version, starts a survey on its first publication and leaves a paused one paused, queues a snapshot refresh when the survey runs, and changes nothing when the draft is what conversations already ask. It answers 409 `conflict` for a draft changed since `draft_revision`, for an archived survey and for a survey too long for a call. For a draft that lacks something the 409 lists each issue in `details`, with its `path` in the API's names, its `code` and the code in a sentence (`surveyIssueDetails` in `surveyResources.ts`), as the survey's `draft_issues` have them. The dashboard's own route answers 422 for those two; v1 keeps 422 for a reused `Idempotency-Key`. An `api.survey.published` audit row with the version follows the dashboard's `survey.published`. Answers 200 with the survey. GET, PATCH, PUT and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/survey-routes.ts`, `packages/domain/src/server/publicApi/surveys.ts`, `packages/domain/src/server/publicApi/surveyResources.ts`, `packages/domain/src/server/surveys/surveys.ts`, `packages/shared/src/publicApi/surveySchemas.ts`.

**`apps/admin/app/api/v1/surveys/[survey_id]/pause/route.ts`**, **`resume`**, **`archive`** and **`restore`**

Pause, resume, archive or restore one survey, for API integrations and the CLI (`lobbystack surveys pause`, `resume`, `archive` and `restore`).

- `POST /api/v1/surveys/{survey_id}/<action>`: Needs `surveys:write`, and takes no body. `changeSurveyForApi` calls the dashboard's `setSurveyStatusInTransaction`, `archiveSurveyInTransaction` or `restoreSurveyInTransaction`, each of which returns the survey unchanged when it is already in that state. Pausing and resuming answer 409 `conflict` for a survey that was never published and for an archived one. Archiving takes the survey off its receptionists and keeps its versions and responses. Restoring brings it back paused when it was published and as a draft otherwise, with no receptionists, and answers 409 once the business keeps 50 surveys in use. An `api.survey.paused`, `resumed`, `archived` or `restored` audit row follows the dashboard's own when the survey's status changed. Answers 200 with the survey, or 404 for a survey the business doesn't have. GET, PATCH, PUT and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/survey-routes.ts`, `packages/domain/src/server/publicApi/surveys.ts`, `packages/domain/src/server/surveys/surveys.ts`.

**`apps/admin/app/api/v1/surveys/[survey_id]/responses/route.ts`**

Lists a survey's responses with their answers, for API integrations and the CLI (`lobbystack surveys responses`).

- `GET /api/v1/surveys/{survey_id}/responses`: Needs `surveys:read`. `v1.listSurveyResponses` checks `survey_id`, reads `limit` and `cursor` (`pageQuery`), and reads the filters with `readSurveyResponsesApiFilter`: `start_date` and `end_date` as YYYY-MM-DD, days in the business's time zone, with `end_date` not before `start_date`; `channel` (`voice`, `web_voice` or `web_chat`); `receptionist_id`; `qr_link_id` (a UUID, or `none`); `language` (a code, or `none`); `cohort_id`; and `include_tests` and `include_repeats` as `true` or `false`. The first one that is wrong answers 400 and names itself. `listSurveyResponsesForApi` calls `listSurveyResponsesInTransaction` (`packages/domain/src/server/surveys/surveyResults.ts`), which the results page's list reads with, so the same filters show the same responses: newest first, 25 to a page unless `limit` says 1 to 100, with test conversations and repeats left out unless asked for. `serializeSurveyResponses` (`surveyResources.ts`) gives each response's answers in the order its version asks its questions, each with the question's short name and type from that version, its value and the same as plain text, then the cohorts the response is in with the reason, and `contact` only for a respondent who said yes to the survey's follow-up question. Answers 200 `{ data, next_cursor, has_more }`; 400 for a cursor the list didn't give; 404 `not_found` for a survey the business doesn't have.

Related files: `apps/admin/src/lib/public-api/survey-routes.ts`, `packages/domain/src/server/publicApi/surveys.ts`, `packages/domain/src/server/publicApi/surveyResources.ts`, `packages/domain/src/server/surveys/surveyResults.ts`, `packages/shared/src/publicApi/surveySchemas.ts`.

**`apps/admin/app/api/v1/surveys/[survey_id]/responses/[response_id]/route.ts`**

Gives one response of a survey, for API integrations and the CLI (`lobbystack surveys response`).

- `GET /api/v1/surveys/{survey_id}/responses/{response_id}`: Needs `surveys:read`. `v1.getSurveyResponse` checks both ids with `uuidParam`. `getSurveyResponseForApi` calls `loadSurveyResponseResource`, which asks `listSurveyResponsesInTransaction` for that one response, whatever a list leaves out, so a test conversation and a repeat are given too. The response is serialized as in the list. Answers 200 `{ data }`, or 404 `not_found` for a response the survey doesn't have and for a survey the business doesn't have. The webhook events `survey_response.completed` and `survey_response.cohort_assigned` carry this same resource, which `loadSurveyResponseEventData` in `surveyResources.ts` reads for them ([surveys](../features/surveys.md#send-a-response-to-another-system-when-it-ends)).

Related files: `apps/admin/src/lib/public-api/survey-routes.ts`, `packages/domain/src/server/publicApi/surveys.ts`, `packages/domain/src/server/publicApi/surveyResources.ts`, `packages/domain/src/server/surveys/surveyResults.ts`, `packages/shared/src/publicApi/surveySchemas.ts`.

### Info packages

On `develop/autoresponder`. Four operations read a business's info packages and its package emails under `packages:read`, and one sends a package under `packages:write` ([info packages](../features/info-packages.md#the-api)). The handlers are in `apps/admin/src/lib/public-api/package-routes.ts`, which `routes.ts` includes in `v1`. While `PACKAGES_ENABLED` is off on the admin, each answers 404 `not_found` ("Info packages are off on this deployment.") after the key's own checks, as the dashboard's package pages answer the not-found page.

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/packages` | `listPackages` | List info packages | `packages:read` | Query: `archived`; all in one page | `apps/admin/app/api/v1/packages/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/packages/{package_id}` | `getPackage` | Get an info package | `packages:read` | With its email in each of its languages, its files and links, and what keeps it from being switched on | `apps/admin/app/api/v1/packages/[package_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/packages/{package_id}/send` | `sendPackage` | Email an info package | `packages:write` | Body: `email`, `first_name`, `contact_id`, `call_id`; `Idempotency-Key` optional; answers 202 | `apps/admin/app/api/v1/packages/[package_id]/send/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/package-emails` | `listPackageEmails` | List package emails | `packages:read` | Query: `limit`, `cursor`, `package_id`, `call_id`, `contact_id`, `status` | `apps/admin/app/api/v1/package-emails/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/package-emails/{email_id}` | `getPackageEmail` | Get a package email | `packages:read` | A test or a request included | `apps/admin/app/api/v1/package-emails/[email_id]/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/packages/route.ts`**

Lists a business's info packages, for API integrations and the CLI (`lobbystack packages list`).

- `GET /api/v1/packages`: Needs `packages:read`. `v1.listPackages` reads `archived` with `readInfoPackagesApiQuery` (`true` or `false`, else 400). `listInfoPackagesForApi` (`packages/domain/src/server/publicApi/packages.ts`) calls `listInfoPackagesInTransaction` (`packages/domain/src/server/infoPackages/library.ts`), which the **Autoresponders** page reads with: the packages in use, newest first, or the archived ones. A plan keeps few packages, so the list is never cut. `serializeInfoPackage` (`packageResources.ts` beside it, which writes a package and a package email out in the API's shape) gives each without its email or files: its status, who offers it, how many files and links it has and its emails this month. Answers 200 `{ data, next_cursor: null, has_more: false }`. POST, PATCH, PUT and DELETE answer 405 with `Allow: GET, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/package-routes.ts`, `packages/domain/src/server/publicApi/packages.ts`, `packages/domain/src/server/publicApi/packageResources.ts`, `packages/shared/src/publicApi/packageSchemas.ts`.

**`apps/admin/app/api/v1/packages/[package_id]/route.ts`**

Gives one package with its email, its files and links, for API integrations and the CLI (`lobbystack packages get`).

- `GET /api/v1/packages/{package_id}`: Needs `packages:read`. `v1.getPackage` checks `package_id` with `uuidParam`. `getInfoPackageForApi` calls `getInfoPackageInTransaction`, which the package's editor reads with. `serializeInfoPackageDetail` adds to the list's fields the email's subject and text, `email_translations` in the interface languages' order, `link_days`, `attach_files`, `chat_link`, whether a website chat shows its link, the `revision`, the `items` with each file's name, type and size, `ever_sent` and `issues`, what keeps it from being switched on. Answers 200 `{ data }`, or 404 `not_found` for a package the business doesn't have.

Related files: `apps/admin/src/lib/public-api/package-routes.ts`, `packages/domain/src/server/publicApi/packages.ts`, `packages/domain/src/server/publicApi/packageResources.ts`, `packages/domain/src/server/infoPackages/library.ts`.

**`apps/admin/app/api/v1/packages/[package_id]/send/route.ts`**

Emails a package to someone who asked for it, as the team does by hand, for API integrations and the CLI (`lobbystack packages send`).

- `POST /api/v1/packages/{package_id}/send`: Needs `packages:write`; `Idempotency-Key` optional. `readApiBody` checks `apiInfoPackageSendSchema` (`packages/shared/src/publicApi/packageSchemas.ts`), which is strict: `email`, up to 320 characters, and optional `first_name`, `contact_id` and `call_id`. `sendInfoPackageForApi` reads them with `readInfoPackageHandSendInput`, the dashboard's reader (400 for a first name that isn't one), answers 404 for a package the business doesn't have, and calls `sendInfoPackageByHandInTransaction`, the dashboard's own, which answers 404 for a call or a contact the business doesn't have and sends through every check and limit of a send by hand. A refusal keeps its reason in `details[0].code`: a daily limit is 429 `rate_limited`, the month's emails used up 409 `plan_limit_reached`, an address that isn't one 400 `invalid_request`, and the rest 409 `conflict`. An `api.info_package.sent` audit row names the key and the email. Answers 202 `{ data }` with the email, `queued`, as `GET /api/v1/package-emails/{email_id}` gives it. GET, PATCH, PUT and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/package-routes.ts`, `packages/domain/src/server/publicApi/packages.ts`, `packages/domain/src/server/infoPackages/requests.ts`, `packages/domain/src/server/infoPackages/sending.ts`.

**`apps/admin/app/api/v1/package-emails/route.ts`**

Lists the business's package emails, as the Sent log does, for API integrations and the CLI (`lobbystack packages emails`).

- `GET /api/v1/package-emails`: Needs `packages:read`. `v1.listPackageEmails` reads `limit` and `cursor` (`pageQuery`) and the filters with `readInfoPackageEmailsApiFilter`: `package_id`, `call_id` and `contact_id` as UUIDs, and `status`, one of the eight. The first one that is wrong answers 400 and names itself. `listInfoPackageEmailsForApi` calls `listInfoPackageDeliveriesInTransaction` (`packages/domain/src/server/infoPackages/deliveries.ts`), which the Sent log reads with: newest first, 25 to a page unless `limit` says 1 to 100, tests and the requests that wait for the team included, and the download links website chats showed left out (`emailsOnly`). `serializeInfoPackageEmail` gives each with its package's name, the address, the first name, its status and reason, where and how it was asked for, its language, the call, chat, contact and receptionist it came from, its downloads and its link's state. Answers 200 `{ data, next_cursor, has_more }`, or 400 for a cursor the list didn't give.

Related files: `apps/admin/src/lib/public-api/package-routes.ts`, `packages/domain/src/server/publicApi/packages.ts`, `packages/domain/src/server/publicApi/packageResources.ts`, `packages/domain/src/server/infoPackages/deliveries.ts`.

**`apps/admin/app/api/v1/package-emails/[email_id]/route.ts`**

Gives one package email, for API integrations and the CLI (`lobbystack packages email`).

- `GET /api/v1/package-emails/{email_id}`: Needs `packages:read`. `v1.getPackageEmail` checks `email_id` with `uuidParam`. `getInfoPackageEmailForApi` calls `loadInfoPackageEmailResource`, which reads it with `getInfoPackageDeliveryInTransaction`, a test or a request included, and serializes it as in the list. Answers 200 `{ data }`, or 404 `not_found` for an email the business doesn't have, and for the id of a link a website chat showed, which isn't an email. The webhook event `info_package.sent` carries this same resource, which `loadEventData` in `packages/domain/src/server/publicApi/webhooks.ts` reads for it ([info packages](../features/info-packages.md#the-api)).

Related files: `apps/admin/src/lib/public-api/package-routes.ts`, `packages/domain/src/server/publicApi/packages.ts`, `packages/domain/src/server/publicApi/packageResources.ts`, `packages/domain/src/server/publicApi/webhooks.ts`.

### Webhooks

| Method | Address | Operation | What it does | Scope | Notes | Entry file |
|---|---|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/webhooks` | `listWebhooks` | List webhook endpoints | `webhooks:manage` | | `apps/admin/app/api/v1/webhooks/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/webhooks` | `createWebhook` | Create a webhook endpoint | `webhooks:manage` | Answers 201 | `apps/admin/app/api/v1/webhooks/route.ts` |
| GET | `https://demo.alloplace.com/api/v1/webhooks/{webhook_id}` | `getWebhook` | Get a webhook endpoint | `webhooks:manage` | | `apps/admin/app/api/v1/webhooks/[webhook_id]/route.ts` |
| PATCH | `https://demo.alloplace.com/api/v1/webhooks/{webhook_id}` | `updateWebhook` | Update a webhook endpoint | `webhooks:manage` | | `apps/admin/app/api/v1/webhooks/[webhook_id]/route.ts` |
| DELETE | `https://demo.alloplace.com/api/v1/webhooks/{webhook_id}` | `deleteWebhook` | Delete a webhook endpoint | `webhooks:manage` | | `apps/admin/app/api/v1/webhooks/[webhook_id]/route.ts` |
| POST | `https://demo.alloplace.com/api/v1/webhooks/{webhook_id}/test` | `testWebhook` | Send a test event | `webhooks:manage` | Answers 202; the work finishes in the background | `apps/admin/app/api/v1/webhooks/[webhook_id]/test/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/webhooks/route.ts`**

Lists and creates webhook endpoints that receive call, appointment, message and contact events, for API integrations and the CLI (`lobbystack webhooks list` and `add`).

- `GET /api/v1/webhooks`: Needs `webhooks:manage`. `v1.listWebhooks` calls `listWebhookEndpoints` (`packages/domain/src/server/publicApi/webhooks.ts`), which reads every `webhook_endpoints` row of the business, newest first, whoever created it; `toApiEndpoint` in webhook-routes.ts drops the failure counters. Answers 200 `{ data, next_cursor: null, has_more: false }`.
- `POST /api/v1/webhooks`: Needs `webhooks:manage` plus the read scope each event carries, such as `calls:read` for `call.completed`, and, on `develop/r3` since fork PR #273, `surveys:read` for the two events about a survey response, and on `develop/sms` since fork PR #351, `texts:read` for `text.received` and `text.sent` (else 403 `insufficient_scope`). Body: `apiWebhookEndpointCreateSchema` (`url`, `events`, `description`). `createWebhookEndpoint` (`webhooks.ts`) requires an https URL on a public host (400), takes a per-business lock, refuses more than 20 endpoints (409), inserts the row with an AES-GCM encrypted `whsec_` secret and the creating key, and audits. It ignores `Idempotency-Key`. Answers 201 `{ data }` with `secret`, shown only here. PUT, PATCH and DELETE answer 405 with `Allow: GET, POST, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/webhook-routes.ts`, `packages/domain/src/server/publicApi/webhooks.ts`, `packages/domain/src/server/publicApi/webhookNetwork.ts`.

**`apps/admin/app/api/v1/webhooks/[webhook_id]/route.ts`**

Reads, changes and deletes one webhook endpoint for API integrations and the CLI (`lobbystack webhooks get`, `update`, `remove`), including re-enabling an endpoint that was disabled after failed deliveries.

- `GET /api/v1/webhooks/{webhook_id}`: Needs `webhooks:manage`. `v1.getWebhook` checks `webhook_id` with `uuidParam` and calls `getWebhookEndpoint` (`packages/domain/src/server/publicApi/webhooks.ts`), which reads the business's `webhook_endpoints` row (404 if missing). Answers 200 `{ data }` without the secret.
- `PATCH /api/v1/webhooks/{webhook_id}`: Needs `webhooks:manage`. Body: `apiWebhookEndpointUpdateSchema` (`url`, `events`, `description`, `status`). A new `url` or `events` also needs the read scope of every event, new or saved (403 `insufficient_scope`). `updateWebhookEndpoint` (`webhooks.ts`) checks the URL (400) and updates the row: `enabled` clears the disabled reason and failure count, `disabled` marks it manual. It writes a `webhook_endpoint.updated` audit row; a missing endpoint is 404. Answers 200 `{ data }`. An empty body `{}` is accepted too: it only touches `updated_at` and writes an audit row naming no fields, where most other v1 PATCH operations answer 400.
- `DELETE /api/v1/webhooks/{webhook_id}`: Needs `webhooks:manage`. `v1.deleteWebhook` checks `webhook_id`; `deleteWebhookEndpoint` (`packages/domain/src/server/publicApi/webhooks.ts`) deletes the `webhook_endpoints` row (404 if missing) and writes a `webhook_endpoint.deleted` audit row. Answers 200 `{ data: { id, deleted: true } }`. POST and PUT answer 405 with `Allow: GET, PATCH, DELETE, HEAD, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/webhook-routes.ts`, `packages/domain/src/server/publicApi/webhooks.ts`.

**`apps/admin/app/api/v1/webhooks/[webhook_id]/test/route.ts`**

Sends a `webhook.test` event to one endpoint, so API integrations and the CLI (`lobbystack webhooks test`) can check that the endpoint receives and verifies signed deliveries.

- `POST /api/v1/webhooks/{webhook_id}/test`: Needs `webhooks:manage`. `v1.testWebhook` checks `webhook_id` with `uuidParam` and calls `sendWebhookTestEvent` (`packages/domain/src/server/publicApi/webhooks.ts`). It reads the deployment's app name, checks the endpoint exists (404), and inserts a `webhook.test` row in `webhook_events` and a `webhook_deliveries` row with a `webhook.deliver` outbox message for the worker, whether or not the endpoint is subscribed or enabled. Answers 202 `{ data: { event_id, delivery_id } }`. GET, PUT, PATCH and DELETE answer 405 with `Allow: POST, OPTIONS`.

Related files: `apps/admin/src/lib/public-api/webhook-routes.ts`, `packages/domain/src/server/publicApi/webhooks.ts`.

### OpenAPI document

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/v1/openapi.json` | The OpenAPI document for every operation above, with this deployment's address and name | Public | `apps/admin/app/api/v1/openapi.json/route.ts` |
| GET, POST, PUT, PATCH, DELETE | `https://demo.alloplace.com/api/v1/{anything else}` | An address under `/api/v1` that isn't listed: 404 `not_found` in the API's error format | Public | `apps/admin/app/api/v1/[...path]/route.ts` |

#### Entry files

**`apps/admin/app/api/v1/openapi.json/route.ts`**

Serves the v1 OpenAPI 3.1 document without authentication, for API documentation, client generators and developers integrating with this deployment.

- `GET /api/v1/openapi.json`: Anyone may call it: no key, scope or rate limit. The server URL is `APP_BASE_URL` (trailing slash removed) or the request origin, plus `/api/v1`; the title uses the app name from `loadBranding` (`apps/admin/src/lib/branding.ts`). `buildOpenApiDocument` (`packages/shared/src/publicApi/operations.ts`) builds paths, scopes, parameters and error responses from `apiOperations`, component schemas from the zod schemas with `z.toJSONSchema`, and the webhook event payloads. A definition zod puts inside one schema, for a zod schema with a meta id such as the billing catalog's plan wording, `PlanDisplayText`, becomes a component of its own, with its `$ref`s pointing there, so every reference resolves from the document's root, as strict OpenAPI tools read it (fork PR #336, on `develop/locations`). Before that, from 2026-11-10, `BillingCatalogApply` pointed to `#/$defs/PlanDisplayText`, which the document didn't hold. Answers 200 JSON with `Access-Control-Allow-Origin: *`. The handler also sets `Cache-Control: public, max-age=300`, but the proxy has already set `private, no-store` on every `/api/` response and Next.js keeps a header that is already set, so clients most likely get `private, no-store` (not tested). POST, PUT, PATCH and DELETE answer 405 `method_not_allowed`.

Related files: `packages/shared/src/publicApi/operations.ts`, `apps/admin/src/lib/branding.ts`, `apps/admin/src/lib/public-api/http.ts`.

**`apps/admin/app/api/v1/[...path]/route.ts`**

Catch-all for addresses under `/api/v1/` that no other v1 route file matches, so API clients and the `lobbystack` CLI get a JSON error in the v1 format instead of the Next.js 404 page.

- `ALL /api/v1/[...path]`: Anyone can reach it: it checks no key, scope or rate limit. Next.js tries every more specific v1 route first, so only unknown paths land here. GET, POST, PUT, PATCH and DELETE are all bound to a local `notFound` function that calls `apiError` from `apps/admin/src/lib/public-api/http.ts`. Every method answers 404 `not_found` in the v1 error shape `{ error: { code, message } }`, with a message that points to `/api/v1/openapi.json`.

Related files: `apps/admin/src/lib/public-api/http.ts`.

## 10. MCP server and OAuth discovery

The MCP server lets AI assistants (Claude, ChatGPT, Cursor and others) work with a business. Address: `https://demo.alloplace.com/api/mcp`, Streamable HTTP without sessions; GET, POST and DELETE all reach the same handler. Only POST carries MCP messages: once a request passes the sign-in checks, GET and DELETE answer 405.

- **Sign-in.** An OAuth access token (`Bearer lsa_...`) from connecting the assistant, or a business API key (`Bearer lsk_...`). A browser request from any origin other than the app's own is refused.
- **Scopes and limits.** The connection needs at least one scope besides `webhooks:manage`, and each tool needs its scope. Tool calls count against the same per-key limit as the v1 API.
- **Docs today:** `ai/mcp.mdx`, `ai/connect-claude.mdx`, `ai/connect-chatgpt.mdx`, `ai/connect-other-clients.mdx`.
- **Entry file:** `apps/admin/app/api/mcp/route.ts`; the tools are defined in `apps/admin/src/lib/mcp/tools.ts`.

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET, POST, DELETE | `https://demo.alloplace.com/api/mcp` | The MCP endpoint | OAuth token or API key | `apps/admin/app/api/mcp/route.ts` |

### Entry file

**`apps/admin/app/api/mcp/route.ts`**

The MCP server (Streamable HTTP, stateless) that AI clients such as Claude Code or Cursor connect to. It exposes the v1 API's business, call, contact, appointment, message and knowledge operations as tools acting for one business.

- `GET, POST, DELETE /api/mcp`: The proxy's CSRF check skips `/api/mcp`. `createLobbyStackMcpHttpHandler` (`apps/admin/src/lib/mcp/handler.ts`) refuses an `Origin` outside the configured app URLs (403 `forbidden`) and needs `Authorization: Bearer`: an `lsa_` OAuth token resolves through `resolveOAuthAccessToken` (active grant of a business_owner or business_admin, audience `/api/mcp`), anything else through `resolveApiKey` (`lsk_` keys only). Missing or invalid gives 401 with a `WWW-Authenticate` challenge naming the resource metadata; no tool scope gives 403 `insufficient_scope`. The SDK's `createMcpHandler` builds a server per request holding only the tools those scopes allow; GET and DELETE (2025-era session requests) get 405. Each tool call counts against the credential's per-minute limit (`enforceApiRateLimit`: 120 unless `PUBLIC_API_RATE_LIMIT_PER_MINUTE` is set; over it, a `rate_limited` error result) and calls its v1 domain function (such as `createAppointmentForApi`) on the worker role, sharing idempotency records with REST.

Related files: `apps/admin/src/lib/mcp/handler.ts`, `apps/admin/src/lib/mcp/server.ts`, `apps/admin/src/lib/mcp/tools.ts`, `packages/domain/src/server/oauth/tokens.ts`.

### MCP tools

Each tool does what the v1 operation in **Same as** does.

| Tool | What it does | Same as | Scope |
|---|---|---|---|
| `get_business` | Get business profile | GET `/api/v1/business` | `business:read` |
| `list_services` | List services | GET `/api/v1/services` | `business:read` |
| `list_staff` | List staff | GET `/api/v1/staff` | `business:read` |
| `list_receptionists` | List receptionists | GET `/api/v1/receptionists` | `business:read` |
| `update_business_hours` | Replace opening hours | PATCH `/api/v1/business` | `business:write` |
| `update_receptionist_location` | Set a receptionist's location (on `develop/locations`) | PATCH `/api/v1/receptionists/{receptionist_id}/location` | `business:write` |
| `update_receptionist_hours` | Set or remove a receptionist's own opening hours (on `develop/locations`, fork PR #317) | PATCH `/api/v1/receptionists/{receptionist_id}/hours`, or DELETE then GET for an empty week | `business:write` |
| `get_text_reply_settings` | Get whether the receptionist answers texts, and each receptionist's own switch (on `develop/sms`, fork PR #345, receptionists since fork PR #347; listed only while `AI_TEXT_REPLIES_ENABLED` is on) | GET `/api/v1/text-reply-settings` | `business:read` |
| `update_text_reply_settings` | Turn answering texts on or off, for the business or each receptionist (on `develop/sms`, fork PR #345, receptionists since fork PR #347; listed only while `AI_TEXT_REPLIES_ENABLED` is on) | PATCH `/api/v1/text-reply-settings` | `business:write` |
| `list_calls` | List calls, with `receptionist_id` to keep one receptionist's | GET `/api/v1/calls` | `calls:read` |
| `get_call` | Get a call with transcript | GET `/api/v1/calls/{call_id}` | `calls:read` |
| `search_contacts` | Search contacts | GET `/api/v1/contacts` | `contacts:read` |
| `get_contact` | Get a contact | GET `/api/v1/contacts/{contact_id}` | `contacts:read` |
| `create_contact` | Create a contact | POST `/api/v1/contacts` | `contacts:write` |
| `update_contact` | Update a contact | PATCH `/api/v1/contacts/{contact_id}` | `contacts:write` |
| `list_appointments` | List appointments | GET `/api/v1/appointments` | `appointments:read` |
| `get_appointment` | Get an appointment | GET `/api/v1/appointments/{appointment_id}` | `appointments:read` |
| `check_availability` | Check open times | GET `/api/v1/availability` | `appointments:read` |
| `book_appointment` | Book an appointment | POST `/api/v1/appointments` | `appointments:write` |
| `cancel_appointment` | Cancel an appointment | POST `/api/v1/appointments/{appointment_id}/cancel` | `appointments:write` |
| `reschedule_appointment` | Reschedule an appointment | POST `/api/v1/appointments/{appointment_id}/reschedule` | `appointments:write` |
| `list_messages` | List messages, with `receptionist_id` to keep one receptionist's | GET `/api/v1/messages` | `messages:read` |
| `add_knowledge` | Add knowledge, for every receptionist or the ones `receptionist_ids` names | POST `/api/v1/knowledge` | `knowledge:write` |
| `list_questions` | List unanswered questions | GET `/api/v1/knowledge/questions` | `knowledge:read` |
| `answer_question` | Answer a question | POST `/api/v1/knowledge/questions/{question_id}/answer` | `knowledge:write` |

### OAuth discovery and redirects

Assistants find the sign-in service through these. The metadata routes are public and allow any origin.

| Method | Address | What it does | Entry file |
|---|---|---|---|
| GET, OPTIONS | `https://demo.alloplace.com/.well-known/oauth-authorization-server` | OAuth authorization server metadata (RFC 8414) | `apps/admin/app/.well-known/oauth-authorization-server/route.ts` |
| GET, OPTIONS | `https://demo.alloplace.com/.well-known/oauth-authorization-server/api/auth` | The same metadata at the issuer-path address some clients ask for | `apps/admin/app/.well-known/oauth-authorization-server/api/auth/route.ts` |
| GET, OPTIONS | `https://demo.alloplace.com/.well-known/oauth-protected-resource` | Protected resource metadata for the MCP server (RFC 9728) | `apps/admin/app/.well-known/oauth-protected-resource/route.ts` |
| GET, OPTIONS | `https://demo.alloplace.com/.well-known/oauth-protected-resource/api/mcp` | The same metadata at the resource-path address | `apps/admin/app/.well-known/oauth-protected-resource/api/mcp/route.ts` |
| GET | `https://demo.alloplace.com/oauth/sign-in` | Where the sign-in service sends a signed-out person during an app connection: redirects (302) to `/{locale}/login?returnTo=/api/auth/oauth2/authorize?...` | `apps/admin/app/oauth/sign-in/route.ts` |
| GET | `https://demo.alloplace.com/oauth/consent` | Redirects (302) to the consent page, `/{locale}/oauth/consent?...` | `apps/admin/app/oauth/consent/route.ts` |

#### Entry files

**`apps/admin/app/.well-known/oauth-authorization-server/route.ts`**

OAuth Authorization Server Metadata (RFC 8414) at the root well-known address, for MCP clients that look here instead of building the path from the issuer. It tells them where to register, authorize and exchange tokens.

- `GET /.well-known/oauth-authorization-server`: Public, no authentication. `authorizationServerMetadataResponse` in `apps/admin/src/lib/mcp/oauth-metadata.ts` calls `oauthProviderAuthServerMetadata(getAuth())` from `@better-auth/oauth-provider`, which builds the document from the Better Auth instance in `apps/admin/src/lib/auth.ts`: issuer `<APP_BASE_URL>/api/auth`, the authorize, token, register, introspect and revoke endpoints under `/api/auth/oauth2/`, the MCP tool scopes plus `offline_access`, and S256 PKCE. Answers 200 JSON with `Access-Control-Allow-Origin: *`, so browser-based clients can read it. Its own `Cache-Control: public, max-age=300` most likely loses to the proxy's `private, no-store` (section 17).
- `OPTIONS /.well-known/oauth-authorization-server`: Public CORS preflight. `metadataOptions` in `apps/admin/src/lib/mcp/oauth-metadata.ts` answers 204 with `Access-Control-Allow-Origin: *`, methods GET and OPTIONS, the `mcp-protocol-version` and `content-type` request headers, and `Access-Control-Max-Age: 86400`.

Related files: `apps/admin/src/lib/mcp/oauth-metadata.ts`, `apps/admin/src/lib/oauth-provider.ts`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/.well-known/oauth-authorization-server/api/auth/route.ts`**

The same RFC 8414 authorization server metadata at the path RFC 8414 derives from the issuer `<APP_BASE_URL>/api/auth`, so MCP clients that follow the standard find it.

- `GET /.well-known/oauth-authorization-server/api/auth`: Public, no authentication. Same handler as the root address: `authorizationServerMetadataResponse` (`apps/admin/src/lib/mcp/oauth-metadata.ts`) returns the oauth-provider plugin's document for the Better Auth instance in `apps/admin/src/lib/auth.ts`, with issuer `<APP_BASE_URL>/api/auth`, the authorize, token, register, introspect and revoke endpoints under `/api/auth/oauth2/`, the MCP tool scopes plus `offline_access`, and S256 PKCE. Answers 200 JSON with `Access-Control-Allow-Origin: *`. Its own `Cache-Control: public, max-age=300` most likely loses to the proxy's `private, no-store` (section 17).
- `OPTIONS /.well-known/oauth-authorization-server/api/auth`: Public CORS preflight. `metadataOptions` in `apps/admin/src/lib/mcp/oauth-metadata.ts` answers 204 with `Access-Control-Allow-Origin: *`, methods GET and OPTIONS, the `mcp-protocol-version` and `content-type` request headers, and `Access-Control-Max-Age: 86400`.

Related files: `apps/admin/src/lib/mcp/oauth-metadata.ts`, `apps/admin/src/lib/oauth-provider.ts`, `apps/admin/src/lib/auth.ts`.

**`apps/admin/app/.well-known/oauth-protected-resource/route.ts`**

OAuth Protected Resource Metadata (RFC 9728) for the MCP server at the root well-known address, for clients that look here before the path-specific one. It names `/api/mcp` as the resource and Better Auth as its authorization server.

- `GET /.well-known/oauth-protected-resource`: Public, no authentication. `protectedResourceMetadataResponse` in `apps/admin/src/lib/mcp/oauth-metadata.ts` returns `protectedResourceMetadata()` from `apps/admin/src/lib/mcp/oauth-config.ts`: `resource` (`<APP_BASE_URL>/api/mcp`), `authorization_servers` (`<APP_BASE_URL>/api/auth`), `scopes_supported` (the MCP tool scopes plus `offline_access`), `bearer_methods_supported` (`header`), `resource_name` (the deployment's app name from `loadBranding()`) and `resource_documentation` (the docs site's `/ai/mcp` page). Answers 200 JSON with `Access-Control-Allow-Origin: *`. Its own `Cache-Control: public, max-age=300` most likely loses to the proxy's `private, no-store` (section 17).
- `OPTIONS /.well-known/oauth-protected-resource`: Public CORS preflight. `metadataOptions` in `apps/admin/src/lib/mcp/oauth-metadata.ts` answers 204 with `Access-Control-Allow-Origin: *`, methods GET and OPTIONS, the `mcp-protocol-version` and `content-type` request headers, and `Access-Control-Max-Age: 86400`.

Related files: `apps/admin/src/lib/mcp/oauth-metadata.ts`, `apps/admin/src/lib/mcp/oauth-config.ts`, `apps/admin/src/lib/branding.ts`.

**`apps/admin/app/.well-known/oauth-protected-resource/api/mcp/route.ts`**

The same RFC 9728 metadata at the path RFC 9728 builds from the resource `<APP_BASE_URL>/api/mcp`. The MCP server's 401 challenge points clients here in its `resource_metadata` parameter.

- `GET /.well-known/oauth-protected-resource/api/mcp`: Public, no authentication. Same handler as the root address: `protectedResourceMetadataResponse` (`apps/admin/src/lib/mcp/oauth-metadata.ts`) returns `protectedResourceMetadata()` from `apps/admin/src/lib/mcp/oauth-config.ts`, with `resource` `<APP_BASE_URL>/api/mcp`, `authorization_servers` `<APP_BASE_URL>/api/auth`, the MCP tool scopes plus `offline_access`, header bearer tokens, the deployment's app name from `loadBranding()` and the docs link. Answers 200 JSON with `Access-Control-Allow-Origin: *`. Its own `Cache-Control: public, max-age=300` most likely loses to the proxy's `private, no-store` (section 17).
- `OPTIONS /.well-known/oauth-protected-resource/api/mcp`: Public CORS preflight. `metadataOptions` in `apps/admin/src/lib/mcp/oauth-metadata.ts` answers 204 with `Access-Control-Allow-Origin: *`, methods GET and OPTIONS, the `mcp-protocol-version` and `content-type` request headers, and `Access-Control-Max-Age: 86400`.

Related files: `apps/admin/src/lib/mcp/oauth-metadata.ts`, `apps/admin/src/lib/mcp/oauth-config.ts`, `apps/admin/src/lib/mcp/handler.ts`.

**`apps/admin/app/oauth/sign-in/route.ts`**

Better Auth's `loginPage` for MCP client authorization. A signed-out person who starts an OAuth authorization lands here and is sent to the localized login page, which returns them to the authorization request after sign-in.

- `GET /oauth/sign-in`: Public. `oauthSignInRedirect` in `apps/admin/src/lib/oauth-pages.ts` drops Better Auth's signature parameters (`sig`, `exp`, `ba_iat`, `ba_pl`, `ba_param`) with `authorizePathFromSignedQuery`, builds `returnTo` as `/api/auth/oauth2/authorize?` plus the client's own parameters, and answers 302 to `/<locale>/login?returnTo=...` (locale from the proxy's `x-lobbystack-locale`), never cached. After sign-in the login card follows `returnTo`, which replays the client's original authorization request.

Related files: `apps/admin/src/lib/oauth-pages.ts`, `apps/admin/src/lib/auth-return-to.ts`, `apps/admin/src/components/auth-card.tsx`, `apps/admin/src/lib/oauth-provider.ts`.

**`apps/admin/app/oauth/consent/route.ts`**

Better Auth's `consentPage` for MCP client authorization. The oauth-provider plugin sends the browser here with a signed authorization query, and this route forwards it to the localized consent page, where the person picks the business and scopes to grant.

- `GET /oauth/consent`: Public; the consent page does the session check. `oauthConsentRedirect` in `apps/admin/src/lib/oauth-pages.ts` reads the locale the proxy negotiated (`x-lobbystack-locale`, from `?lng=`, the locale cookie or `Accept-Language`) and answers 302 to `/<locale>/oauth/consent` with the query unchanged, Better Auth's signature included, never cached. The page (`apps/admin/app/(sensitive)/[locale]/oauth/consent/page.tsx`) sends a signed-out person to `/oauth/sign-in`, lists the businesses they can grant, and posts the decision to `/api/oauth/consent`.

Related files: `apps/admin/src/lib/oauth-pages.ts`, `apps/admin/app/(sensitive)/[locale]/oauth/consent/page.tsx`, `apps/admin/app/api/oauth/consent/route.ts`, `apps/admin/src/lib/oauth-provider.ts`.

The consent page itself is `/{locale}/oauth/consent` (section 5), its answer goes to `POST /api/oauth/consent` (section 8, API keys and connected apps), and the token endpoints are in section 11.

## 11. Sign-in service (Better Auth)

Better Auth 1.7.7 serves everything under `/api/auth/` through one catch-all route (`api/auth/[...all]/route.ts`, GET, POST and OPTIONS). It is set up in `apps/admin/src/lib/auth.ts` (email and password, email codes) and `apps/admin/src/lib/oauth-provider.ts` (the OAuth server for MCP). Endpoints not listed under a cap fall under Better Auth's general limit of 30 requests a minute. Since fork PR #104 the routes below write an `auth.*` line when they succeed or fail, Better Auth's own limit (429 with `X-Retry-After`) logs `auth.rate_limited`, and an exception inside Better Auth reaches error tracking as `auth.better_auth` ([observability](../features/observability.md#follow-a-sign-in)). Docs today: `settings/account.mdx` and `getting-started/account-setup.mdx` for accounts, `ai/mcp.mdx` for OAuth.

### Used by the app's screens

| Method | Address | What it does | Entry file |
|---|---|---|---|
| POST | `https://demo.alloplace.com/api/auth/sign-up/email` | Create an account. Checks Turnstile and the password rules; 3 a minute per IP. An email that already has an account gets an email instead of an error. | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `signUpEmail`) |
| POST | `https://demo.alloplace.com/api/auth/sign-in/email` | Sign in with email and password; 5 a minute per IP. Sessions last 30 days. | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `signInEmail`) |
| POST | `https://demo.alloplace.com/api/auth/sign-out` | Sign out | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `signOut`) |
| GET | `https://demo.alloplace.com/api/auth/get-session` | The current session (POST works too) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `getSession`) |
| POST | `https://demo.alloplace.com/api/auth/email-otp/send-verification-otp` | Email a verification code. The app's own route replaces Better Auth's here (`api/auth/email-otp/send-verification-otp/route.ts`): Turnstile unless the request continues a verification already under way, 429 with `Retry-After: 60` when limited. | `apps/admin/app/api/auth/email-otp/send-verification-otp/route.ts` |
| POST | `https://demo.alloplace.com/api/auth/email-otp/verify-email` | Confirm the email with the code; 3 a minute | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth email OTP plugin, `verifyEmailOTP`) |
| GET | `https://demo.alloplace.com/api/auth/verify-email` | Confirm an email from an emailed link (`token`, `callbackURL`); `/{locale}/verify-email?token=` forwards here | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `verifyEmail`) |
| POST | `https://demo.alloplace.com/api/auth/email-otp/request-password-reset` | Email a password reset code; 3 a minute, also limited per recipient, and always answers as if it sent one | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth email OTP plugin, `requestPasswordResetEmailOTP`) |
| POST | `https://demo.alloplace.com/api/auth/email-otp/reset-password` | Set a new password with the code; 3 a minute | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth email OTP plugin, `resetPasswordEmailOTP`) |
| POST | `https://demo.alloplace.com/api/auth/change-email` | Start a sign-in email change; a confirmation link goes out (signed in) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `changeEmail`) |
| POST | `https://demo.alloplace.com/api/auth/change-password` | Change the password and sign out other sessions (signed in) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `changePassword`) |

### OAuth server (for MCP clients)

Clients register themselves (dynamic registration) or identify with a Client ID Metadata Document URL.

| Method | Address | What it does | Entry file |
|---|---|---|---|
| GET, POST | `https://demo.alloplace.com/api/auth/oauth2/authorize` | Start an authorization. PKCE is required. | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth OAuth provider plugin, `oauth2Authorize`) |
| POST | `https://demo.alloplace.com/api/auth/oauth2/consent` | Record the person's consent (`POST /api/oauth/consent` calls it with the chosen business) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth OAuth provider plugin, `oauth2Consent`) |
| POST | `https://demo.alloplace.com/api/auth/oauth2/continue` | Carry on an authorization after sign-in | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth OAuth provider plugin, `oauth2Continue`) |
| POST | `https://demo.alloplace.com/api/auth/oauth2/token` | Exchange a code or refresh token. Access tokens (`lsa_...`) last 1 hour; refresh tokens last 30 days and rotate, and reusing an old one ends the connection. | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth OAuth provider plugin, `oauth2Token`) |
| POST | `https://demo.alloplace.com/api/auth/oauth2/revoke` | Revoke a token | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth OAuth provider plugin, `oauth2Revoke`) |
| POST | `https://demo.alloplace.com/api/auth/oauth2/introspect` | Check a token | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth OAuth provider plugin, `oauth2Introspect`) |
| POST | `https://demo.alloplace.com/api/auth/oauth2/register` | Dynamic client registration, open to anyone. A client whose redirect addresses are all loopback registers as a native app. | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth OAuth provider plugin, `registerOAuthClient`) |
| GET | `https://demo.alloplace.com/api/auth/oauth2/public-client` | A client's public details, for the consent page | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth OAuth provider plugin, `getOAuthClientPublic`) |

### Served, but not used by the app's screens

Better Auth answers these, though no screen calls them. Document them only if they become part of the product.

| Method | Address | What it does | Entry file |
|---|---|---|---|
| POST | `https://demo.alloplace.com/api/auth/update-user` | Change the account's name, picture or language | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `updateUser`) |
| GET | `https://demo.alloplace.com/api/auth/list-sessions` | List the account's sessions | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `listSessions`) |
| POST | `https://demo.alloplace.com/api/auth/revoke-session` | End one session | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `revokeSession`) |
| POST | `https://demo.alloplace.com/api/auth/revoke-sessions` | End every session | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `revokeSessions`) |
| POST | `https://demo.alloplace.com/api/auth/revoke-other-sessions` | End every other session | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `revokeOtherSessions`) |
| POST | `https://demo.alloplace.com/api/auth/update-session` | Update the session record | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `updateSession`) |
| POST | `https://demo.alloplace.com/api/auth/verify-password` | Check the current password | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `verifyPassword`) |
| GET | `https://demo.alloplace.com/api/auth/list-accounts` | List the sign-in methods linked to the account | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `listUserAccounts`) |
| GET | `https://demo.alloplace.com/api/auth/account-info` | Details from a linked sign-in provider | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `accountInfo`) |
| POST | `https://demo.alloplace.com/api/auth/unlink-account` | Unlink a sign-in method | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `unlinkAccount`) |
| GET | `https://demo.alloplace.com/api/auth/ok` | Better Auth's own health check | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `ok`) |
| GET | `https://demo.alloplace.com/api/auth/error` | Better Auth's error page | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `error`) |
| POST | `https://demo.alloplace.com/api/auth/sign-in/social` | Sign in with a social provider (none is configured, so it fails) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `signInSocial`) |
| POST | `https://demo.alloplace.com/api/auth/link-social` | Link a social provider (none is configured) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `linkSocialAccount`) |
| GET, POST | `https://demo.alloplace.com/api/auth/callback/{id}` | A social provider's return address (none is configured) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `callbackOAuth`) |
| POST | `https://demo.alloplace.com/api/auth/get-access-token` | A linked provider's access token (none is configured) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `getAccessToken`) |
| POST | `https://demo.alloplace.com/api/auth/refresh-token` | Refresh a linked provider's token (none is configured) | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `refreshToken`) |
| POST | `https://demo.alloplace.com/api/auth/delete-user` | Answers 404: account deletion isn't turned on | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `deleteUser`) |
| GET | `https://demo.alloplace.com/api/auth/delete-user/callback` | Answers 404: account deletion isn't turned on | `apps/admin/app/api/auth/[...all]/route.ts` (Better Auth core, `deleteUserCallback`) |

### Turned off (answer 404 "Endpoint not enabled")

The app refuses these Better Auth endpoints on purpose: no passwordless sign-in, no email change by code, no password reset by link (resets go by emailed code only, since fork PR #105), and OAuth clients and consents are managed in the dashboard instead. Everything under `/api/auth/admin/oauth2/` is server-only and never served.

`/api/auth/send-verification-email`, `/api/auth/request-password-reset`, `/api/auth/forget-password`, `/api/auth/reset-password`, `/api/auth/reset-password/{token}`, `/api/auth/email-otp/change-email`, `/api/auth/email-otp/check-verification-otp`, `/api/auth/email-otp/request-email-change`, `/api/auth/sign-in/email-otp`, `/api/auth/forget-password/email-otp`, `/api/auth/oauth2/create-client`, `/api/auth/oauth2/update-client`, `/api/auth/oauth2/delete-client`, `/api/auth/oauth2/get-client`, `/api/auth/oauth2/get-clients`, `/api/auth/oauth2/client/rotate-secret`, `/api/auth/oauth2/get-consent`, `/api/auth/oauth2/get-consents`, `/api/auth/oauth2/update-consent`, `/api/auth/oauth2/delete-consent`, `/api/auth/oauth2/userinfo`, `/api/auth/oauth2/end-session`, `/api/auth/oauth2/end-session/confirm`, `/api/auth/oauth2/public-client-prelogin`

They reach `apps/admin/app/api/auth/[...all]/route.ts` like every other path here; its summary below says how they are refused.

### Entry files

**`apps/admin/app/api/auth/[...all]/route.ts`**

Better Auth's HTTP surface: sign-in, sign-up, sessions, password reset and email verification for the dashboard's auth screens, plus the OAuth 2.1 authorization server (authorize, consent, token, registration, revocation) that MCP clients use to get `lsa_` access tokens.

- `GET /api/auth/[...all]`: Public: the proxy's CSRF check skips `/api/auth`, and Better Auth applies its own `trustedOrigins` (`APP_BASE_URL`, `AUTH_TRUSTED_ORIGINS`) and session cookie. `toNextJsHandler(getAuth())` runs the instance from `apps/admin/src/lib/auth.ts` (email and password, the email-OTP plugin, and the OAuth provider and CIMD plugins from `apps/admin/src/lib/oauth-provider.ts`) on the `lobbystack_auth` role. Its `before` hook answers 404 `Endpoint not enabled.` for `/send-verification-email`, email-OTP routes outside `enabledEmailOtpPaths` (so no passwordless sign-in or email-change codes), `/admin/oauth2/*`, and `/oauth2/*` routes outside `allowedOAuthPaths`; before authorize, consent, continue and token it upserts the `/api/mcp` row in `oauth_resources`. A valid `/oauth2/authorize` request sends a signed-out person to `/oauth/sign-in` and a signed-in one to `/oauth/consent`, since no earlier consent ever matches. The limiter allows 30 requests a minute per IP and path (429 with `X-Retry-After`), counted in Redis when `REDIS_URL` is set.
- `POST /api/auth/[...all]`: Same handler, hooks and limiter as GET. The `before` hook also rejects a malformed email on reset routes (400), caps reset requests per recipient and IP through `assertEmailVerificationSendAllowed` (answering as if sent), enforces the password rule on sign-up, reset and change (400 `INVALID_PASSWORD`), registers a client whose redirect URIs are all loopback as `native` on `/oauth2/register`, and on `/sign-up/email` checks Turnstile (`turnstileToken` or `cf-turnstile-response`, via `verifyTurnstile` with `TURNSTILE_SECRET_KEY`, skipped only for a localhost `APP_BASE_URL` without one; 400 on failure). Limits tighten to 5 a minute for `/sign-in/email` and 3 for `/sign-up/email` and the OTP recovery routes. Auth emails are queued as `email.send` outbox events, and an `after` hook upgrades legacy password hashes on sign-in. A successful sign-up gets the signed `lobbystack.verification-flow` cookie (`attachVerificationFlow`); token, register and revoke responses get `Access-Control-Allow-Origin: *` without `Set-Cookie` (`withOAuthClientCors`).
- `OPTIONS /api/auth/[...all]`: Never reaches Better Auth. `oauthClientPreflight` in `apps/admin/src/lib/oauth-cors.ts` answers 204 for `/api/auth/oauth2/token`, `/api/auth/oauth2/register` and `/api/auth/oauth2/revoke`, with `Access-Control-Allow-Origin: *`, methods POST and OPTIONS, the `authorization`, `content-type`, `dpop` and `mcp-protocol-version` headers and a one-day max age, so browser-based MCP clients can call them. Every other path gets 404.

Related files: `apps/admin/src/lib/auth.ts`, `apps/admin/src/lib/oauth-provider.ts`, `apps/admin/src/lib/oauth-cors.ts`, `apps/admin/src/lib/email-verification-policy.ts`.

**`apps/admin/app/api/auth/email-otp/send-verification-otp/route.ts`**

Resends the email verification code from the sign-in and sign-up card (`AuthCard`). The email-OTP plugin's own endpoint at this path is disabled, so this route, which Next.js matches before the catch-all, issues codes with Turnstile, per-recipient limits and no account enumeration.

- `POST /api/auth/email-otp/send-verification-otp`: Public. Reads JSON `email`, `type` (`email-verification`) and optional `turnstileToken`; anything else gives 400 `INVALID_REQUEST`. Without a valid same-origin `lobbystack.verification-flow` cookie for that email, `verifyTurnstile` must pass (400 `CHALLENGE_FAILED`). `issueEmailVerificationCode` in `apps/admin/src/lib/auth.ts` takes a per-email advisory lock, applies Redis limits (60-second cooldown, 3 an hour per recipient, 10 an hour per IP when `TRUSTED_CLIENT_IP_HEADER` is set) and, only for an existing unverified user, creates the OTP and queues an `email.send` outbox event. Answers 200 `{ success: true }` whether or not the account exists; 429 `RATE_LIMITED` with `Retry-After: 60`; otherwise 503 `SERVICE_UNAVAILABLE` with an `errorId`, also in `x-error-id`, reported as `auth.verification_code`. Since fork PR #104 a 400 logs `auth.verification_code_request_failed`, a 429 logs `auth.rate_limited`, and each code queued or not logs `auth.verification_code_sent` or `auth.verification_code_skipped`.

Related files: `apps/admin/src/lib/auth.ts`, `apps/admin/src/lib/email-verification-policy.ts`, `apps/admin/src/lib/verification-flow.ts`, `apps/admin/src/components/auth-card.tsx`.

## 12. Inbound webhooks

Providers call these; each checks the provider's signature first and answers 401 (400 for OpenAI) when it fails. Docs today: `self-hosting/overview.mdx` and `self-hosting/environment-variables.mdx` cover the OpenAI webhook and the Twilio webhook addresses; nothing covers the Polar, Stripe and Resend webhooks yet.

| Method | Address | What it does | Signed with | Entry file |
|---|---|---|---|---|
| POST | `https://demo.alloplace.com/api/webhooks/openai/live` | OpenAI announces a phone call arriving at GPT-Live (`live.transport.incoming`); the admin accepts it and asks the worker to join. 404 unless `LIVE_PROTOTYPE_ENABLED=true`. | OpenAI webhook signature (`OPENAI_WEBHOOK_SECRET`) | `apps/admin/app/api/webhooks/openai/live/route.ts` |
| POST | `https://demo.alloplace.com/api/webhooks/twilio/sms` | A text arrives at a business number, or at the shared sender, which answers STOP, START and HELP and their French forms, ARRÊT and AIDE, itself; answers with TwiML. 400 for fields it can't read, 503 when it fails, each with an error ID | `X-Twilio-Signature` (`TWILIO_AUTH_TOKEN`) | `apps/admin/app/api/webhooks/twilio/sms/route.ts` |
| POST | `https://demo.alloplace.com/api/webhooks/twilio/status` | Delivery status of a sent text. 400 for fields it can't read, 503 with `Retry-After: 60` when it can't be saved, each with an error ID | `X-Twilio-Signature` | `apps/admin/app/api/webhooks/twilio/status/route.ts` |
| POST | `https://demo.alloplace.com/api/webhooks/polar` | Billing events from Polar (subscriptions and orders); stored, then reconciled in the background. 404 on a deployment billed through Stripe | Standard Webhooks signature (`POLAR_WEBHOOK_SECRET`) | `apps/admin/app/api/webhooks/polar/route.ts` |
| POST | `https://demo.alloplace.com/api/webhooks/stripe` | Billing events from Stripe (checkout sessions, subscriptions, invoices, refunds and disputes); stored, then reconciled in the background. 404 on a deployment billed through Polar | `Stripe-Signature` (`STRIPE_WEBHOOK_SECRET`, one or two secrets) | `apps/admin/app/api/webhooks/stripe/route.ts` |
| POST | `https://demo.alloplace.com/api/webhooks/stripe/meter-errors` | Stripe's thin events about meter events it couldn't use; logged. 404 on a deployment billed through Polar | `Stripe-Signature` (`STRIPE_METER_WEBHOOK_SECRET`) | `apps/admin/app/api/webhooks/stripe/meter-errors/route.ts` |
| POST | `https://demo.alloplace.com/api/webhooks/resend` | Email delivery events from Resend; stored, then matched to the email that was sent. 503 when `RESEND_WEBHOOK_SECRET` is unset; 400 for a body it can't read and 500 when it can't be stored, each with an error ID. | Svix signature (`RESEND_WEBHOOK_SECRET`) | `apps/admin/app/api/webhooks/resend/route.ts` |
| POST | `https://demo.alloplace.com/api/webhooks/calcom/{businessId}/{connectionId}` | Cal.com reports a booking cancelled, moved or rejected. The worker reads each booking it names again; 404 for an address that isn't two UUIDs, 413 above 256 KB, 500 with an error ID when it fails | `X-Cal-Signature-256`, with the connection's own key | `apps/admin/app/api/webhooks/calcom/[businessId]/[connectionId]/route.ts` |
| POST | `https://demo.alloplace.com/api/webhooks/calendly/{businessId}/{connectionId}` | Calendly reports an invitee booked or cancelled. The same as Cal.com's | `Calendly-Webhook-Signature`, with the connection's own key, within 10 minutes | `apps/admin/app/api/webhooks/calendly/[businessId]/[connectionId]/route.ts` |

### Entry files

**`apps/admin/app/api/webhooks/openai/live/route.ts`**

OpenAI calls this webhook when a phone call reaches the project's SIP endpoint through the Twilio Elastic SIP trunk. The admin picks the business from the dialled number, records the call, accepts the GPT-Live session and hands it to the worker.

- `POST /api/webhooks/openai/live`: Answers 404 unless `LIVE_PROTOTYPE_ENABLED=true`. `client.webhooks.unwrap` from `getLiveClient()` checks OpenAI's signature with `OPENAI_WEBHOOK_SECRET`. Since fork PR #181, a delivery missing a `webhook-id`, `webhook-timestamp` or `webhook-signature` header, with a signature that doesn't match or with a body that isn't JSON answers 400 `{ error, errorId }` with `x-error-id`, and logs `ops.live.webhook_refused` with the `reason` (`headers`, `signature` or `payload`), the SDK's fixed sentence for a signature, and the `webhook-id`. Any other refusal, such as no `OPENAI_WEBHOOK_SECRET`, answers 500 and is reported as `live.webhook` under the same error ID. Before, every refusal answered 400 `Invalid signature.` and left no trace. Other events get 200. For `live.transport.incoming`, the dialled number from the `Diversion`, `To` or `P-Called-Party-ID` SIP header resolves through `app.resolve_business_by_phone` (lookup error: 503 for redelivery; no owner: 200, call left alone), and since fork PR #129 through `app.resolve_receptionist_by_phone` to the receptionist that answers it, or the default one when that one is paused or archived; the call runs with that receptionist's view of the snapshot (since fork PR #317, on `develop/locations`, its stored view, `getCachedReceptionistSnapshot`; `snapshotForReceptionist` before), records the receptionist of that view, the default one when the snapshot still has the number's paused, and tells the worker. Since fork PR #102 the lookup finds only active businesses, and a number whose business is canceled (`app.is_closed_business_phone`) gets SIP 404 and the log line `live.incoming_closed_business`; OpenAI still gets 200. `startLivePhoneCall` (`packages/domain/src/server/liveCalls.ts`) records the call and reserves minutes while the snapshot loads and, unless `LIVE_RECORDED_GREETING=false` (since fork PR #139; before, only with `true`) or `LIVE_RECORDED_GREETING_PHONE=false`, `recordedGreetingFor` (`apps/admin/src/lib/live-greeting.ts`) checks Redis for the opening's recording, for a second at most. Then the session is accepted with `buildPhoneSessionConfig(snapshot, { greetingRecorded })`, which has the opening as already said when the recording exists, its starting instructions go to the call's AI debug trace without holding the call up (`recordAiTrace`), and `attachWorkerToLiveSession` (`apps/admin/src/lib/live-prototype.ts`) asks the worker to attach, with `recordedGreeting` when the setting is on (fork PR #96). A repeated delivery accepts without the recording and attaches as a resume. Calls it can't take get SIP 486 (out of minutes), 603 (blocked caller) or 503 (setup failure); OpenAI still gets 200. On `develop/r3` a blocked caller's call reserves no minutes and is never billed, so it gets 603 even when the plan is out of minutes. Since fork PR #273, on `develop/r3`, an accepted call whose receptionist runs a survey starts its row in `survey_responses` without holding the call up (`startCallSurveyResponse` in `apps/admin/src/lib/survey-response.ts`), and a repeated delivery starts none unless its own accept took the call ([surveys](../features/surveys.md#know-when-a-response-starts)).

Related files: `apps/admin/src/lib/live-prototype.ts`, `packages/domain/src/server/liveCalls.ts`, `packages/agent-core/src/live/session.ts`, `apps/worker/src/liveCalls.ts`.

**`apps/admin/app/api/webhooks/twilio/sms/route.ts`**

Twilio's inbound SMS webhook. A text to a business's number lands in its SMS inbox; a text to the shared cloud sender (`TWILIO_ALERT_SMS_FROM`) only gets STOP, START and HELP handling, with ARRÊT and AIDE read as STOP and HELP.

- `POST /api/webhooks/twilio/sms`: Validates `X-Twilio-Signature` with `TWILIO_AUTH_TOKEN` over the URL (`TWILIO_SMS_WEBHOOK_URL` when set) and form fields (401). Resolves the business from `To` through `app.resolve_business_by_phone`, which since fork PR #102 finds only active businesses, so a canceled business's number gets an empty answer. With none, only the shared sender is served: `receiveSharedSenderSms` (`packages/domain/src/server/sms.ts`) applies STOP or START to that phone's contacts at every business and returns the HELP or START reply, or, since fork PR #329, the French reply to AIDE or the one confirmation of ARRÊT. Otherwise `receiveInboundSms` stores the `provider_events` row, contact, conversation and inbound message, applies STOP and START (since fork PR #329 also REVOKE, OPTOUT and ARRÊT, with accents folded: [the words](../features/sms.md#know-the-opt-out-words)), and queues realtime and keyword-reply outbox events or an operator alert. Answers 200 TwiML, with a `<Message>` only for the shared sender's reply. Since fork PR #181, through `apps/admin/src/lib/twilio-webhook-failure.ts`, fields that fail `twilioSmsInboundSchema` answer 400 and a failure 503 with `Retry-After: 60`, each `{ ok: false, error, errorId }` with `x-error-id`. The 400 logs `ops.twilio.webhook_invalid` with the names of the fields refused, the 503 is reported as `twilio.sms`, and both name the message SID, never the text or a phone ([texts](../features/sms.md#know-what-happens-when-a-text-cant-be-handled)). Before, every error answered 500 and left no trace. Since fork PR #351, on `develop/sms`, each new inbound text also sends `text.received` to the webhook endpoints subscribed to it, in the same transaction, so Twilio's retry of a text sends nothing more. Since fork PR #357, on `develop/sms`, `twilioInboundMedia` (`packages/contracts/src/index.ts`) reads the pictures and files a text came with from `MediaUrl0` to `MediaUrl9` and `MediaContentType0` to `MediaContentType9`, up to `NumMedia`, keeping only an address on Twilio's API for the text's own message SID, and `receiveInboundSms` saves each file's SID and type in `messages.media` ([see the pictures people text](../features/sms.md#see-the-pictures-people-text)).

Related files: `apps/admin/src/lib/twilio-webhook-failure.ts`, `packages/domain/src/server/sms.ts`, `packages/domain/src/server/smsSender.ts`, `packages/providers/src/twilio/webhookSecurity.ts`.

**`apps/admin/app/api/webhooks/twilio/status/route.ts`**

Twilio's delivery status callback for outbound texts: conversation messages, customer appointment notifications and operator alerts. It moves each record's delivery status forward and records Twilio's price.

- `POST /api/webhooks/twilio/status`: Validates `X-Twilio-Signature` over the URL (`TWILIO_STATUS_CALLBACK_URL` when set) and form fields, with the token `twilioStatusAuthToken` picks: `TWILIO_AUTH_TOKEN`, or `TWILIO_ALERT_WEBHOOK_SECRET` for the alert account's notification and operator-alert texts (401). Finds the business by `MessageSid` or the `messageId`, `notificationId` or `operatorDeliveryId` query parameter (none: 200). `updateSmsDeliveryStatus`, `updateNotificationDeliveryStatus` or `updateOperatorNotificationDeliveryStatus` (`packages/domain`) then advances the status, stores price and segments, and queues realtime and `sms.syncPrice` outbox events. Answers 200 `{ ok: true }`. Since fork PR #181, fields that fail `twilioSmsStatusSchema` answer 400, where they answered 503 before, and any other failure gives 503 with `Retry-After: 60`, reported as `twilio.status`; both carry an error ID, as for the texts route. Since fork PR #349, on `develop/sms`, Twilio's `ErrorCode` stays beside the status, as `undelivered:30007` (`deliveryProviderStatus`), and since fork PR #351 a conversation's text to a customer sends `text.sent` when its status first moves from queued or sending to sent, delivered or undelivered, unless the sending job's record (`markSmsSent`) sent it first; both lock the text's row.

Related files: `apps/admin/src/lib/twilio-status-auth.ts`, `apps/admin/src/lib/twilio-webhook-failure.ts`, `packages/domain/src/server/sms.ts`, `packages/domain/src/server/notifications.ts`, `packages/providers/src/twilio/webhookSecurity.ts`.

**`apps/admin/app/api/webhooks/polar/route.ts`**

Receives Polar's signed subscription and order webhooks so the worker can reconcile each business's plan and billing state through a `billing.reconcile` job.

- `POST /api/webhooks/polar`: Hands the delivery to the shared billing webhook handler (`apps/admin/src/lib/billing-webhook.ts`) with the deployment's webhook from `createBillingWebhook`, Polar's `PolarWebhook` (`packages/providers/src/polar/events.ts`). It verifies the Standard Webhooks signature (`webhook-id`, `webhook-timestamp`, `webhook-signature`) with `POLAR_WEBHOOK_SECRET` through `verifyPolarWebhookSignature`. A refused delivery answers 401 and logs `ops.billing.webhook_refused` with the reason (`unconfigured`, `missing_headers` or `bad_signature`) and Polar's delivery ID, never the body, since Polar turns an endpoint off after 10 failures in a row (fork PR #71). It then checks the body is an event, with `id` from `webhook-id` (400). `PolarWebhook.normalize` names what the event is about (`kind`: `subscription`, `payment` for an order, `refund`, `checkout` or `other`) and the plan of each product the billing catalog links (`readBillingCatalogSnapshot`, `polarProductLinks`) and finds the business UUID in the customer's external ID or metadata; a legacy Convex ID matches `businesses.legacy_convex_id` only with `POLAR_ACCEPT_LEGACY_BUSINESS_IDS=true`. Unattributable events are logged as `ops.billing.webhook_unresolved` and answered 200 `{ accepted: true, ignored: true }`. A customer that names another business than the checkout's logs `ops.billing.webhook_customer_mismatch` (fork PR #72), and the subscription still goes to the business that bought it. `storeBillingWebhookEvent` (`packages/domain`) inserts a `provider_events` row for the provider, its payload Polar's object with today's normalized fields beside it plus `kind` and `priceRef`, and queues a `billing.reconcile` outbox event in one transaction, and a redelivery of an event that never applied queues it again: 200 `{ accepted, duplicate, eventId }`. Errors answer 500 with an `errorId`, also in `x-error-id`, reported to PostHog as `billing.webhook`.

Related files: `apps/admin/src/lib/billing-webhook.ts`, `packages/providers/src/polar/events.ts`, `packages/providers/src/polar/webhook.ts`, `packages/domain/src/server/billingSweep.ts`, `packages/domain/src/server/billing.ts`.

Since step 12 of Stripe billing the shared handler first answers 404 when the deployment bills through the other provider (`BILLING_PROVIDER`), logging `ops.billing.webhook_wrong_provider` at most once a minute.

**`apps/admin/app/api/webhooks/stripe/route.ts`**

Receives Stripe's signed billing events on a deployment billed through Stripe, so the worker can reconcile each business's plan and payments through a `billing.reconcile` job.

- `POST /api/webhooks/stripe`: Hands the delivery to the shared billing webhook handler with `StripeWebhook` (`packages/providers/src/stripe/events.ts`): 404 unless `BILLING_PROVIDER=stripe`. It checks the `Stripe-Signature` header with each secret of `STRIPE_WEBHOOK_SECRET` (two during a rotation) and a 300-second tolerance, and the event's `livemode` against the mode of `STRIPE_API_KEY`; a refusal answers 401 and logs `ops.billing.webhook_refused` with the reason (`unconfigured`, `missing_headers`, `bad_signature`, `too_old` or `wrong_mode`), and a body that isn't an event (`stripeEventSchema`) 400. Events outside `STRIPE_WEBHOOK_EVENTS` and `STRIPE_PACK_WEBHOOK_EVENTS` answer 202 and aren't stored, and so do the latter until a link records a pack's price (`hasLinkedPackPrice`, read as the worker). The business comes from the subscription's metadata, which Stripe copies onto its invoices, or the checkout session's; for a charge, which names only its customer, the admin's key reads the customer back (`businessOfCustomer`). For prepaid packs (migration `0148`), `STRIPE_PACK_WEBHOOK_EVENTS` holds `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed`, for a payment that settles later, and `charge.dispute.closed`, which `pnpm billing apply` adds to the endpoint for a file with packs. A dispute, which names only its payment, finds its business when that payment is a pack's: once a pack's price is linked, the admin's key reads its payment intent back (`businessOfPackPayment`), which needs read on PaymentIntents. Otherwise it stays unresolved, and a key without that permission logs a warning and answers 200 rather than failing the delivery. Then as Polar's route: unresolved events log `ops.billing.webhook_unresolved`, and `storeBillingWebhookEvent` stores the event once and queues `billing.reconcile`, where the worker reads the subscription, or a refund's invoice, back from Stripe first.

Related files: `apps/admin/src/lib/billing-webhook.ts`, `packages/providers/src/stripe/events.ts`, `packages/contracts/src/stripeEvents.ts`, `apps/worker/src/billing/reconcile.ts`, `packages/domain/src/server/billing.ts`.

**`apps/admin/app/api/webhooks/stripe/meter-errors/route.ts`**

Receives the thin events of the meter error destination that `pnpm billing apply --stripe` makes.

- `POST /api/webhooks/stripe/meter-errors`: 404 unless `BILLING_PROVIDER=stripe`. `verifyStripeThinEvent` checks the `Stripe-Signature` header with `STRIPE_METER_WEBHOOK_SECRET`, the event's mode and its shape (`stripeThinEventSchema`); refusals answer 401, logged as `ops.billing.webhook_refused`, or 400. A `v1.billing.meter.error_report_triggered` or `v1.billing.meter.no_meter_found` event logs `ops.billing.meter_error` with its type, ID and meter, and answers 200.

Related files: `packages/providers/src/stripe/events.ts`, `packages/contracts/src/stripeEvents.ts`.

**`apps/admin/app/api/webhooks/calcom/[businessId]/[connectionId]/route.ts` and the same for `calendly`**

Both export `schedulerWebhookRoute` (`apps/admin/src/lib/scheduler-webhook-route.ts`). `receiveSchedulerWebhook` (`packages/domain/src/server/schedulers/sync.ts`) runs as the `system` actor, so the route uses `createDomainContext()`: it opens the connection's key, checks the signature (401 "Unauthorized" when it fails or the connection is gone), and queues `calendar.syncAppointment` with `action: "follow"` for each booking named that LobbyStack made, once for each delivery. Answers 200 `{ accepted: true, queued }`.

**`apps/admin/app/api/webhooks/resend/route.ts`**

Receives Resend's signed email events (sent, delivered, bounced, failed, complained, and on `develop/autoresponder` suppressed) so the worker can update the delivery status of notification and operator-alert emails, and of info package emails.

- `POST /api/webhooks/resend`: Answers 503 `{ error }` when `RESEND_WEBHOOK_SECRET` is unset. Verifies the Svix signature (`svix-id`, `svix-timestamp`, `svix-signature`) through `verifyResendWebhookSignature` (401), then `resendWebhookSchema` (400 `{ error, errorId }` with `x-error-id`, and since fork PR #181 also for a body that isn't JSON, which answered 500 before; the warning `ops.resend.webhook_invalid` names the fields refused and the `svix-id`). The `email_id` resolves the business through `app.resolve_business_by_email_provider_id`. It inserts a `provider_events` row keyed by `svix-id`, whose payload keeps the email's ID, the event's type and time, and on `develop/autoresponder` a bounce's `bounce.type` as `bounceType` and a failure's `failed.reason` as `failedReason`, never an address; with a business it also queues an `email.reconcileDelivery` outbox event, which the worker turns into `notifications` and `operator_notification_deliveries` status updates, and an info package email's status, the deployment's suppression list and a pause on too many bounces or complaints (`applyInfoPackageEmailEventInTransaction`, [info packages](../features/info-packages.md#know-what-became-of-an-email)). Without one the row is stored through the dispatcher role and nothing is queued. Answers 200 `{ accepted, duplicate, eventId }`. A failure gives 500 `{ error, errorId }` with `x-error-id`, reported as `resend.webhook` with the event type and the `svix-id`; before fork PR #181 it left no trace.

Related files: `packages/providers/src/email/webhook.ts`, `packages/domain/src/server/email.ts`, `packages/domain/src/server/infoPackages/events.ts`, `apps/worker/src/handlers.ts`.

## 13. Health, operations and static files

| Method | Address | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `https://demo.alloplace.com/api/health/live` | Liveness: `ok`, the service name and its version | Public | `apps/admin/app/api/health/live/route.ts` |
| GET | `https://demo.alloplace.com/api/health/ready` | Readiness: database, storage and Redis checks, plus which brand is showing. 503 when a check fails. | Public | `apps/admin/app/api/health/ready/route.ts` |
| GET | `https://demo.alloplace.com/api/internal/finance/export` | Finance export, paged (`resource` = `usage`, `businesses`, `service-periods`, `transactions` or `metrics`; `from` and `to` as YYYY-MM-DD; `cursor`, `limit`). 404 unless `FINANCE_EXPORT_ENABLED=true`. | `Authorization: Bearer <FINANCE_EXPORT_TOKEN>` | `apps/admin/app/api/internal/finance/export/route.ts` |
| GET | `https://demo.alloplace.com/api/internal/fleet` | The fleet status: every copy of the admin and the worker from their heartbeats, each queue's jobs, the problems found (`admin` and `worker` = the running copies to expect, 1 to 50), and the copies that died in the last 24 hours with their last beats. 503 when a copy went silent, a worker isn't ready or a copy is missing. 404 unless `FLEET_STATUS_TOKEN` is set. | `Authorization: Bearer <FLEET_STATUS_TOKEN>`, or `?token=` | `apps/admin/app/api/internal/fleet/route.ts` |

### Entry files

**`apps/admin/app/api/health/live/route.ts`**

Liveness probe for the admin app. The admin image's Docker `HEALTHCHECK` and docker-compose call it to confirm the Node server answers.

- `GET /api/health/live`: Public; it checks no database or service. The proxy lets GET and HEAD health probes through even in maintenance mode. Answers 200 `{ ok: true, service, version }` with `service` set to `lobbystack-admin`, where `releaseVersion()` from `apps/admin/src/lib/release-version.ts` returns `RAILWAY_GIT_COMMIT_SHA`, `RAILWAY_DEPLOYMENT_ID`, `SERVICE_VERSION` or `development`, in that order.

Related files: `apps/admin/src/lib/release-version.ts`.

**`apps/admin/app/api/health/ready/route.ts`**

Readiness probe for the admin app; Railway's deployment health check (`.railway/railway.ts`) waits on it. It reports whether PostgreSQL, file storage and Redis answer, plus which brand the build serves.

- `GET /api/health/ready`: Public; maintenance mode lets it through. Runs in parallel `databaseHealthCheck` from `packages/db/src/client.ts` (`select 1` on the `lobbystack_app` role), `getStorageProvider().ensureReady()` (an S3 bucket check or a local disk write and read) and a Redis `ping` (required in production, skipped elsewhere without `REDIS_URL`). Answers `{ ok, service, brand: { id, source }, checks: { database, storage, redis } }`, where `source` is `apex`, `preset`, `only` or `default` (`packages/shared/src/brands/resolve.ts`), and each check `ok` or `failed`: 200 when all pass, otherwise 503. An unexpected error gives 503 with every check `failed` and no `brand`.

Related files: `packages/db/src/client.ts`, `apps/admin/src/lib/storage.ts`, `apps/admin/src/lib/redis.ts`.

**`apps/admin/app/api/internal/finance/export/route.ts`**

A disabled-by-default, read-only JSON export for a finance consumer holding the dedicated bearer token: usage cost events, businesses, billing periods, Polar transactions and daily call and booking metrics, paged by an `(updatedAt, id)` cursor.

- `GET /api/internal/finance/export`: Answers 404 unless `FINANCE_EXPORT_ENABLED` is on, read with `envFlag` like every true/false setting since fork PR #212 (before, only the exact text `true` turned it on), then 401 unless `Authorization: Bearer` matches `FINANCE_EXPORT_TOKEN` (timing-safe). Reads `resource` (`usage`, `businesses`, `service-periods`, `transactions` or `metrics`), an optional base64url `cursor`, `from` and `to` (`YYYY-MM-DD`) and `limit` (1 to 500, default 100); a bad `resource`, `cursor` or date gives 400 `{ error }`. The five queries are Drizzle `sql` templates, so every value the caller supplies — the cursor's two halves, `from`, `to` and `limit` — reaches PostgreSQL as a bind parameter, and only the column names, which are fixed text in the route, go in as SQL (fork PR #202, AUDIT-010; until then they were template strings whose values were quoted with a `replaceAll("'", "''")` written beside each one). They run through `getFinanceExportDatabase()` in `apps/admin/src/lib/api-helpers.ts`, which throws unless `LOBBYSTACK_FINANCE_EXPORT_DATABASE_URL` configures the read-only `lobbystack_finance_export` role. Answers 200 `{ version, resource, data, nextCursor }` (`version` is `v1`), rows ordered by `updatedAt` (microsecond UTC text) then `id`.

Related files: `apps/admin/src/lib/api-helpers.ts`, `packages/db/migrations/0049_finance_usage_metadata.sql`, `packages/db/migrations/0065_finance_billed_voice_seconds.sql`.

**`apps/admin/app/api/internal/fleet/route.ts`**

The fleet status address, since fork PR #185 on `develop/r2`: one answer for every copy of the admin and the worker, for an uptime check, which can't reach the worker, and for `devops/scale.mjs` ([watch every copy](../features/observability.md#watch-every-copy)). Off by default.

- `GET /api/internal/fleet`: Answers 404 "Not found" unless `FLEET_STATUS_TOKEN` holds 32 characters or more, then 401 "Unauthorized" unless `Authorization: Bearer` or the `token` query parameter matches it (both sides hashed, then compared timing-safe). `admin` and `worker` give the running copies to expect of each service, a whole number from 1 to 50 and 1 when left out; anything else gives 400 `{ error }`. `fleetStatus()` in `apps/admin/src/lib/fleet-status.ts` reads every copy's last heartbeat from Redis in one script (`readFleet` in `packages/jobs/src/fleet.ts`), within 3 seconds, and `summarizeFleet` gives each copy a state: `running`, `not_ready`, `draining`, `silent`, `left` or `died`. Answers `{ ok, service, answeredBy, checkedAt, problems, services, copies, died, queues, queuesCountedSecondsAgo }`: 200 when `problems` is empty, otherwise 503. The problems are a copy that stopped beating over 30 seconds ago without saying it was shutting down and that no newer copy replaced, a worker that reports it isn't ready more than 2 minutes after its start, and fewer running copies of a service than expected, where a copy that started or began shutting down in the last 2 minutes counts. When Redis can't be read it answers 503 with one problem and logs `fleet.status_unreadable`. Each copy lists its service, replica, state, release, deployment, region, start time, seconds since its last beat, busy share, memory and database connections, and a worker its readiness, running jobs and live calls. `copies` holds the copies heard from in the last 10 minutes. Since fork PR #186, `died` holds the copies that stopped beating without saying they were shutting down, once a newer copy took their place or 10 minutes passed: for 24 hours after its last beat, the newest first and 50 at most, each with the same fields plus `lastSeenAt`, `ranForSeconds` and a worker's `queues`. They are no problem by themselves, and `services.<name>.died` counts them. The access gate leaves the address open, and maintenance mode answers it 503 like every API call but the two health checks.

Related files: `apps/admin/src/lib/fleet-status.ts`, `apps/admin/src/lib/fleet-heartbeat.ts`, `apps/admin/instrumentation.ts`, `packages/jobs/src/fleet.ts`, `apps/worker/src/fleet.ts`, `apps/admin/src/lib/access-gate.ts`.

### Static files

| Address | What it is | File |
|---|---|---|
| `https://demo.alloplace.com/locales/{locale}/{namespace}.json` | Interface text. Namespaces: admin, affiliate, agent, auth, calls, common, contacts, dashboard, demos, inbox, knowledge, messages, nav, onboarding, profile, settings, widget. | `apps/admin/public/locales/` |
| `https://demo.alloplace.com/brand/logo-icon.svg`, `https://demo.alloplace.com/brand/logo-wordmark.svg` | The default LobbyStack logo | `apps/admin/public/brand/` |
| `https://demo.alloplace.com/brand/alloplace/logo.svg`, `https://demo.alloplace.com/brand/alloplace/logo-email.png`, `https://demo.alloplace.com/brand/alloplace/og.png` | The AlloPlace logo, email logo and sharing image | `apps/admin/public/brand/alloplace/` |
| `https://demo.alloplace.com/lobbystack-logo.svg` | The LobbyStack logo | `apps/admin/public/lobbystack-logo.svg` |
| `https://demo.alloplace.com/_next/static/...`, `https://demo.alloplace.com/_next/image` | Next.js build files and image resizing | Next.js |

The admin has no favicon, `robots.txt` or sitemap route.

## 14. Worker (internal)

`apps/worker` runs one small HTTP server on `PORT`, else `WORKER_PORT`, else 3002. It isn't part of demo.alloplace.com: the admin calls it at `WORKER_INTERNAL_URL`. The three `/internal/live/` routes, four on `develop/r3` since fork PR #319, exist only when `LIVE_PROTOTYPE_ENABLED=true`, answer 405 to any method but POST, and 401 without the token. Docs today: `docs/voice/runtime.md` in the repository (not in `mintlify/`).

| Method | Path | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `/health/live` | Liveness: `{ "ok": true }` | Anyone who can reach the worker's port | `apps/worker/src/health.ts` |
| GET | `/health/ready` | Readiness: ready, database, Redis, storage, draining, active jobs; 503 when not ready | Anyone who can reach the worker's port | `apps/worker/src/health.ts` |
| POST | `/internal/live/attach` | The admin asks the worker to join a GPT-Live call (`sessionId`, `businessId`, `callId`, `channel`, and on `develop/autoresponder` a website call's optional `visitorId`, `ipHash` and `links`, and on `develop/r3` since fork PR #319 `typing` and since fork PR #324 `webLinks`); 202, or 503 while the worker shuts down | `X-Internal-Service-Token` = `INTERNAL_SERVICE_TOKEN` | `apps/worker/src/liveCalls.ts` |
| POST | `/internal/live/text` | On `develop/r3`, since fork PR #319: hand a call what its caller typed in the website chat's window (`sessionId`, `text`); 202, 404 when another copy holds the call, 403 for a call that takes no typed text, 429 past 60 texts | `X-Internal-Service-Token` = `INTERNAL_SERVICE_TOKEN` | `apps/worker/src/liveCalls.ts` |
| POST | `/internal/live/end` | End a browser call by `sessionId` (202) | `X-Internal-Service-Token` = `INTERNAL_SERVICE_TOKEN` | `apps/worker/src/liveCalls.ts` |
| POST | `/internal/live/greeting` | Since fork PR #139: record the opening of the receptionist a dashboard test call will hear (`businessId`, optional `receptionistId`); 202 `{ recording }` before it records | `X-Internal-Service-Token` = `INTERNAL_SERVICE_TOKEN` | `apps/worker/src/liveCalls.ts` |

### Entry files

**`apps/worker/src/health.ts`**

The worker's only HTTP server, on its own port rather than the admin's address. Railway and Docker health checks call `/health/live` and `/health/ready`, and the same server hands `/internal/live/*` to the GPT-Live handler in `liveCalls.ts`.

- `GET /health/live`: No authentication and no method check. `startHealthServer`, which `main()` in `apps/worker/src/index.ts` starts on `PORT`, else `WORKER_PORT`, else 3002 (listening on `::`), first offers every request to `liveCalls.handle` from `apps/worker/src/liveCalls.ts`, which claims `/internal/live/*`. This path then answers 200 `{ ok: true }`. In maintenance mode the worker starts only this server, without the live routes, so liveness still passes.
- `GET /health/ready`: No authentication. Answers `{ ok, ready, redis, database, storage, activeJobs, liveCalls, draining }`, with `liveCalls`, the calls the copy holds, since fork PR #185: 200 when `ready`, `redis`, `database` and `storage` are true and `draining` is false, else 503. `checkHealth` in `apps/worker/src/index.ts` sets the flags at startup and every 10 seconds from `databaseHealthCheck` on the `lobbystack_worker` role, `storage.ensureReady()`, `getJobCounts()` on every BullMQ queue and a Redis `ping`; SIGTERM or SIGINT sets `draining`. Maintenance mode always answers 503. Any other path gets 404.

Related files: `apps/worker/src/index.ts`, `apps/worker/src/liveCalls.ts`, `packages/db/src/client.ts`.

**`apps/worker/src/liveCalls.ts`**

The worker's internal GPT-Live endpoints. Right after the admin creates or accepts a session (phone webhook or browser call) it calls attach, so the worker holds the sideband for the whole call; end closes a browser session; greeting records a test call's opening before the call.

- `POST /internal/live/attach`: Served only when `LIVE_PROTOTYPE_ENABLED=true` (else `health.ts` answers 404); other methods get 405. `X-Internal-Service-Token` must equal `INTERNAL_SERVICE_TOKEN` (401). `parseAttachRequest` (`apps/worker/src/liveAttachRequest.ts`) needs `sessionId`, `businessId`, `callId` and `channel` (`voice` or `web_voice`), else 400; a draining worker answers 503 with `Connection: close`. `attach` takes the Redis lock `live-attach:<sessionId>` (held by another instance: nothing to do), loads the business snapshot, as the receptionist an optional `receptionistId` names sees it since fork PR #129 (`getCachedReceptionistSnapshot`; the default one without it), and starts a `LiveCallController` (`packages/agent-core`) that answers delegations with the receptionist agent, saves turns and calls `finishLiveCall` on close. On `develop/autoresponder`, an optional `visitorId` (up to 128 characters) and `ipHash` (64 hexadecimal characters), each dropped when it doesn't look like one, give a `web_voice` call's agent the visitor's package gate (`websiteCallInfoPackages` in `apps/worker/src/infoPackageGate.ts`). Since fork PR #307, `links: true`, taken only for a `web_voice` call, gives that agent `shareInfoPackageLink` too, counted on the visitor's link limits, for a call from the website chat's call button ([info packages](../features/info-packages.md#show-a-link-during-a-website-call)). An optional `recordedGreeting` (`{ text, play }`) names the call's opening: with `play`, the worker loads its recording from Redis and plays it as the call connects, a browser call's or, since fork PR #96, a phone call's; without, it records the opening for the next call. Answers 202 `{ ok: true }` once the business loads; failures give 500.
- `POST /internal/live/text`: On `develop/r3`, since fork PR #319. Same guards as attach, but a draining worker still takes text for the calls it holds. `sessionId` must be a string and `text` what the chat's box sends, tidied by `typedCallText` (400). A worker that doesn't hold the session answers 404, so the admin asks the next copy. A call attached without `typing: true` answers 403, and a call another copy took over after its own died takes typed text unless it's a prospect demo, as its record doesn't say where it started. `callerTyped` on the call's `LiveCallController` tells GPT-Live with `session.instructions.append` once the receptionist stops speaking, and adds `[typed] "…"` to the transcript (`packages/agent-core/src/live/typedMessages.ts`). Answers 202 `{ ok: true }`, or 429 once the call has typed 60 texts. Logs `live.caller_typed` with `characters` and `outcome` (`told`, `too_many`, `not_taken`), never the text; errors give 500 and `live.caller_typed_failed`.
- `POST /internal/live/end`: Same guards as attach. Reads `sessionId` from the JSON body (400 without it). `endSession` has this worker's `LiveCallController` end the call when it holds the session, otherwise sends `session.close` over a new sideband through `closeLiveSession` (`packages/agent-core/src/live/callController.ts`). Answers 202 `{ ok: true }`; errors give 500. The admin's `endLiveBrowserSession` calls it for browser calls, since OpenAI's hangup endpoint covers only SIP calls.
- `POST /internal/live/greeting`: Since fork PR #139. Same guards as attach, and a draining worker answers 503 with `Connection: close`, since its drain waits for calls, not recordings. `businessId` must be an id, and `receptionistId` too when there (400). Unless `LIVE_RECORDED_GREETING=false`, and when the worker has Redis, `startOpeningRecording` (`apps/worker/src/greetingRecordings.ts`) loads the business snapshot, takes the receptionist's view (the default one's without an id) and starts recording its opening without waiting for it; the recording itself does nothing when the opening is recorded, being recorded or failed in the last 30 minutes. Answers 202 `{ recording }`, false when it records nothing: no snapshot, no Redis, the setting off, or a call that opens with nothing to say. Errors give 500 and the log line `live.greeting_request_failed`.

Related files: `apps/worker/src/health.ts`, `apps/worker/src/index.ts`, `packages/agent-core/src/live/callController.ts`, `apps/admin/src/lib/live-prototype.ts`.

## 15. Control panel (separate)

`apps/control` is the control panel, the deployment operator's read-only view of every business and account, added on `develop/r2` by fork PR #215 ([the control panel](../features/control-panel.md)). It runs on a Railway service of its own, `control`, with no public address: a Cloudflare Tunnel brings its address, such as `control.example.com`, to it, with Cloudflare Access in front. It isn't served at demo.alloplace.com. Every path but the health check needs Cloudflare Access's token for an email in `CONTROL_ADMIN_EMAILS`, which `apps/control/proxy.ts` checks before anything else runs, and each page checks again before it reads. No path changes anything. Times and months are UTC.

| Method | Path | What it does | Who | Entry file |
|---|---|---|---|---|
| GET | `/` | Overview: totals for businesses, accounts, this month's calls and minutes, subscriptions, numbers and receptionists; the System health page's verdict, waiting at most 2 seconds for the admin; 12 months of activity as a chart and a table; the newest accounts | An operator Access let in, whose email is in `CONTROL_ADMIN_EMAILS` | `apps/control/app/page.tsx` |
| GET | `/businesses` | Every business, newest first, 50 a page (`page`). `q` searches the name, slug, ID, or a team member's name, email or phone number; `status` filters | Same | `apps/control/app/businesses/page.tsx` |
| GET | `/businesses/{businessId}` | One business: its details and public page, billing, team with emails and phones, open invitations, numbers, receptionists, 12 months of activity beside billing's meters and its cost, its 25 newest calls, payments and prepaid packs. 404 for an unknown or malformed ID | Same | `apps/control/app/businesses/[id]/page.tsx` |
| GET | `/accounts` | Every account, newest first, 50 a page (`page`). `q` searches the name, email, phone number or ID | Same | `apps/control/app/accounts/page.tsx` |
| GET | `/accounts/{userId}` | One account: its details, how it signs in, its sign-ins on file, and its businesses with its role in each. 404 for an unknown or malformed ID | Same | `apps/control/app/accounts/[id]/page.tsx` |
| GET | `/usage` | One UTC month of the last 12 (`month=YYYY-MM`, else this month): the deployment's totals and the 100 busiest businesses, beside what billing counted | Same | `apps/control/app/usage/page.tsx` |
| GET | `/billing` | Subscriptions, plans, what was taken each month less refunds, the cost to serve, plans ending in 30 days, the 50 newest payments and the 20 newest prepaid packs | Same | `apps/control/app/billing/page.tsx` |
| GET | `/system` | System health (fork PR #216): a verdict with what to look at; every copy of the admin and the worker, the queues and the copies that died in the last 24 hours, from the admin's fleet status address; the admin's ready check; PostgreSQL's own numbers; the last 24 hours' calls, texts and website chats with the failed and stuck ones. Shows what it got when the admin or the database doesn't answer | Same | `apps/control/app/system/page.tsx` |
| GET | `/api/health/live` | Liveness for Railway's health check: `{ "ok": true, "service": "control", "version": "<commit>" }`, `Cache-Control: no-store`. Nothing from the database | Anyone who reaches the service, which outside Railway means through the tunnel, where Access asks for a sign-in first | `apps/control/app/api/health/live/route.ts` |

### Entry files

**`apps/control/proxy.ts`**

Runs before every path. `/api/health/live` goes through as it is. Otherwise `verifyAccessRequest` (`apps/control/src/lib/access.ts`) reads `CONTROL_ACCESS_TEAM_DOMAIN`, `CONTROL_ACCESS_AUD` and `CONTROL_ADMIN_EMAILS` (`apps/control/src/lib/config.ts`): with any of them missing or malformed it answers 503 "The control panel isn't set up yet." and logs `control: closed until it's set up: <why>`. It then checks the `Cf-Access-Jwt-Assertion` header: an RS256 token signed by one of the team's keys (fetched from `https://<team domain>/cdn-cgi/access/certs` with a 5-second limit and kept for an hour, fetched again for an unknown key at most every 30 seconds), for the audience, from `https://<team domain>`, not expired, and for an email in the list. Anything else answers 403 "Forbidden" and logs `control: refused <method> <path> (<reason>)`. Outside a production build, `CONTROL_DEV_ADMIN_EMAIL` stands in for the token.

Related files: `apps/control/src/lib/access.ts`, `apps/control/src/lib/config.ts`.

**The pages (`apps/control/app/**/page.tsx`)**

Each is a server component that calls `adminDatabase()` (`apps/control/src/lib/session.ts`), which checks Access again, then `database()` (`apps/control/src/lib/db.ts`): a pool of 3 connections (`LOBBYSTACK_CONTROL_POOL_MAX`, up to 6) signed in as `lobbystack_control`, which checks once that the connection is that role, unprivileged and read-only, and refuses otherwise, trying again at the next request. The queries are in `apps/control/src/lib/queries.ts`, with `$1` parameters; a search box's text is matched with its `%`, `_` and `\` taken literally, and an ID that isn't a UUID finds nothing. `apps/control/app/layout.tsx` adds the menu, the signed-in email, the sign-out link (Cloudflare's `/cdn-cgi/access/logout`) and the deployment's name from `deployment_branding`. An error shows `apps/control/app/error.tsx`, "This page couldn't be shown", with the details in the log. `apps/control/next.config.ts` puts `Cache-Control: private, no-store` on every answer but the build's files, and `X-Robots-Tag: noindex, nofollow`, `X-Frame-Options: DENY` and a Content-Security-Policy that loads nothing from another site on all of them.

`/system` checks Access with `currentAdmin()`, then reads with `readSystemHealth()` (`apps/control/src/lib/system-health.ts`), which also runs when the database can't be reached. It asks the admin at `CONTROL_ADMIN_URL`, else `APP_BASE_URL`, over Railway's private network (`apps/control/src/lib/admin-service.ts`): `GET /api/internal/fleet` with `Authorization: Bearer <FLEET_STATUS_TOKEN>`, and `GET /api/health/ready` and `GET /api/health/live` with no token, each with a 5-second limit, no cache and no redirect followed. `apps/control/src/lib/health.ts` turns what it read into the verdict.

Related files: `apps/control/src/lib/session.ts`, `apps/control/src/lib/db.ts`, `apps/control/src/lib/queries.ts`, `apps/control/src/lib/format.ts`, `apps/control/src/lib/admin-service.ts`, `apps/control/src/lib/health.ts`, `apps/control/src/lib/system-health.ts`, `apps/control/src/components/`, `packages/db/migrations/0153_control_panel_role.sql`.

**`apps/control/app/api/health/live/route.ts`**

Answers 200 with the service's name and the short commit it was built from (`RAILWAY_GIT_COMMIT_SHA`, else `SERVICE_VERSION`, else `development`). It reads nothing else, so it says the process runs, not that the database answers. `Dockerfile.control`'s health check and the bootstrap script's Railway health check both use it.

## 16. Marketing site (separate)

`apps/landing` is the marketing site: an Astro build of static files for Cloudflare Pages. It is not served at demo.alloplace.com, and its code fixes the original project's own website as its address, so its pages are listed by path only. English pages have no prefix; French, Spanish and Serbian copies sit under `/fr`, `/es` and `/sr`. Many pages also have a Markdown copy for AI agents at the same path ending in `.md`; only the home pages also serve that copy to a request that asks for `text/markdown`. Source: `apps/landing/src/pages/`. The entry file named in the tables is the English page; the summaries below list every file, translated copies included.

| Path | Page | Languages | Markdown copy | Entry file |
|---|---|---|---|---|
| `/` | Home, with a live browser call to the product's own receptionist | en, fr, es, sr | `/index.md` | `apps/landing/src/pages/index.astro` |
| `/features/` | Features | en, fr, es, sr | `/features.md` | `apps/landing/src/pages/features.astro` |
| `/pricing/` | Pricing | en, fr, es, sr | `/pricing.md` | `apps/landing/src/pages/pricing.astro` |
| `/solutions/` | Solutions | en, fr, es, sr | None | `apps/landing/src/pages/solutions/index.astro` |
| `/solutions/{slug}/` | 18 solution pages: after-hours-answering-service, ai-appointment-scheduler, ai-phone-answering, ai-receptionist-for-dental-offices, ai-receptionist-for-home-services, ai-receptionist-for-salons-and-spas, self-hosted-ai-receptionist, ai-receptionist-for-plumbers, ai-receptionist-for-hvac, ai-receptionist-for-electricians, ai-receptionist-for-garage-door-repair, ai-receptionist-for-appliance-repair, ai-receptionist-for-restoration-companies, ai-receptionist-for-locksmiths, after-hours-answering-service-for-contractors, property-management-answering-service, roofing-answering-service, open-source-ai-receptionist | en, fr, es, sr | None | `apps/landing/src/pages/solutions/[slug].astro` and 7 more |
| `/about/` | About | en, fr, es, sr | `/about.md` (English) | `apps/landing/src/pages/about.astro` |
| `/affiliate-program/` | Affiliate program | en, fr, es, sr | `/affiliate-program.md` | `apps/landing/src/pages/affiliate-program.astro` |
| `/blog/` | Blog | en, fr, es, sr | `/blog.md` | `apps/landing/src/pages/blog/index.astro` |
| `/blog/{slug}/` | Blog posts, 42 in each language | en, fr, es, sr | `/blog/{slug}.md` | `apps/landing/src/pages/blog/[slug].astro` |
| `/changelog/` | Changelog | en, fr, es, sr | `/changelog.md` | `apps/landing/src/pages/changelog.astro` |
| `/docs/api/` | Guide to the site's own discovery files for agents (not the product's API) | en, fr, es, sr | `/docs/api.md` | `apps/landing/src/pages/docs/api.astro` |
| `/missed-call-revenue-calculator/` | Missed-call revenue calculator, worked out in the browser | en, fr, es, sr | `/missed-call-revenue-calculator/index.md` | `apps/landing/src/pages/missed-call-revenue-calculator/index.astro` |
| `/privacy/`, `/terms/`, `/cookie-policy/` | Legal pages | en, fr, es, sr | None | `apps/landing/src/pages/privacy.astro`, `apps/landing/src/pages/terms.astro`, `apps/landing/src/pages/cookie-policy.astro` |
| `/search/` | Search, run in the browser on a Pagefind index | en, fr, es, sr | None | `apps/landing/src/pages/search.astro` |
| `/404` | Not found page | en, fr, es, sr | None | `apps/landing/src/pages/404.astro` |

Machine-readable files:

| Path | What it is | Entry file |
|---|---|---|
| `/feed.xml` | RSS feed of the English blog posts | `apps/landing/src/pages/feed.xml.ts` |
| `/openapi.json` | OpenAPI description of the site's own discovery files (not the product's API) | `apps/landing/src/pages/openapi.json.ts` |
| `/schema/page.json`, `/schema/post.json` | schema.org graphs of the English pages and of the English posts | `apps/landing/src/pages/schema/page.json.ts`, `apps/landing/src/pages/schema/post.json.ts` |
| `/schemamap.xml` | The list of those two graphs | `apps/landing/src/pages/schemamap.xml.ts` |
| `/og/{slug}.jpg` | Sharing images, made at build time | `apps/landing/src/pages/og/[...slug].jpg.ts` |
| `/sitemap-index.xml` | Sitemap index, pointing to a blog sitemap and a site sitemap | `apps/landing/astro.config.mjs`, `apps/landing/src/lib/sitemap.ts` |
| `/api/status` | A fixed `ok` status written at build time, not a health check of the product | `apps/landing/src/pages/api/status.ts` |
| `/{indexNowKey}.txt` | IndexNow key file, built only when `INDEXNOW_KEY` is set | `apps/landing/src/pages/[indexNowKey].txt.ts` |
| `/.well-known/agent-skills/index.json` | Agent Skills index | `apps/landing/src/pages/.well-known/agent-skills/index.json.ts` |
| `/.well-known/agent-skills/lobbystack-discovery/SKILL.md` | The skill file that index lists | `apps/landing/src/pages/.well-known/agent-skills/lobbystack-discovery/SKILL.md.ts` |
| `/.well-known/api-catalog` | API catalog (an RFC 9727 linkset) | `apps/landing/src/pages/.well-known/api-catalog.ts` |
| `/.well-known/mcp/server-card.json` | Card for the WebMCP tools the pages register in the browser; no MCP server stands behind it | `apps/landing/src/pages/.well-known/mcp/server-card.json.ts` |
| `/llms.txt`, `/robots.txt`, `/webmcp.js`, `/favicon.svg` | Static files copied as they are | `apps/landing/public/llms.txt`, `apps/landing/public/robots.txt`, `apps/landing/public/webmcp.js`, `apps/landing/public/favicon.svg` |

Redirects and headers:

| File | What it does |
|---|---|
| `apps/landing/public/_redirects` | 28 permanent (301) redirects: 17 add the trailing slash to English addresses, and 11 move retired addresses (`/comparison`, `/compare/...` and three removed posts) to the blog |
| `apps/landing/public/_headers` | Response headers: discovery `Link` headers on every page, content types for files without an extension and for `.md` files, noindex for search, legal and schema files, cache lifetimes |
| `apps/landing/functions/_middleware.js` | Sends the `www` host and the site's `pages.dev` host to the original project's website (301), sends a visitor whose chosen or browser language is French, Spanish or Serbian from an English page to its copy (302), and answers a `text/markdown` request for a home page with its `.md` file |

### Entry files

The first version of this catalog summarized each of the marketing site's entry files. They were left out when the catalog moved into the repository: the site is the original LobbyStack project's own, with its name, prices and addresses written into its code, and a deployment of this fork doesn't publish it (deployment guide, [Appendix F](../deployment/guide/appendix-f-sites.md)). The files named in the tables above are the place to start.

## 17. Keeping this catalog current

Where each list in this catalog comes from, to re-check it after a change:

| List | Where it lives |
|---|---|
| Pages | `find apps/admin/app -name page.tsx` (route groups in parentheses don't appear in the address) |
| Route handlers | `find apps/admin/app -name route.ts`; each exports its methods (GET, POST, ...) |
| Sidebar and Settings tabs | `apps/admin/src/components/dashboard-shell.tsx` and `settings-shell.tsx` |
| Onboarding steps | `packages/domain/src/server/onboarding.ts` and `apps/admin/src/lib/onboarding-route.ts` |
| Language redirects, cross-site protection, maintenance mode | `apps/admin/proxy.ts` and `apps/admin/src/lib/locale-path.ts` |
| The access gate's open routes | `OPEN_PREFIXES` and `OPEN_PATHS` in `apps/admin/src/lib/access-gate.ts`, and the two lists in its test |
| Public API operations | `apiOperations` in `packages/shared/src/publicApi/operations.ts` |
| MCP tools | `apps/admin/src/lib/mcp/tools.ts` |
| Sign-in endpoints allowed or turned off | `enabledEmailOtpPaths` in `apps/admin/src/lib/auth.ts` and `allowedOAuthPaths` in `apps/admin/src/lib/oauth-provider.ts` |
| Who can use each dashboard API route | `minimumRole` in the route, or the role check in the `packages/domain` function it calls |
| Worker routes | `apps/worker/src/health.ts` and `apps/worker/src/liveCalls.ts` |
| Control panel pages and routes | `find apps/control/app -name page.tsx -o -name route.ts`, and `apps/control/proxy.ts` for what runs before them |
| Marketing site pages | `apps/landing/src/pages/`, `public/_redirects` and `functions/_middleware.js` |
| Entry file summaries | The entry file and the files listed under Related files. The summaries describe the code at `d18f916`, and those of the routes fork PRs #50 to #76 added or changed the code at `da1f548`; re-read those files when a route changes. |

### Changes since the first version

Checked on 2026-10-24 against `git diff d18f916 da1f548`:

- **Added:** `POST /api/billing/promo` (fork PR #63); `GET /api/v1/ai-traces` and `GET /api/v1/ai-traces/{trace_id}` (#51); `GET /api/v1/billing/catalog` and `GET` and `POST /api/v1/billing/catalog/runs` (#58), `POST /api/v1/billing/catalog/polar-links` (#59); `GET /api/v1/billing/plans` (#61); `GET` and `POST /api/v1/billing/codes` and `DELETE /api/v1/billing/codes/{code_id}` (#63); `DELETE /api/v1/billing/promo-plan` (#65).
- **Changed:** `GET /api/billing` (plans from the catalog, limits, promo plan; #61, #62, #64), `GET` and `POST /api/billing/checkout` (plan changes #60, promo codes #63, billing email #72, limits #74, one change at a time #75), `POST /api/billing/portal` (limits, #74), `GET /api/activation` (`numberIncluded`, #62), `POST /api/webhooks/polar` (catalog products #61, refusals logged #71, customer mismatch #72), `POST /api/voice/live/session` (AI trace #51, greeting captions #52), `POST /api/webhooks/openai/live` and `POST /api/widget/chat` (AI traces, #51), `POST /api/v1/billing/checkout` (as the dashboard's), and the onboarding number step (#62).
- **Unchanged:** the pages, the MCP tools (still 18), the sign-in service's endpoints, the worker's routes and the marketing site's pages. The dashboard's sidebar gained the version line (#57), which isn't a route.

## 18. Things that look unintended

These turned up while the entry files were read for this catalog. Each was checked against the code, but none was tried on a running server and nothing was changed. Worth a decision before the documentation describes any of them as intended.

### Access

| Route | What the code does | Where |
|---|---|---|
| `PATCH`, `DELETE /api/team`; `PATCH`, `DELETE /api/v1/team/members/{membership_id}` | A business_admin, or an API key an admin created, can demote or remove a business_owner while another owner remains: the checks refuse only the last owner and never compare roles. The team screen shows no remove action for owners, but the API accepts it. | `updateMemberRoleInTransaction` and `removeMemberInTransaction` in `packages/domain/src/server/tenancy.ts` |
| `POST /api/voice/live/session` | On the public business path (`WEB_CALL_PUBLIC_BUSINESS_SLUG`), the call keeps the `widgetId` the browser sends, so it can be recorded as a website widget call or a prospect demo call without a widget session or demo token. | `apps/admin/src/lib/live-web-call.ts:131` |
| `GET /api/integrations` | Any member, viewers included, makes the server refresh the Google token and list the connected account's calendars. Only the screen limits this to owners and admins. | `apps/admin/app/api/integrations/route.ts:29-47` |
| `POST /api/demo/preview` | This public route has no rate limit, and every call with an active demo's token records another `prospect_demo.viewed` event. | `packages/domain/src/server/demos.ts:333-335` |
| `POST /api/auth/oauth2/introspect` | Served and advertised in the OAuth discovery document, although the comment above `allowedOAuthPaths` says introspection is turned off. | `apps/admin/src/lib/oauth-provider.ts:53-64` |

### Mistakes by the caller that answer 500

`asApiResponse` keeps a status only when the error carries one. These requests throw a plain `Error` (or a `ZodError`), so they answer 500 "Request failed." and are reported as server errors, where a 400, 404, 409 or 429 was meant.

Since fork PR #191, `POST /api/catalog`, `/api/team`, `PUT /api/hours` and `/api/widget-keys` check what they are sent with a schema and answer 400 with the field that is wrong, and an unknown widget key answers 404. Since fork PR #213, `GET` and `POST /api/billing/checkout` do the same, an unknown checkout request answers 404, and `GET /api/calls/active` answers 503 while no worker reports in. What is left is below.

| Route | Which requests | Where |
|---|---|---|
| `GET /api/analytics` | An invalid `from` or `to`, an unknown `granularity`, a range too long for it | `apps/admin/app/api/analytics/route.ts:12, 27, 30` |
| `POST`, `PATCH /api/businesses` | POST with a `slug` another business has; PATCH with no field it knows | `packages/domain/src/server/tenancy.ts:88-116, 185` |
| `POST`, `PATCH`, `DELETE /api/rules` | A body that fails its check, an unknown rule, an empty change, a reorder that doesn't list every rule | `apps/admin/app/api/rules/route.ts`, `packages/domain/src/server/rules.ts` |
| `POST`, `PATCH`, `DELETE /api/team` | An unknown member or invitation; the last owner. The body's own fields answer 400 since fork PR #191 | `packages/domain/src/server/tenancy.ts:483-507` |
| `POST /api/team/accept` | A missing token; an unknown, expired or used invitation | `packages/domain/src/server/tenancy.ts:341-362` |
| `POST /api/knowledge` | Any `sourceType` but `website` | `packages/domain/src/server/knowledge.ts:94-95` |
| `PATCH`, `DELETE /api/knowledge/{documentId}`; `PATCH`, `DELETE /api/knowledge/snippets/{snippetId}` | An unknown document or snippet | `packages/domain/src/server/knowledge.ts:160, 235, 277, 296` |
| `PUT /api/notification-preferences` | Turning texts on without consent given now or before | `packages/domain/src/server/notifications.ts:385` |
| `PATCH /api/affiliate` | A body that isn't JSON (it uses `request.json()`, not `readJson`) | `apps/admin/app/api/affiliate/route.ts:47` |
| `POST /api/billing` | A plan other than Starter or Pro, or no billing account | `packages/domain/src/server/billing.ts:567, 573` |
| `POST /api/demo/claim` | A missing token; an invalid or expired demo; a demo someone else claimed | `packages/domain/src/server/demos.ts:354-369` |
| `POST /api/demos`, `POST /api/demos/{demoId}` | A missing `name` or `websiteUrl`; an unknown or closed demo, a wrong token, unmet publish needs, an unknown `action` | `apps/admin/app/api/demos/route.ts:24-26`, `packages/domain/src/server/demos.ts` |
| `POST /api/feedback` | Over the rate limit, or the limiter unavailable (429 and 503 were meant); an empty or too long message | `apps/admin/src/lib/feedback-rate-limit.ts:12`, `packages/domain/src/server/feedback.ts:34-35` |
| `PATCH`, `POST`, `DELETE /api/integrations` | An unknown or disconnected `connectionId`, an unknown staff member | `packages/domain/src/server/calendar.ts:280, 305, 316` |
| `POST /api/onboarding/phone-numbers/skip` | A business before the number step | `packages/domain/src/server/phoneNumbers.ts:286` |
| `POST /api/onboarding/stage` | A move that skips a step or isn't allowed | `packages/domain/src/server/onboarding.ts:218-220` |
| `DELETE /api/phone-numbers` | A number that isn't active | `packages/domain/src/server/compliance.ts:36` |
| `GET`, `POST`, `PUT /api/uploads` | Any field that fails its check, a missing `businessId` included; a file over 25 MB, full storage, an upload that doesn't match, an unknown object. The upload form's own messages for these never show. | `apps/admin/app/api/uploads/route.ts:15, 30, 38`, `packages/domain/src/server/storage.ts`, `apps/admin/src/lib/storage-upload.ts:19-23` |

### Other status codes

| Route | What the code does | Where |
|---|---|---|
| `PUT /api/hours` | Every error from saving the hours, database failures included, answers 400 with the raw message. | `apps/admin/app/api/hours/route.ts:45-49` |
| `GET /api/contacts/{contactId}`; `PATCH /api/messages` | An unknown contact answers 200 with `contact: null`; an unknown conversation answers `{ ok: true }`. | `packages/domain/src/server/contacts.ts:100`, `packages/domain/src/server/conversations.ts:300` |
| `POST /api/webhooks/openai/live` | Without `OPENAI_API_KEY`, the 503 response it builds is thrown outside any `try`, so the request ends in an unhandled error. | `apps/admin/app/api/webhooks/openai/live/route.ts:39` |
| `POST /api/widget/session` and the other widget routes | A disabled or revoked key answers 404 `widget_key_invalid`, never 403 `widget_disabled`, because the key lookup returns active keys only. | `packages/db/migrations/0038_website_chat_widget.sql:87`, `apps/admin/src/lib/widget-access.ts:70` |
| `GET /api/calendar/google/callback` | Early failures (rate limit, missing or invalid state) answer raw JSON to a browser coming back from Google. A signed-out browser gets the error redirect instead of a sign-in page. | `apps/admin/app/api/calendar/google/callback/route.ts:28-40, 60-62` |

### Other behavior

| Route | What the code does | Where |
|---|---|---|
| `POST /api/widget/chat` | The visitor's message is saved and the team alert queued before the 503 and 402 checks and before the reply, so a message the widget shows as failed still reaches the inbox. `messageId` is required but never read, so a resent message is saved twice. | `apps/admin/app/api/widget/chat/route.ts:115-132`, `packages/shared/src/index.ts:341` |
| `PATCH /api/catalog/{serviceId}` | Skips the checks `POST /api/catalog` makes, so it saves a duration of 0, below 0 or over 1,440 minutes, and an empty name. The database has no check on the duration. | `apps/admin/app/api/catalog/[serviceId]/route.ts:12-19`, `packages/domain/src/server/catalog.ts:82-93` |
| `PATCH /api/widget-keys` | An unknown `status` is dropped without an error; the check meant to refuse it can never fire. | `apps/admin/app/api/widget-keys/route.ts:61-62` |
| `PATCH /api/v1/webhooks/{webhook_id}` | An empty body is accepted: it touches `updated_at` and writes an audit row naming no fields. | `packages/shared/src/publicApi/schemas.ts:836`, `packages/domain/src/server/publicApi/webhooks.ts:115` |
| `POST /api/v1/businesses` | The dashboard's limit on owned businesses per account (10, or the numbers in the `accounts` section of the brand's `billing.json`) doesn't apply, so a platform key's owner account can own any number; each customer's claim checks the customer's limit. | `createBusinessForApi` in `packages/domain/src/server/publicApi/operations.ts`, `assertBusinessAllowanceInTransaction` in `packages/domain/src/server/tenancy.ts` |
| `OPTIONS` on any `/api/v1/...` address | Next.js answers 204 with an `Allow` header listing all seven methods, because every route file exports the methods it refuses; a 405 from the same address lists only the real ones. | `apps/admin/app/api/v1/*/route.ts`, `apps/admin/src/lib/public-api/http.ts:88` |
| `GET /api/v1/openapi.json`, the four `/.well-known/oauth-...` metadata routes, `GET /embed/embed.js` | The proxy puts `Cache-Control: private, no-store` on these before the route runs, and Next.js keeps a header that is already set, so their own cache lifetimes (5 minutes, and a year for the loader file) most likely never reach clients. The proxy skips only `/locales/`, `/brand/` and the logo file, which do keep theirs. | `apps/admin/proxy.ts:85-91, 198`, `apps/admin/src/lib/mcp/oauth-metadata.ts:15`, `apps/admin/app/api/v1/openapi.json/route.ts:15`, `apps/admin/next.config.ts:90` |
| `GET /api/internal/finance/export?resource=businesses` | `from` and `to` are checked but not applied; only `cursor` and `limit` narrow the list. | `apps/admin/app/api/internal/finance/export/route.ts:79` |
| Realtime events | A rule change publishes `conversation.updated`, and a processed Resend email event publishes `billing.updated`, so open dashboards refetch data that didn't change. | `packages/domain/src/server/rules.ts:132`, `packages/domain/src/server/email.ts:25` |
| `DELETE /api/phone-numbers`, `GET /api/uploads` | No dashboard screen calls these. | `apps/admin/src/components/` |

### Pages

| Page | What the code does | Where |
|---|---|---|
| Every dashboard page | A signed-out visitor goes to the login page without `returnTo`, so a link to a call or a contact lands on Home after sign-in. | `apps/admin/app/(dashboard)/layout.tsx:21` |
| `/{locale}/verify-email` | The default callback adds `?verified=true`, which nothing reads, so the login page shows no confirmation. | `apps/admin/app/(sensitive)/[locale]/verify-email/page.tsx:10` |
| `/{locale}/demo` | Saves the light theme as the visitor's own choice and restores the old one only when they leave inside the app, so a reload or a closed tab keeps light. | `apps/admin/src/components/demo-surface.tsx:36-42` |
| `/settings/team` | The invite dialog offers admin and viewer only, though the API also takes scheduler, and a scheduler's badge shows the raw word `scheduler`. | `apps/admin/src/components/live-team-surface.tsx:26-32` |
| `/agent/services` | Loads at most 100 services, so a longer list is cut off without notice. | `apps/admin/src/components/live-services-surface.tsx:54` |
| `/settings/account`, `/messages`, `/analytics`, `/{locale}/demo/{token}` | Some text is hard-coded in English: the account page's loading and error lines, the web chat tooltip, the analytics error, and "Opening secure demo link...". | `live-account-surface.tsx:20`, `live-messages-surface.tsx:209`, `live-analytics-surface.tsx:126`, `demo-token-compatibility-route.tsx:19` in `apps/admin/src/components/` |

### Marketing site

| Route | What the code does | Where |
|---|---|---|
| The home, features, pricing, about, affiliate and calculator `.md` copies | Each starts with two front matter blocks: the Markdown text already has one, and `renderMarkdownAlternate` adds another. | `apps/landing/src/lib/markdown-response.ts:15`, `apps/landing/src/lib/agent-discovery.ts:541` |
| `.md` copies, `/openapi.json`, `/api/status`, `SKILL.md` | Headers the endpoint code sets (content type, `Cache-Control`, `X-Markdown-Tokens`) are never served: a static build keeps only the body, so `public/_headers` is the only source of headers. | `apps/landing/src/lib/markdown-response.ts:24` |
| `/feed.xml` | Its Markdown converter handles only `#` and `##` headings, `- ` lists and paragraphs, so links, tables, `###` headings and numbered lists show as raw Markdown. | `apps/landing/src/pages/feed.xml.ts:13` |
| `/fr/solutions/self-hosted-ai-receptionist/` | Its main button, "Lire la documentation", opens `/docs/api/`, the guide to the site's discovery files. The English, Spanish and Serbian copies of this page open the original project's self-hosting guide. | `apps/landing/src/lib/fr-seo-landing-pages.ts:664`, `apps/landing/src/lib/seo-landing-pages.ts:436` |
| The original project's PostHog relay host | `apps/landing/README.md` and the original version of `docs/deployment/landing-cloudflare-pages.md` say the middleware forwards this host to PostHog, and the cookie banner sends PostHog traffic there by default, but the middleware has no such code. | `apps/landing/functions/_middleware.js`, `apps/landing/src/lib/posthog.ts:8`, `apps/landing/README.md:29` |
