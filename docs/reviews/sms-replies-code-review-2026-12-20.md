# Review `develop/sms`: an independent code review

On 2026-12-20, after the verification and the docs and API review of AI replies to texts (fork PRs #359 to #362, [the review before this one](sms-replies-2026-12-20.md)), the maintainer asked for an independent code review of the latest changes, following industry advice, with every defect and change checked, the docs updated, no API call missed, and the concerns raised. Fork PR #363 holds every fix, test and docs change.

## Know how it was done

- **Scope:** `develop/sms` at `2161c8c8` against `develop/locations` at `6479c862`, the merge base: every file the branch changes, in the domain, the worker, the agent core, the dashboard's routes and screens, the control panel, the migrations and the docs.
- **Guidance:** the OWASP Top 10 for LLM applications (2025), above all prompt injection, sensitive information disclosure, excessive agency and unbounded consumption; the OWASP API Security Top 10 (2023), above all object and property level authorization and unrestricted resource consumption; OWASP ASVS 4.0.3 section 8.2.1 on caching sensitive data; WCAG 2.2 success criterion 4.1.3 on status messages; CTIA's messaging principles and Twilio's rules on opt-out words; and Canada's anti-spam law (CASL) with the CRTC's regulations.
- **Each finding was checked against the code** before anything changed: what the code does, the case that goes wrong, and whether a design decision or an earlier ruling covers it. Each confirmed defect in the code then got a test that failed first, and the fix; changed words were read.
- **Every API call:** each route, v1 operation, MCP tool, CLI command and webhook event the branch adds or changes, against its tests, the OpenAPI document, the route catalog, the API page and the docs site in English, French and Spanish.

## Know the answer

The branch is sound in what it set out to do, and none of the findings shows one business's data to another. Two defects were critical, both in the reply job:

- **A retried job could run the model a second time for one text.** A try that stopped while the model wrote, as when the worker restarted or a lease ran out, left nothing behind, so the next try wrote the reply again and its tools could book an appointment or take a message twice. Each run is now marked `writing` just before the model runs (migration `0192`), and only one try can mark it; a try that finds the mark gives the team the conversation instead.
- **A customer could make the model run without end.** The caps per conversation and per business counted only replies sent, and a customer who texted while the receptionist wrote had each reply dropped as `newer_text`, so no cap was ever reached (OWASP's unbounded consumption). The caps now count every reply the model wrote.

Of the other findings, 19 were important and 10 minor, all fixed; 6 were gaps in the docs, all fixed; and one was a question the maintainer answered: appointment texts now name the business's mailing address and phone, for CASL. A row of the table below holds more than one finding where they share a fix. The concerns below need the maintainer's decision or a try on a deployment.

## Know what happened to each finding

| Area | Severity | What the review found | What changed | Test or check |
| --- | --- | --- | --- | --- |
| Replies | Critical | A retried job ran the model again for a text whose first try stopped mid-reply, so its tools could act twice | A `writing` mark before the model runs (`startTextReplyWriting`, migration `0192`); a try that finds it records `interrupted` and gives the team the conversation, told the receptionist may have acted | `job.integration.test.ts`, the worker's `textReplies.test.ts` |
| Replies | Critical | The caps counted only replies sent, so texting while the receptionist wrote ran the model without end | The caps per conversation and per business count every reply the model wrote (`model_used`); the deployment's cap still counts replies sent | `job.integration.test.ts` |
| Replies | Important | Two tries that both passed the save's first check could both save a reply | The outcome replaces only the `writing` mark, and a second save rolls back as `duplicate` | `job.integration.test.ts` |
| Replies | Important | A question followed by a picture went unanswered: the question's job left it to the newer text, and the picture's job stayed quiet as a text of only a picture | `media_only` holds only when no text since the last reply has words (`wordsSinceReply`) | `decide.test.ts`, `job.integration.test.ts` |
| Replies | Important | The loop guard stopped a conversation the team gave back at once, on the replies that stopped it before | It reads only the texts after it last stopped the conversation (`sinceLoopStop`) | `job.integration.test.ts` |
| Replies | Important | A team member's text to the customer from another of their conversations, such as a call's page, didn't count as the team taking over | It keeps the conversation with the team for 12 hours, as a reply from **Messages** does (`teamTextToContactSince`); the team's texts in the text conversation itself stay with its state, so **Resume AI** gives it back at once | `job.integration.test.ts`, `pnpm replacement:text-replies` |
| Replies | Important | The alert for a request for a person said the receptionist told the customer, when its reply didn't go out | The alert says what went out | `job.integration.test.ts` |
| Replies | Important | An alert about a reply whose tools acted didn't say what they did, and one whose save failed lost that they had acted | The alerts name what the tools did (`describeTextReplyActions`), and a failed save keeps `acted`, so the team gets the conversation | `job.integration.test.ts`, the worker's `textReplies.test.ts` |
| Replies | Minor | The once-a-day alerts turned at midnight UTC, in the afternoon in North America | They follow the business's own date | `job.integration.test.ts` |
| Replies | Minor | The cap alerts said the texts wait "until tomorrow", but the caps are rolling windows | "For up to an hour" or "a day" | `job.integration.test.ts` |
| Replies | Minor | The allowance alert told a business on a pack to wait for next month | It names a pack's way to more replies | `job.integration.test.ts` |
| Reply writer | Important | The model worded the reminder question, so it could drop the disclosure or the opt-out line | The writer adds it whole, in the customer's language, after the reply is cut to fit, with the opt-out line, only after a new booking in the business's own calendar under the number texting (`bookedOwnAppointment`) | `textReplyWriter.test.ts`, `textReplies.test.ts`, the golden files |
| Reply writer | Minor | "j'ai" or a clinic's "AI" (insemination) counted as the reply saying it is an AI, so the label was left off | Only words that name an AI assistant count (`SAYS_AI`) | `textReplies.test.ts` |
| Reply writer | Minor | A failed reply counted none of the tokens of the steps that finished, which were paid for | It counts them (`finishedUsage`) | `textReplyWriter.test.ts` |
| Info packages | Important | A text conversation stays open for good, so its package limit, counted over the conversation's life, ran out for good | Only its last day counts, as a call's or a chat's | `offering.integration.test.ts` |
| Info packages | Important | A package link by text could be an `http://` address | Only `https://`, or `http://` on the worker's own machine | The worker's `textReplies.test.ts` |
| Deleting a business | Important | The delete dropped the jobs that ask Twilio to delete texted pictures, and queued none, so Twilio kept them | It queues one for each text with files and keeps those already queued | `businessDeletion.integration.test.ts` |
| API | Important | The traces of replies to texts, which hold the customer's texts, were readable with `calls:read` alone | They need `texts:read` as well: left out of the list, and a 404 alone | `texts.integration.test.ts`, the admin's `routes.test.ts` |
| API | Important | The pictures' route fetched from Twilio on every request with no limit, and let the browser keep a customer's picture an hour | 600 fetches a person and 3,000 a business an hour, then 429; `cache-control: private, no-store` | The route's `route.test.ts` |
| Messages | Important | **Messages** said the receptionist answered a conversation it can't text: a number that isn't a Canadian local one, or the deployment's own | It follows the reply job's number rules (`textReplyNumbersAllowInTransaction`) | `receptionists.integration.test.ts` |
| Home | Important | **Action required** listed every handed-over text conversation while replies were off, when every text is the team's | Only while the receptionist answers its texts, or the customer waits for a person | `receptionists.integration.test.ts` |
| Messages | Minor | The waiting notice said the receptionist told the customer; the waiting notice hid why a reply can't go; neither was read out to screen readers (WCAG 4.1.3) | Honest words; the reason a reply can't go comes first; a `role="status"` region | `live-messages-text-replies.test.tsx` |
| AI settings | Important | A setting that couldn't load looked off, and a click saved the opposite of what was there | It says it couldn't load and offers **Retry** | `text-settings.test.tsx` |
| AI settings | Minor | The French hint for **SMS instructions** gave the receptionist a gender | Neutral words | Read |
| Opt-outs | Important | "Opt out" in two words opted the contact out with no confirmation, since Twilio doesn't take it | One confirmation, as for `ARRÊT` (`smsStopReply`) | `smsConsent.test.ts`, `smsReplies.integration.test.ts`, `sharedSmsSender.integration.test.ts` |
| Opt-outs | Important | A team member who texted an opt-out word to the number their alerts come from kept getting alerts: after `STOP` Twilio refused each one, and after `ARRÊT` or "opt out" they still went out | The word stops their alerts by text from that number (`app.revoke_operator_alert_texts`, migration `0193`) | `smsReplies.integration.test.ts`, `sharedSmsSender.integration.test.ts` |
| Control panel | Minor | A business whose plan includes no replies counted as stopped by them, from the month's first day | Only once it used some | `queries.integration.test.ts` |
| CASL | The maintainer's choice | Appointment texts named the business but not its mailing address or a way to reach it | The address and the phone before the opt-out line, in every language ([SMS](../features/sms.md#put-the-address-and-phone-in-appointment-texts)) | `appointmentNotificationCopy.test.ts`, `senderIdentification.test.ts`, `sharedSmsSender.integration.test.ts`, `cancellationText.integration.test.ts` |
| Docs | Docs | The route catalog's pictures' route, the observability page's reply fields (`textPreference`, `links`, `duplicate`), the variable's fallback, `ai_sms_blocked`'s meaning, Twilio's copies on a deletion request, and the help and knowledge base pages | Each updated | `mint validate`, `mint broken-links`, the help tests, `pnpm help:kb` |

Kept as they are, each a ruling:

- **The settings route checks the switch before the sign-in,** as the other routes behind a switch do; the switch says only that the feature is off.
- **A reply from Messages takes a text conversation over,** as in a website chat, as the design decided.
- **The dashboard's "texted STOP" notice** stays shorthand for every opt-out word, as the review before this one ruled.

## Know the concerns

These need the maintainer's decision, a lawyer, or a try on a deployment. None blocks merging into `develop/sms`.

**Texting rules and the law**

- **Appointment emails** to customers carry no mailing address, no way to reach the business and no way to stop them, which CASL asks of commercial emails too. They predate `develop/sms` ([open items](../project/open-items.md)).
- **The address in texts is the public page's,** published or not, unless the business saved a mailing address for packages. A business working from home may not want its street address in every text, and outside **Autoresponders** there is no field for a post office box. A lawyer should confirm the reading of CASL.
- **Keyword replies name the app,** not the business, when they come from the business's own number.
- **Twilio's handling of punctuation** in its opt-out words ("STOP." or "Optout!") isn't documented; try it on a deployment.
- **A plain-language opt-out,** such as "Please stop texting me", rests on the model calling its tool (`optOutOfTexts`). `pnpm text:eval` tries one in English and one in French; one the model misses is answered as any other text, and the customer stays subscribed until the team notices.
- **No emergency guidance:** no rule, for texts, calls or chats, tells the receptionist what to say to someone in danger, such as to call 911.
- **Proof of consent** is the consent events, with how and when the customer agreed but not the words. For a yes given by text, the question and the answer stay in the conversation only until its texts' words expire, after 365 days.

**Security and abuse**

- **A spoofed sender number** is taken as the customer. The replies go to the real number, so a spoofer reads none of them, but where the business lets texts change appointments (phone match and facts), someone who sends from a customer's number and knows one fact about the appointment, such as its day, can cancel or move it.
- **A customer's text can shape one alert's words:** the alert for a request for a person carries the receptionist's summary of what the customer needs, up to 200 characters, so a text can push words meant to mislead the team into it. The alert says it comes from someone texting; the other alerts carry no customer words.
- **The link cleaner checks web addresses only:** a phone number or an email the model makes up passes.
- **The pictures' hourly limits,** 600 a person and 3,000 a business, are a judgment; nothing measured them.
- **Twilio keeps the texts' words** in its message logs beyond the app's retention; the app has Twilio delete only the pictures and files ([operations](../deployment/guide/part-7-operations.md)).

**Behavior worth a decision**

- **Replies come from the business's newest number,** not the number the customer texted, when a business has more than one.
- **The team's texts in a conversation no receptionist answered** keep it with the team when **Answer texts**, or a receptionist's own switch, goes on, but not when the deployment's switch goes on or a texted code moves the conversation to a receptionist that answers: the receptionist then answers the customer's next text unless someone uses **Take over**.
- **The caps now count replies written, sent or not,** which is stricter than the 20 an hour and 50 a day per conversation and 300 per business the maintainer set for replies; the alternative would bring back the unbounded runs.
- **A try that stopped mid-reply is lost,** and the team gets the conversation rather than a reply, since nobody knows what the model did.
- **Replies can pass the allowance** by a few segments: each reply holds one segment before it is written and may use up to four, so the last replies written at once go past its end, as the deployment's cap can by a few replies.
- **The allowance resets on the UTC month,** not the business's own.
- **The invitations to text,** on signs and pages, stay after the allowance is used up, when texts wait for the team.
- **A phone no business knows** that texts `ARRÊT` or "opt out" to the shared sender gets a confirmation each time; `STOP` is Twilio's to answer.
- **An opt-out texted to any of a business's numbers stops that phone's alerts from the business,** though the alerts come only from its newest number.
- **`START` doesn't bring alert texts back:** the person agrees again on **Notifications**.
- **"Send a text" on a desktop** does nothing without a texting app.

**Tests and operations**

- **`pnpm text:eval` on a real model** is the maintainer's to run, and `AGENTS.md` asks for it before a change to what the receptionist texts, as this one makes to the reminder question and the AI label.
- **No browser test** covers the text screens; the component tests do.
- **Four of the branch's constraints were added to existing tables without `NOT VALID`:** `billing_pack_plans_top_up_ai_sms` (migration `0187`), `info_package_deliveries_channel_check` and `info_package_deliveries_shared_in_conversation` (`0191`) and `text_reply_runs_outcome_check` (`0192`). Each locks its table while every row is checked: fine on today's sizes, worth knowing before a large table.
- **`text_reply_runs` is never pruned,** one row for each text the job looked at.
- **Reasoning models** can spend a step's 4,000 output tokens on reasoning and write nothing, which ends as `empty_reply` and leaves the text to the team.

## Know what's left

- The maintainer: the email question in open items, `pnpm text:eval` on a real model, and a try on a deployment with a Canadian local number ([open items](../project/open-items.md#test-these)).
- Anything later on `develop/sms` goes through the same flow: one pull request at a time into the branch, with CI and the gate green.
