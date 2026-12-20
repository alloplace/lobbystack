# Review `develop/sms`: AI replies to texts, after phase 2

On 2026-12-20, after the 23 pull requests that built AI replies to texts on `develop/sms` (fork PRs #329 to #358, with #344 bringing in the later merges of `develop/locations`), the branch had a full verification and then a review of its documentation and its API. The questions were whether anything that worked before is lost or broken, and whether every new SMS feature is in the docs and reachable through the API. Fork PRs #359 to #362 hold what changed. How replies work now is in [the roadmap page](../roadmap/sms-ai-replies.md) and [texts](../features/sms.md).

## Know how it was done

- **Nothing lost:** `develop/sms` at `257c6c3a` against `develop/locations` at `6479c862`, the last of its merges that #344 brought in: every test file and expectation, the OpenAPI document, the migrations on a database at `0184`, the grants, the row security and schema checks, and the hashes of both brands' billing terms. Then every change a deployment sees while `AI_TEXT_REPLIES_ENABLED` is off.
- **A code review:** an independent read of the whole reply path, from Twilio's webhook to the sent reply, each finding checked against the code. Fork PR #359 fixes what it found.
- **The whole path on a database:** a certification that runs the webhook and the reply job together on a migrated database with a scripted model, in the gate since fork PR #360.
- **The texter's side:** what a customer sees in English and French, the AI label, the confirmations and the opt-out words, and what Canada's anti-spam law asks of the texts. Fork PR #361 fixes the label.
- **Docs and API:** each new feature against the docs site in English, French and Spanish, the help pages and the brands' knowledge bases, the OpenAPI document, the CLI, the MCP tools, the route catalog and the API gaps page. Fork PR #362 fixes what it found.

## Know the answer

Nothing that worked before is lost. No test was removed, and the 14 expectations that changed each add a case or a field. The OpenAPI document only adds. Migrations `0186` to `0191` apply on a database at `0184` with every existing grant unchanged, and the row security and schema checks pass. Both brands' billing terms hash as before. With `AI_TEXT_REPLIES_ENABLED` off, a deployment handles texts as before, apart from the changes [listed below](#know-what-changes-while-replies-are-off).

These are the defects a business would have met first, all fixed:

- **A customer who texted again while the receptionist was booking could be booked twice.** The reply confirming the booking was dropped because a newer text had come in, and the newer text's reply didn't know about the booking (#359).
- **Two texts close together could be answered side by side,** each reply written without the other (#359).
- **A text could go unanswered without the team hearing of it,** when the reply job couldn't read the text or the reply writer threw (#359).
- **A French texter of a business set up in English got an English AI label** in front of a French reply (#361).
- **The API reference said a contact opts out only by texting STOP,** though UNSUBSCRIBE, ARRÊT and the other opt-out words do too, and so does asking the receptionist by text to stop (#362).

## Know what happened to each finding

| Area | What the review found | What changed | Test or check |
| --- | --- | --- | --- |
| Replies | A reply whose tools acted (booked, asked for or changed an appointment, took a message, sent or shared a package) was dropped as `newer_text` when the customer texted again meanwhile, and the newer text's reply didn't know about the booking | Such a reply goes out though a newer text came in, and the newer text's reply reads it (`acted`, `withEarlierReplies`, `seenReplies`); nothing goes once the team has the conversation | `job.integration.test.ts`, `history.test.ts`, the worker's `textReplies.test.ts` (#359) |
| Replies | Replies to two texts of one conversation could be written at the same time | A text waits 3 seconds at a time, for two minutes at most, while an older text's reply is being written (`inFlight`, `text_reply.waiting`) | `job.integration.test.ts` (#359) |
| Replies | A reply that failed after its tools acted left the conversation with the receptionist, which can't read back what it did | The team gets the conversation, and the alert says the receptionist acted first | `job.integration.test.ts` (#359) |
| Replies | A job that couldn't read its text sent no alert; a reply writer that threw was retried | An alert on the job's last try; a writer that throws is `generation_failed` and never runs again | The worker's `textReplies.test.ts`, `textReplyWriter.test.ts` (#359) |
| Replies | With replies off, a team text didn't clear **Wants a person**, so once replies were on again the conversation waited for **Resume AI** | It clears it, as with replies on | `job.integration.test.ts` (#359) |
| Certification | No test ran the webhook and the reply job together on a database | `pnpm replacement:text-replies`, ten flows, run by the gate; `sms.ai_replies` is a required capability of the parity manifest | The gate on PostgreSQL 18 (#360) |
| Texter | The AI label was always in the business's language | The reply's language, else that of the customer's texts since the last reply, else the business's (`textLanguage`, English, French and Spanish) | `textReplies.test.ts`, `textReplyWriter.test.ts` (#361) |
| API docs | `sms_consent`'s `opted_out` in the OpenAPI document named only STOP | It names the other opt-out words and asking the receptionist; so does the contact page's help | The OpenAPI contract test, the help tests, `pnpm help:kb` (#362) |
| API | The API can't take over a text conversation or give it back, and no gap row said so | A row on [the API gaps page](../reference/api-gaps.md#know-whats-still-missing) | (#362) |
| Docs | The route catalog's counts had fallen behind before `develop/sms`: 290 route files and 424 pairs where the files hold 293 and 430; section 8 said 174 pairs in 109 files | Counted again from the files | (#362) |
| Docs | The French pages said *le réceptionniste* or *un réceptionniste* 14 times, twice on the SMS page, where the rest of the site says *la réceptionniste* (86 times) | *La réceptionniste* everywhere, with its agreements | `mint validate`, `mint broken-links --check-anchors` (#362) |
| Docs | Switching on didn't say that a deployment of this branch that sells plans owes `pnpm billing apply` even with replies off | Step 5 says so | (#362) |

## Know what changes while replies are off

On every deployment of this branch, whatever `AI_TEXT_REPLIES_ENABLED` says:

- **Opt-out and help words:** REVOKE, OPTOUT and "opt out" opt out like STOP; ARRÊT does too, with one confirmation in French; AIDE answers like HELP (fork PR #329).
- **Messages:** what the receptionist wrote is marked **AI receptionist**, in website chats too; pictures and files customers text show to the team, fetched from Twilio by `GET /api/messages/{messageId}/media/{index}`, and the retention sweep deletes Twilio's copy (`sms.deleteMedia`); a text that failed or wasn't delivered keeps Twilio's error code, so a carrier's filtering is named.
- **The API:** `GET /api/v1/texts/{text_id}`, the `text.received` and `text.sent` webhook events and the `texts:read` scope; `GET` and `PATCH /api/v1/text-reply-settings` answer 404, and the CLI has `text-replies`.
- **Receptionists:** a QR link's code or an MLS® number in a text moves the conversation to that receptionist.
- **The database and the control panel:** migrations `0186` to `0191`, and the AI columns of the control panel.
- **Billing:** the brands' `billing.json` hashes changed with the reply numbers, though no plan's or pack's terms did, so on a deployment that sells plans the worker's daily catalog check logs `ops.billing.profile_drift` until `pnpm billing apply` runs once.

Only with the switch on: **Answer texts** and **SMS instructions** on **AI settings**, the failed reply's alert in **Notifications**, the texts' wording on the package screens, the invite to text on QR signs and the public page's **Send a text**, the replies' lines in billing, the two MCP tools, and the team's take-over pausing the receptionist. The chat's hand-back moved to `teamHandBack.ts` and the booking helpers were shared, with the same results.

## Know what was checked and holds

- **The certification's ten flows:** the switch off takes today's path; one reply with its label; a job run twice answers once, without calling the model again; STOP before the job leaves it quiet, and a STOP queues no job; "Please stop texting me" opts the contact out, with one compliance reply; a blocked contact gets nothing; a team text takes the conversation over and **Resume AI** gives it back; the hourly cap stops replying and alerts once; another business sees none of it.
- **Seven deliberate breakages each made the certification fail:** the hourly cap, the label, the rule that leaves an unreachable texter alone, the team's take-over, the webhook's and the reach check's handling of a blocked contact, and the opt-out's source. An eighth, dropping the job's business filter, didn't, because row security forced on messages, conversations, contacts and reply runs keeps every read to one business.
- **Every new feature is in the docs:** the branch changed 15 pages of the docs site, each in English, French and Spanish, and each has the same number of lines in the three languages; the help pages changed for the same screens, and both brands' knowledge bases were generated again from them. The environment variables page has the three variables, the CLI page `text-replies` and `texts get`, the MCP page the two tools, the webhooks page the two events, the authentication page the scope, and the notifications page the alert. Every `text_reply.*` log line is in [observability](../features/observability.md), and `sms.deleteMedia` in [texts](../features/sms.md).
- **The checks after the last change:** the worker's 552 tests with the database, agent-core's 807, the API contract and help tests (85), the shared package's public API tests (80), the admin's type check, the drift check, `pnpm help:kb`, `mint validate` and `mint broken-links --check-anchors`.

## Know the rulings

- **A conversation the team got without asking** (a carrier filtered a reply, the loop guard stopped, or a reply failed after acting) comes back like any take-over: on **Resume AI**, or with a text after 12 quiet hours. Only a customer's own request for a person waits for the team however long it takes.
- **A customer who already agreed to appointment texts and books by text** gets the reply and the booking's confirmation text, which every booking sends, by call or chat.
- **The dashboard's notice** "This contact texted STOP" stays as it is: it was already short for every opt-out word before this branch.

## Know what's left

For the maintainer, before replies go on anywhere:

- **Canada's anti-spam law:** whether appointment texts carry the business's mailing address and a phone number, for the law's identification of the sender.
- **The text eval on the deployment's model:** `pnpm text:eval`, three runs of each conversation, and the two picture conversations where pictures go on ([testing text replies](../features/sms-replies-testing.md)).
- **`pnpm billing apply`** on each deployment of this branch that sells plans, replies on or not.
- **Phase 0 into `develop/locations`** (decision 11), and the `develop/SMS` branch, whose name differs from `develop/sms` only in case.

Not built, by design or for later: pausing a business after repeated filtering; the dashboard saying whether the receptionist looks at pictures; listing and sending texts, and taking a conversation over, through the API ([the API's gaps](../reference/api-gaps.md#know-whats-still-missing)); US numbers, which need each business's registration (phase 3).
