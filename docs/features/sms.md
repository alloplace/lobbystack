# Handle text messages

Texts sent to a business's number land in the dashboard's **Messages**, and the team answers them by hand. On `main` the receptionist never answers a text; on `develop/sms` it can, once the deployment and the business switch it on ([let the receptionist answer texts](../roadmap/sms-ai-replies.md)). LobbyStack also sends texts of its own: alerts to the team, appointment confirmations and reminders, and verification codes. This page covers both directions, who a text comes from, and what the fork changed. Checked against `main` at `da1f548`; the registrations against `develop/r3` at `3bf403f5`, on 2026-12-06; the opt-out words against `develop/sms`, on 2026-12-19, with fork PR #329; who agreed to texts against `develop/sms`, on 2026-12-20, with fork PR #353; codes in texts the same day, with fork PR #354, signs that invite texts with fork PR #355, the page's text button with fork PR #356, and the pictures people text with fork PR #357.

## Receive texts

1. Twilio posts each incoming text to the admin's `/api/webhooks/twilio/sms`. The route checks Twilio's signature against `TWILIO_SMS_WEBHOOK_URL` and finds the business by the number the text was sent to.
2. `receiveInboundSms` (`packages/domain/src/server/sms.ts`) saves it in the contact's `sms` conversation and queues an alert for the team. On `develop/sms`, with `AI_TEXT_REPLIES_ENABLED` on and the business's **Answer texts** on, it queues the receptionist's reply instead, and the team is alerted when the receptionist leaves the text to them ([what the reply job does](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)). Since fork PR #352, a reply can end with the download link of an [info package](info-packages.md#give-a-package-by-text) the customer asked for. Since fork PR #108, a text in a conversation the team archived puts it back in the **Messages** list ([archiving](messages.md#know-what-brings-one-back-by-itself)).
3. `STOP` and the other [opt-out words](#know-the-opt-out-words) opt the contact out of texts, and `HELP` and `START` get fixed replies, as do `AIDE` and `ARRÊT`, their French forms. The `HELP` reply carries the brand's name, contact address and website, so a deployment without a brand file sends the original project's ([branding](../branding.md)).

On `main`, AI replies to texts are left out on purpose: `ai_sms` is a restricted capability in `packages/shared/src/product-capabilities.ts`, and the parity check refuses code that adds one. Adding them would need an `sms` channel in the agent core, a worker job, the **Take over** switch for text threads, a usage cap and, for US local numbers, A2P 10DLC registration. The design of 2026-12-06, [let the receptionist answer texts](../roadmap/sms-ai-replies.md), covers each of these behind two switches that are off by default. The maintainer decided its questions on 2026-12-19, and it is being built on `develop/sms`: since fork PR #330, the deployment's switch, `AI_TEXT_REPLIES_ENABLED`, and each business's setting are there, since fork PR #331 the receptionist's rules and tools for texts, and since fork PR #334 the `sms.answer` job, so with both switches on the receptionist answers texts from Canadian phones to a Canadian local number. Since fork PR #335, owners and admins turn **Answer texts** on in **AI settings**, beside each receptionist's **SMS instructions**; **Messages** marks the receptionist's replies and lets the team take a text conversation over and give it back; and **Notifications** lists the alert for a reply that failed. Since fork PR #338, the replies have an allowance of their own ([below](#record-what-each-text-cost)). On `develop/sms`, `ai_sms` stays restricted, so replies are off until an operator sets the switch, as the website chat's keys are, and the parity manifest's `billing.ai_sms` is required. Since fork PR #342, the help pages, both brands' screen guides and the docs site, in English, French and Spanish, say what the receptionist does with texts where it answers them ([what is built so far](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)). Since fork PR #343, `pnpm text:eval` plays scripted customers who text a demo clinic, in English and French, against the real text model, a booking in Calendly and one in Cal.com among them ([testing text replies](sms-replies-testing.md)). Since fork PR #345, the v1 API reads and changes **Answer texts** (`GET` and `PATCH /text-reply-settings`), as do the command line (`lobbystack text-replies`) and AI assistants through the MCP server, and a person's alert settings in the API name the failed reply's alert ([API, CLI and integrations](api-cli-integrations.md#turn-answering-texts-on-or-off)). Since fork PR #347, each receptionist's texts can be left to the team on their own while **Answer texts** is on, with **Answer its texts** on **AI settings** or `receptionists` in the same endpoints. Since fork PR #349, the whole deployment sends at most `AI_TEXT_REPLIES_PER_DAY` replies a day, 2,000 unless set, every business together, and a reply a carrier filtered goes to the team with an alert of its own ([below](#reply-from-messages)). Since fork PR #351, the v1 API reads a text (`GET /texts/{text_id}`), and webhooks send each text as it comes in and as it goes out ([below](#send-texts-to-other-systems)). Since fork PR #353, a booking by text asks whether the customer wants texts about their appointments, as a call does, and saves the answer ([below](#know-who-agreed-to-texts)). Since fork PR #354, a text that holds a QR sign's code or a listing's MLS® number goes to the receptionist the code names ([below](#reach-a-listing-by-its-code)), since fork PR #355 a QR sign can print its code and the number to text it to, and since fork PR #356 a listing's page has a button that starts a text with its code. Since fork PR #357, **Messages** shows the pictures and files customers text, on every deployment ([below](#see-the-pictures-people-text)).

## Reach a listing by its code

One number often serves every listing, or every place a business has, so a text to it says nothing of which one the customer means: the conversation went to the number's receptionist, which had to ask. Since fork PR #354, on `develop/sms`, a text that holds the code of one of the business's QR signs, such as `K7M3QX`, or a listing's MLS® number is about the receptionist that code names (`textCodeInTransaction` in `packages/domain/src/server/textCodes.ts`):

- **A sign's code** is the one at the end of its `/q/` address, which the printed sign carries: a word of the text, in any letter case, of 6 letters and digits from the codes' alphabet, which has no `i`, `l`, `o`, `0` or `1` ([QR links](receptionists.md#use-qr-links)). A code without a digit counts only as the text's first word, where an ordinary word such as "thanks" seldom stands for one. Only an active link that opens a receptionist counts: a paused one opens the business page, and an [external link](public-profile-and-qr.md#point-a-code-at-another-website) names nobody.
- **An MLS® number** counts as a word of 6 to 40 letters and digits with a digit in it, equal to a receptionist's **MLS® number** in its [listing details](receptionists.md#give-a-listing-its-details), letter case aside. A listing that isn't archived wins over an archived one with the same number.
- **Which code wins:** the first in the text. Only a text's first 40 words are read.

What it changes:

- **The conversation:** the text's conversation, new or open, goes to the receptionist the code names, or to the default while that one is paused or archived, as a call to its number would (`receiveInboundSms`). This happens on every deployment, whether or not the receptionist answers texts, so **Messages** shows the conversation under that receptionist, and the team's replies go from the same number as before. A later text without a code leaves the conversation where it is.
- **The reply,** where the receptionist answers texts: the reply job reads the code from the customer's texts since the last reply, newest first, so a code alone followed by "Is it still for sale?" works (`loadTextReplyWork`). The receptionist is told the text names its sign or its MLS® number, and not to ask which listing the customer means (`textCodeNote` in `packages/agent-core/src/textReplies.ts`). Where receptionists are listings, a paused or archived listing's code makes the default answering for it say that listing isn't taking questions, and offer the agent's follow-up, as for a call from its sign ([listings](receptionists.md#make-each-receptionist-a-listing)).

Since fork PR #355, a sign can say so. Where the receptionist answers texts, **Invite texts** on the sign card of **Settings > QR code** prints "Or text K7M3QX to (604) 555-0100" under a link's call to scan, with the number replies go out from, or "Or text us at (604) 555-0100" on the business page's sign ([print QR code signs](public-profile-and-qr.md#print-qr-code-signs)). Since fork PR #356, the page does too: **Send a text** on a listing's page opens a text to that number that starts with the listing's MLS® number, or its sign's code, where the listing answers texts ([text from the page](public-profile-and-qr.md#text-from-the-page)).

## Know the opt-out words

LobbyStack reads a text as a keyword only when it is the whole text. Accents are folded, everything but letters and digits is taken out, and the rest is upper-cased, so "Opt out", "opt-out" and `OPTOUT` are one word, and so are "Arrêt !" and `ARRET` (`normalizeSmsKeyword` in `packages/domain/src/server/sms.ts`). Since fork PR #329, phase 0 of [letting the receptionist answer texts](../roadmap/sms-ai-replies.md#follow-the-plan), on `develop/sms`:

- `STOP`, `STOPALL`, `UNSUBSCRIBE`, `END`, `QUIT`, `CANCEL`, `REVOKE`, `OPTOUT` and `ARRÊT` opt the contact out of this business's texts. Those are the FCC's seven words, in force since 2026-11-25, Twilio's `STOPALL`, and the French STOP that Canadian texters use.
- `START`, `UNSTOP` and `SUBSCRIBE` opt them back in, with a reply.
- `HELP` gets the brand's reply, and `AIDE`, the French HELP, gets it in French.

Twilio's own handling runs on every long code as well. It knows the English stop words, answers STOP, START and HELP itself, and refuses any later text to someone who sent a stop word, with error 21610. It knows neither `ARRÊT` nor `AIDE`, so LobbyStack answers them itself:

- **`ARRÊT`** gets one confirmation in French, "Vous ne recevrez plus de textos de ce numéro. Répondez START pour les recevoir de nouveau.", only when it opts the contact out. A second `ARRÊT`, an `ARRÊT` after `STOP` and one from a blocked contact get none. LobbyStack's own checks then hold every later text, since Twilio doesn't.
- **`AIDE`** gets the help reply in French, with the same address and website.

Both French replies spell `ARRET` without its accent and avoid letters such as `ê`, so they stay in the cheaper GSM-7 encoding, like the English ones. The shared sender reads the same words: `ARRÊT` there opts the phone out at every business that has it, with the same single confirmation, and `AIDE` gets the shared sender's help reply in French.

A study on 2026-12-06 found four gaps ([catch every opt-out](../research/sms-ai-replies-rules.md#catch-every-opt-out)). Fork PR #329 closed three:

- **`REVOKE` and `OPTOUT`:** Twilio blocked the texter, but LobbyStack didn't mark them opted out, so **Messages** still offered replies, and each failed with 21610.
- **"Opt out" with a space:** LobbyStack read it as `OPTOUT`, which wasn't on its list.
- **French:** `ARRÊT` lost its accented letter and read `ARRT`, so neither it nor `AIDE` was a keyword. Twilio asks for STOP and HELP in the texter's language in Canada.

One is left. A texter who sends HELP or START most likely gets Twilio's reply and LobbyStack's (not tried on a deployment); only a Messaging Service with Twilio's Advanced Opt-Out, in phase 3, would leave one reply. A sentence such as "Please stop texting me" is no keyword either, because words like "stop" come in ordinary texts too ("Can you stop by?"). The team sees it in **Messages** and can block the contact from its page.

## Know who agreed to texts

A contact's SMS consent, `sms_consent_status` on the contact, decides whether they get the texts the business starts: an appointment's confirmation, its reminder 24 hours before and a cancellation's confirmation go only to a `subscribed` contact, checked as each is sent (`appointmentNotificationSkipReason` in `packages/domain/src/server/notifications.ts`). A conversation the contact texted needs none for its replies ([reply from Messages](#reply-from-messages)). Each answer is saved with a consent event, and the contact's page shows its source:

| How | Status | Source |
| --- | --- | --- |
| A caller answers the receptionist's question after booking or cancelling on a phone call (`recordTextPreference`) | `subscribed` or `declined` | `voice_call` |
| A booking through the v1 API or MCP that says the customer agreed (`sms_consent`), for a business texting from a number of its own | `subscribed` | `appointment_booking` |
| On `develop/sms`, a texter answers the receptionist's question after booking by text (fork PR #353) | `subscribed` or `declined` | `assistant:text_preference` |
| An [opt-out word](#know-the-opt-out-words), or `START` and the other words that opt back in | `opted_out` or `subscribed` | `keyword:` and the word, or `twilio_opt_out:` and the word when Twilio named it |
| On `develop/sms`, a request to stop in the texter's own words, such as "please stop texting me" (fork PR #334) | `opted_out` | `assistant:opt_out_request` |

A later answer replaces an earlier one, but no answer changes a contact who opted out, whom only `START` brings back, or one the business blocked (`recordSmsConsentAnswerInTransaction` in `packages/domain/src/server/contactSmsConsent.ts`).

On a call, the receptionist asks after booking in the business's own calendar, and the booking's confirmation text waits until the call ends, so a yes brings it. On a text, the reply confirms the booking, and since fork PR #353 it ends with the question while the customer never answered it: "Can we text you about your appointments, such as a reminder the day before? Msg & data rates may apply. Reply STOP to opt out or HELP for help." A yes brings the reminder and later appointment texts; the booking's confirmation text went when the booking was made, and was skipped. The answer is saved only with a reply that goes, so a texter who opts out meanwhile stays opted out ([the reminder question by text](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)).

## Know what happens when a text can't be handled

Since fork PR #181, on `develop/r2`, the two Twilio routes, `/api/webhooks/twilio/sms` and `/api/webhooks/twilio/status`, answer a delivery they can't handle in one of two ways (`apps/admin/src/lib/twilio-webhook-failure.ts`). Before, the texts route answered 500 and the status route 503, and neither left a trace.

| Answer | When | What it leaves |
| --- | --- | --- |
| 400 `{ ok: false, error: "Invalid Twilio webhook.", errorId }` | Twilio signed the delivery, but its fields don't pass the schema, for example a text with no `To` or no message SID. Sending it again changes nothing. | A warning in the admin's log, `ops.twilio.webhook_invalid`, with the route, the error ID, the names of the fields refused and the message SID |
| 503 `{ ok: false, error: "Temporary webhook failure.", errorId }`, with `Retry-After: 60` | Handling it failed, for example because the database didn't answer | An error report in PostHog and the admin's log, with the operation (`twilio.sms` or `twilio.status`), the route, the error ID and the message SID |

Both answers carry the error ID in the `x-error-id` header too. No line or report holds a text's words or a phone number. The message SID, which finds the message in Twilio's console, is the only thing from the delivery they repeat, and only when it looks like one: two letters and 32 hex digits. An error report also leaves out the values Drizzle puts in its messages, email addresses and phone numbers (`redactOtelExceptionText` in `packages/telemetry/src/node.ts`). A request without Twilio's signature still answers 401, and logs nothing.

### Get a second try at a text

Twilio tries an incoming text's webhook again only when it can't connect: by default, one more try after a failed connection or TLS handshake ([Twilio's connection overrides](https://www.twilio.com/docs/usage/webhooks/webhooks-connection-overrides)). A text whose request fails or times out goes to the number's fallback address instead, when it has one. Since fork PR #181, every number LobbyStack buys has its texting address as its fallback too (`purchasePhoneNumber` in `packages/providers/src/twilio/twilioProvider.ts`), and bootstrap's `twilio.tollfree` step sets the same on the shared toll-free number. The second try stores the text once, since a text's message SID is saved only once.

A number bought before, or a shared sender set up before or by hand, needs it set by hand: in Twilio's console, open the number's settings and set **Primary handler fails** to **Webhook**, the same address as **A message comes in**, and **HTTP POST** *(field names not confirmed)*. For a shared number bootstrap set up, `node devops/bootstrap.mjs redo .env.bootstrap-<name> twilio.tollfree`, then `up`, sets it instead, without buying another number. When the fallback fails too, the text is only in Twilio's console: **Monitor** > **Logs** > **Messaging** has it, and the **Debugger** shows error 11200.

A status callback has no fallback, and Twilio tries it again only when it can't connect. Twilio's connection overrides at the end of `TWILIO_STATUS_CALLBACK_URL` could ask for more, for example `#rc=3&rp=5xx` for up to three more tries after a 5xx answer; the admin leaves the part after `#` out when it checks the signature, as Twilio does. LobbyStack sets none, and none has been tried on a deployment.

## Reply from Messages

A reply from Messages goes out when the contact agreed to texts, or when they texted that conversation themselves (fork PR #12). Before #12, a reply to someone who had just texted, without having agreed to texts, stayed queued forever and looked sent. Texts held back before #12 were never sent.

A text can still be held back, or fail, and Messages shows why (`packages/shared/src/smsReach.ts`):

| Shown as | Why |
| --- | --- |
| Held: no phone, blocked, opted out, no consent | The contact can't get texts from the business. |
| Held: no sender | The business has no number that can send texts, and no shared sender applies. |
| Rejected, or blocked for the region | Twilio refused the number, or the account can't text that country (error 21408). |
| Not sent | Every try failed, for example a text that's too long (fork PR #42). |
| Not delivered: a carrier filtered it | The text went out, and a mobile carrier filtered it, so it reached nobody: Twilio's status callback said `undelivered` or `failed` with error 30007 (fork PR #349). |

A Twilio toll-free number can only text numbers in the US and Canada.

Since fork PR #349, a text keeps Twilio's error beside its status when Twilio couldn't deliver it, as `undelivered:30007` in its provider status, and the status webhook hands that error on (`updateSmsDeliveryStatus`). The team's **SMS delivery failed** alert goes out for any text that wasn't delivered, as before. On `develop/sms`, when the text a carrier filtered is one of the receptionist's replies, the team also gets **A carrier blocked a reply**, the conversation goes to the team unless a team member already has it, and the admin logs `text_reply.filtered` for the operator, since filtering that goes on can get the number blocked ([what the reply job does](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)).

**Messages** only replies: the team texts someone only from a conversation already there, one at a time, and nothing in **Messages** or **Contacts** texts a contact first, alone or in a list. Neither the v1 API nor the CLI sends a text. [Send texts to a list of contacts](../roadmap/sms-contact-lists.md) sketches how a business could, with the consent each kind of text needs.

## See the pictures people text

Since fork PR #357, on `develop/sms`, on every deployment, **Messages** shows what a customer's text came with: each picture in the thread, above the text's words, which opens full size in a new tab, and each other file, such as a contact card or a video, as **Download file 1**, **Download file 2** and so on. A conversation whose newest text is only a picture reads **Attachment: Photo** in the list, or **Attachment: Document** for another kind of file. Before, such a text showed as an empty message, and the team had to find its pictures in Twilio's console.

- **Saved by reference.** Twilio keeps each file at an address on its API that only the account's own sign-in opens. The texts webhook saves each file's SID and type on the text, in `messages.media`, a column that was there unused, in order and up to 10, the most a text can carry. It saves only an address on Twilio's API whose message SID is the text's own, and downloads nothing (`twilioInboundMedia` in `packages/contracts/src/index.ts`).
- **Shown to the team only.** The dashboard reads each file through `GET /api/messages/{messageId}/media/{index}`, for a signed-in member of the business, which fetches it from Twilio with the deployment's Twilio key, or its account SID and auth token, and passes it on (`fetchMessageMedia` in `packages/providers/src/twilio/twilioProvider.ts`). A JPEG, PNG, GIF or WebP picture is shown; anything else downloads, and the browser never runs it as a page. A file over 10 MB answers 413, and one Twilio no longer has 410, which the thread shows as "This picture can't be shown here." The browser keeps a file an hour, and PostHog's session recordings leave the pictures out.
- **Deleted with the text's words.** When the text's words expire under the retention policy ([guide 7.9](../deployment/guide/part-7-operations.md#79-data-retention-and-deletion-requests)), the sweep clears the SIDs and queues `sms.deleteMedia` with them, and the worker asks Twilio to delete its copy of each file (`packages/domain/src/server/textMedia.ts`, `apps/worker/src/textMediaDeletion.ts`). A failure is tried again, and on the last try the worker warns the operator, with the text's message SID, to delete them in Twilio's console. With retention off nothing expires, so Twilio keeps them. Texts that came before fork PR #357 have no SIDs saved, so their files stay at Twilio until someone deletes them there, as do those of a deleted business ([what deleting a business can't reach](business-deletion.md)).
- **Only their types in the API.** `GET /texts/{text_id}` and the `text.received` event give `media`, the type of each file, as `content_type`, and an empty list once the text's content expired; neither serves the files ([read texts](api-cli-integrations.md#read-texts)).
- **Not read by the receptionist yet.** Where the receptionist answers texts, a text of only a picture is still left to the team, with today's alert ([what the reply job does](../roadmap/sms-ai-replies.md#know-what-is-built-so-far)).

A number receives pictures only where Twilio's number can take MMS, as most Canadian and US local numbers can, and Twilio bills a text with a picture as an MMS.

## Send texts to other systems

Since fork PR #351, on `develop/sms`, two webhook events send a business's texts to its own systems, on every deployment: `text.received` for each text a customer sends, the opt-out and help words included, and `text.sent` for each text to a customer once Twilio takes it, whoever wrote it: the receptionist, the team or a fixed reply. Each carries the text as `GET /texts/{text_id}` gives it, with `sent_by` naming who wrote it and `status` what became of it, and both need the scope `texts:read` ([API, CLI and integrations](api-cli-integrations.md#read-texts)). Twilio's later report that a text arrived or didn't changes its status without another event, and appointment confirmations and reminders, which aren't messages of a conversation, send none. Since fork PR #357, both name the type of each picture or file a customer's text came with, as `media` ([above](#see-the-pictures-people-text)).

## Know who a text comes from

Since fork PR #55, `resolveSmsSender` (`packages/domain/src/server/smsSender.ts`) picks the sender for every text LobbyStack sends, alerts and appointment texts included:

1. The business's own newest active number that can send texts and isn't being released.
2. Otherwise, for a cloud business, the deployment's shared sender, `TWILIO_ALERT_SMS_FROM`. Set it on the admin and the worker: the admin checks it for the Notifications screen, and the worker sends.
3. Otherwise, no sender: the text is held.

Before #55, a cloud business always texted from the shared sender and a self-hosted one from its own number, with no fallback. Migration `0107` refreshes each business's saved context snapshot so the receptionist knows its texting number.

Without the `TWILIO_ALERT_*` account variables, the worker sends through the main `TWILIO_ACCOUNT_SID` account. US numbers that text US phones need A2P 10DLC registration, and so do Canadian numbers that text US phones.

A Canadian number texting Canadian phones needed no registration until September 2026. Twilio's help pages of 2026-09-11 describe a Canadian registration for 10-digit long codes, separate from the US one: a **Canada 10DLC registration** task on each Canadian number's checklist under **Numbers & senders** in Twilio's console, which needs the number's approved compliance profile first. No enforcement date was published on 2026-12-06, so check each Canadian number now: once it's enforced, alerts, appointment texts and replies from **Messages** sent from an unregistered number may not arrive ([Canada's new registration](../research/sms-ai-replies-rules.md#know-canadas-new-long-code-registration)).

## Record what each text cost

After Twilio accepts a text, the worker asks Twilio for its price and segment count, for usage, finance exports and alert billing. Twilio often has no price yet. Since fork PR #44 the worker checks again later through the outbox: after 1 minute, then doubling, 10 times in all, about 17 hours (`packages/domain/src/server/providerPricing.ts`). If there is still no price, it reports a warning, not an error, to PostHog and the logs. A request that fails at Twilio still reports an error.

One known gap: texts sent through the `TWILIO_ALERT_*` account are priced against the main account, where Twilio doesn't find them.

On `develop/sms`, the receptionist's replies to texts count apart from the alert texts, on an allowance of their own (fork PR #338, migration `0187`): none on Free, 150 segments a month on Starter and 500 on Pro, and what each prepaid pack gives for its length, from the brand's `billing.json` ([billing](../billing/README.md#know-the-plans)). Top-ups give none. The usage kind is `ai_sms_segments`; `alert_sms_segments` keeps counting the team's alerts, appointment texts and codes as before. The reply job holds one segment for each text before the receptionist writes, settles it on the reply's segments when it saves the reply, and again on the segments Twilio counted once the price check has them (fork PR #339). A reply that never left, or that Twilio reports failed, gives its segments back; one the carrier didn't deliver keeps them, as Twilio bills it. Once the allowance is used up, replies stop on every plan and the team answers, with today's alert for each text and one a day for the business saying why. No plan bills replies past the allowance: on 2026-12-19 the maintainer chose to stop there for now ([the plan](../roadmap/sms-ai-replies.md#follow-the-plan)). Where the deployment answers texts, **Settings > Usage** meters the replies as **AI SMS replies**, and **Settings > Plan**, the plan cards and the plan comparison name each plan's and pack's allowance, in the four interface languages (fork PR #340). Since fork PR #341, the v1 API's `GET /billing/plans` gives each plan's `included.ai_sms_segments` and whether the deployment answers texts (`text_replies_enabled`), `lobbystack billing plans` adds an **AI replies** column where it does, and the control panel shows each month's billed **AI replies**.

What a reply costs counts as what texts cost, also since fork PR #341: the receptionist's model run for a text (operation `text.reply`) is recorded as `sms_ai`, not as the dashboard's AI as before, and Twilio's price of each reply as `sms_provider`, as for any text, where it used to be left out. The month's roll-up (`unit_economics_rollups`) counts both: the AI cost in `ai_cost_usd`, both in `sms_cost_usd`, and each reply among the outbound texts.

## Check texts on a deployment

- No alerts or appointment texts: for a cloud business without its own texting number, check `TWILIO_ALERT_SMS_FROM` on both services. For a business with a number, check that the number is active and can send texts.
- A reply that stays queued: open it in Messages and read why it was held.
- A text that never reached Messages: find it in Twilio's console, under **Monitor** > **Logs** > **Messaging**, and search the admin's log for its message SID. An `ops.twilio.webhook_invalid` warning names the fields the admin refused. An exception with the operation `twilio.sms` is a failure, under the error ID that Twilio's **Debugger** shows with the admin's answer *(not confirmed)*. A 401 there means the signature didn't match: check `TWILIO_AUTH_TOKEN` and `TWILIO_SMS_WEBHOOK_URL` on the admin.
- `pnpm replacement:sms-consent` checks consent, `STOP` handling, replies to people who texted first, and cross-business isolation against a local stack.
