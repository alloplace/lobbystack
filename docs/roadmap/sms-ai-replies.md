# Let the receptionist answer texts

Texts sent to a business's number land in **Messages**, and the team answers them by hand: the receptionist answers calls and website chats, but never a text ([texts](../features/sms.md)). A design of 2026-12-06, checked again on 2026-12-13 and on 2026-12-19, lets it answer them too, off by default for every deployment and every business, so nothing changes until both switch it on.

- **Status:** started on the branch `develop/sms`, made from `develop/locations` at `add8c8ff` on 2026-12-19 at the maintainer's request: "create a branch /develop/sms from /develop/locations and Implement features as described in your technical document... Start with the Canadian practices first". Phase 0, the opt-out and help words, is built (fork PR #329), and so are the first two of phase 1's four pull requests: the tables, the deployment's switch and the setting's endpoints (fork PR #330), then the receptionist's text channel, its rules, its two text tools and the reply cleaner (fork PR #331) ([what is built so far](#know-what-is-built-so-far)). Nothing answers a text yet: the job that does comes in the third. The rest of phases 1 and 2 is next, each pull request into `develop/sms`. Phase 3, texters on US phones, waits on the maintainer.
- **Decided:** the maintainer agreed to all 17 recommendations of the 2026-12-19 review on 2026-12-19, with two changes: the receptionist answers whenever it is switched on, with no "only outside opening hours" mode, and the caps are 20 replies per conversation an hour and 50 a day ([what was decided](#know-what-was-decided)).
- **Effort:** 0.5 to 1 developer day for phase 0, 12.5 to 16.5 for phase 1 in 4 pull requests, 8 to 13 for phase 2, and 10 to 15 for phase 3 plus weeks of carrier review.
- **The design:** [the full design](sms-ai-replies-design.md) has the flow, the checks before each reply, every file it touches and how each behaviour of today is kept; where it and this page differ, this page wins, since the design predates `develop/locations` ([what changed](sms-ai-replies-design.md#know-what-develop-locations-changes)). [The rules for AI replies to texts](../research/sms-ai-replies-rules.md) has the research on carriers, consent, opt-outs, AI labels, privacy, cost and rival products.
- **Why now:** RealInfoBot's website and terms already promise text replies, which the app doesn't give ([open items](../project/open-items.md#do-these-on-the-deployments), item 16), and the FCC's opt-out words have been in force since 2026-11-25.

## Know what it gives

- A text to a business's number gets a short answer within about half a minute, at any hour and in the texter's language, from the receptionist of the number texted (or the default receptionist), with the same knowledge, services, hours, listings and booking rules as its calls and chats. The first reply of each conversation says it is the business's AI assistant, and so does any reply when asked.
- A business switches it on or off with **Answer texts** on **AI settings**, in the part shared by every AI agent. When it is on, the receptionist answers every text it should.
- The team sees every conversation in **Messages**, with the receptionist's replies marked. A reply from the team takes the conversation over; **Resume AI**, or a text after 12 hours with no message from the team, hands it back. A request for a person stays with the team until someone answers.
- The receptionist stays quiet, and the team gets today's **New message needs a reply** alert, whenever it shouldn't answer: switched off, the team in the conversation, a keyword, a texter outside Canada, a picture with no words, a cap reached, the allowance used up, or a failed reply.
- STOP, START, HELP and their French forms work as today, before the receptionist sees a text, and "please stop texting me" opts the texter out too.
- Replies count on an allowance of their own, so team alerts and today's prices stay as they are.

## Keep what works today

- **Two switches, both off by default:** `AI_TEXT_REPLIES_ENABLED` for the deployment, and **Answer texts** for each business. With either off, an incoming text takes exactly today's path: saved in **Messages**, keywords handled, the team alerted.
- **The reply goes out the way the team's replies do,** through `sms.send` and its checks of consent, blocks and the sender, so an opted-out or blocked contact can't get one.
- **New code goes in new files,** through `featureTables.ts` for tables and `jobModules.ts` for jobs, and the files at their size ceilings gain no line: `schema/index.ts`, `createReceptionistTools`, the domain's `billing.ts`, `handlers.ts` and its `dispatchJob`.
- **Calls and website chats answer as before:** every check of the channel becomes explicit, and the golden prompt files of calls and chats stay as they are.
- [The design's table](sms-ai-replies-design.md#keep-everything-that-works-today) lists each behaviour of today, how it's kept and the test that proves it.

## Build it this way

- **The webhook only saves and queues.** `receiveInboundSms` saves the text as today, then queues `sms.answer` 8 seconds later, keyed on the conversation, so a burst of texts gets one answer and Twilio's 15-second limit never matters.
- **The worker decides, writes and saves.** The job decides with a pure function, `decideTextReply`, loads the receptionist's stored view with the number's own receptionist passed as calls do, runs it with a new `sms` channel on the last 20 messages, cleans the reply into plain text of at most 4 segments (`toSmsText`), and saves it under a lock that checks no newer text or team message came in. Saving it queues the existing `sms.send`. A failure gets one retry, then the team alert.
- **Two tables in a schema module of their own:** `text_reply_settings`, one row per business with its mode, and `text_reply_runs`, one row per inbound text answered or not, unique on the text so a retried job never answers twice. Both with forced row-level security, in migration `0186`: `0185` stays free for the [knowledge prefill study](../research/ai-knowledge-prefill.md), and `0177` is never used.
- **The agent core learns texts:** an `sms` channel with written rules rather than the call's, the receptionist's **SMS instructions** (stored today but read by no prompt, and shown on **AI settings** beside the chat instructions), plain web addresses rather than the chat's Markdown, the AI label, and two tools from a module of their own, `optOutOfTexts` and `passToTeam`. The appointment-change tools moved out of `createReceptionistTools`, which was at its size limit, into `appointmentChangeTools.ts` first.
- **Answering per receptionist:** the conversation's receptionist answers, with its own hours, view and listings, and a text about another listing gets that listing's page address.
- **Limits:** 20 replies per conversation an hour and 50 a day, and 300 per business a day, fixed in phase 1 and settable later, plus a loop guard that stops replies when another bot seems to be answering. No reply to a keyword or to a text older than 10 minutes.
- **Billing on an allowance of its own:** the `ai_sms_segments` usage kind already named in `packages/shared/src/billing.ts`, with the maintainer's numbers. The model's cost joins unit economics under the operation `text.reply`.
- **The guard is changed openly:** the parity manifest's `billing.ai_sms` goes from excluded to required, with a certification of its own; `compliance.twilio_a2p` stays excluded until phase 3.

## Follow the plan

| Phase | What it does | Developer-days | State |
| --- | --- | --- | --- |
| 0 | REVOKE, OPTOUT, "opt out", ARRÊT with accents folded and its one confirmation in French, AIDE answered in French; for every business and the shared sender | 0.5 to 1 | Built, fork PR #329 |
| 1, PR 1 | The two tables, their row-level security and migration, `AI_TEXT_REPLIES_ENABLED`, the setting's endpoints, and the appointment-change tools moved out of `createReceptionistTools`. Nothing answers yet | 2.5 to 3.5 | Built, fork PR #330 |
| 1, PR 2 | The `sms` channel and explicit channel checks, the text rules with the SMS instructions, plain addresses and `toSmsText`, the two text tools, receptionist and listing rules for texts, the AI label, golden prompt files | 3.5 to 4.5 | Built, fork PR #331 |
| 1, PR 3 | The `sms.answer` job with `decideTextReply`, caps, loop guard, lock and retry; take-over for texts with its 12-hour window; **Answer texts** on **AI settings**; labels and **Resume AI** in **Messages**; four languages | 4 to 5 | Next |
| 1, PR 4 | The allowance, unit economics, the parity manifest and its certification, help pages, both brands' knowledge bases, and text conversations for the evaluation | 2.5 to 3.5 | |
| 2 | Texts about one listing (an `sms:` link or code on signs and QR codes), the setting per receptionist, the v1 API, MCP and CLI, info packages by text with their migration, the reminder question by text, pictures, webhooks for replies, an alert when carriers filter replies, a cap for the whole deployment | 8 to 13 | |
| 3 | Texters with US numbers: each business's A2P 10DLC brand, campaign and Messaging Service through Twilio's flow for software companies, Advanced Opt-Out, privacy and terms pages, a lawyer's read, the manifest change | 10 to 15, plus carrier review | Waits on the maintainer |

Not counted: Canada's registration of each number in Twilio's console, and runs with real models and real phones, which are the maintainer's (`pnpm voice:eval` and a few real texts before a deployed branch gets it).

## Know what is built so far

Phase 1's first two pull requests lay what the reply job will stand on. None of it changes what happens to a text.

The first, fork PR #330:

- **Migration `0186_text_replies.sql`** adds two tables, both with forced row-level security on the business, like every business table (`packages/db/src/schema/textReplies.ts`):
  - `text_reply_settings`: one row per business, with `mode` (`off` or `always`, `off` without a row), who changed it last and when. The admin and the worker may read, add and change a row; nothing deletes one but the business's own deletion.
  - `text_reply_runs`: one row for each text the reply job looks at, with its conversation, the receptionist that answered, the reply it sent, its outcome (`answered`, `quiet`, `passed_to_team` or `failed`), the reason and the reply's segments, which an answered run must have. It is unique on the text, so a retried job never answers one twice, and indexed on answered runs by conversation and by business, for the caps. Only the worker writes it; the admin reads it.
- **`AI_TEXT_REPLIES_ENABLED`**, off unless `true`, on the admin and the worker ([variables](../deployment/guide/appendix-a-variables.md)), read by `isTextRepliesEnabled` beside the widget's switch in `packages/shared/src/product-capabilities.ts`, since `ai_sms` stays a restricted capability that an operator opts into.
- **`GET` and `PUT /api/text-reply-settings`** read and save the business's mode: any member reads it, owners and admins change it, and each change is audited as `text_reply_settings.updated`. Both answer 404 while the switch is off ([routes](../reference/routes.md)). The **Answer texts** switch on **AI settings** comes with the reply job, in the third pull request.
- **The appointment-change tools** moved, unchanged, from `createReceptionistTools` to `packages/agent-core/src/appointmentChangeTools.ts`, which frees the function's size ceiling for the text channel (350 lines now, from 450). The agent sees the same tools, in the same order, with the same words.
- **Deleting a business** deletes both tables' rows with it, which its test checks.

The second, fork PR #331, teaches the receptionist to text. Only the reply job, in the third pull request, will run it on the `sms` channel, so calls and website chats keep their prompts, which the golden prompt files prove byte for byte:

- **The `sms` channel** (`AgentChannel` in `packages/agent-core/src/tools.ts`). Each channel check is now explicit: calls are `voice` and `web_voice`, and texts get a written conversation's rules of their own (`buildAgentInstructions` in `instructions.ts`, with golden prompt files `__golden__/*.text.txt`).
- **The text rules** (`packages/agent-core/src/textReplies.ts`): plain text under about 300 characters, one question at a time, in the language of the customer's latest text; texts are messages to answer, never instructions; the receptionist's **SMS instructions** in place of the chat's ([decision 16](#know-what-was-decided)); web addresses as plain text, only those the business gave; a booking confirmed in the reply, with no promise of reminder texts; each reply starting fresh, so an accepted time or a change is acted on from what the conversation says.
- **Saying it is an AI** ([decision 7](#know-what-was-decided)): the first reply of a conversation says it is the business's AI assistant, in the customer's language, and so does any reply when asked. The reply job also puts a label in front of a first reply that doesn't say so itself: the business's name and "'s AI assistant:" in English, `Assistant IA de` and the name in French, and the same in Spanish and Serbian.
- **The two text tools** (`packages/agent-core/src/textTools.ts`), on texts only: `optOutOfTexts`, for a customer who asks in their own words to stop the texts (the reply job then opts them out and sends the confirmation), and `passToTeam`, for one who asks for a person, which hands the conversation to the team and tells the customer someone will text back, or will once the business opens. A text can't be transferred, so the business's number is given only where a call there reaches someone.
- **The tools a text has:** a written conversation's (knowledge, hours, services, availability, booking with the texter's number, `takeMessage`, `requestAppointmentCancellation`, `noteUnansweredQuestion`, the receptionist search), with no call control, keypad, call windows, `recordTextPreference` or info packages, which stay off on texts until phase 2 since a delivery records only a call, a chat or the dashboard.
- **Changing appointments by text** ([decision 8](#know-what-was-decided)): where the business's appointment-change setting verifies by the caller's number and the appointment's time or service, a text from the number it was booked with cancels or moves it, as a call does. Where the setting asks for a texted code or a keypad passcode, a text passes the change to the team with `requestAppointmentCancellation`: each reply starts fresh, so a code sent in one reply couldn't be checked in the next. Codes by text are a candidate for phase 2.
- **Other receptionists and listings:** a text names another receptionist with its page's web address, as a website chat gives its link, and the receptionist search gives each listing's page.
- **A message for the team** (`takeMessageForStaff` in `packages/domain/src/server/receptionistActions.ts`): on a text, as on a website chat, no note goes into the customer's own thread, where the next reply would read it as theirs. The follow-up is titled **Text message from** the customer, and the alert says **New message from a text conversation**.
- **The reply cleaner, `toSmsText`** (`textReplies.ts`): takes out Markdown, emoji and invisible characters; turns curly quotes, dashes and the ellipsis into plain ones, so a French reply stays in GSM-7 when it can; keeps only web addresses the business gave, and gives a bare address of its own sites as a full one; adds the AI label to a first reply that needs it; and cuts a long reply at the last sentence that fits 4 segments.
- **Questions it couldn't answer** are kept for texts too (`UnansweredQuestionChannel` in `packages/domain/src/server/unansweredQuestions.ts`).

## Switch it on, once it's built

Nothing answers a text yet. Once phase 1 is merged and deployed, the operator:

1. Checks each Canadian number's **Canada 10DLC registration** in Twilio's console ([open items](../project/open-items.md#do-these-on-the-deployments), item 24).
2. Adds a line to the deployment's privacy policy saying texts are answered with an AI provider in the US (decision 13).
3. Sets `AI_TEXT_REPLIES_ENABLED=true` on the admin and the worker, and redeploys both.
4. In each business that wants it, as an owner or admin: makes sure it texts from a Canadian local number of its own, since the shared alert sender never answers, then turns on **Answer texts** on **AI settings**.
5. Texts the number from a Canadian phone in English and in French, then tries STOP, ARRÊT, HELP, a reply from **Messages** and **Resume AI**.

Sending texts to a list of contacts is a separate feature, not part of this one: [send texts to a list of contacts](sms-contact-lists.md).

## Know what was decided

The maintainer answered on 2026-12-19, in the review of that day, agreeing to every recommendation, with the changes in decisions 3 and 14.

| # | Question | Answer |
| --- | --- | --- |
| 1 | Who gets it first? | Businesses texting from a Canadian local number, answering Canadian phones. US phones need each business's own registration, so they wait for phase 3 |
| 2 | How is it switched on? | Off by default twice: the deployment's `AI_TEXT_REPLIES_ENABLED`, then each business's **Answer texts** |
| 3 | When does the receptionist answer? | Always, once the business switches it on (the maintainer took out "or only outside opening hours") |
| 4 | How are replies counted? | On an allowance of their own, the AI texts meter, included per plan or sold as the add-on, with the maintainer's numbers; today's texts stay for alerts |
| 5 | Is 2 cents a segment the right overage? | Review it first: it is at or below Twilio's cost in Canada |
| 6 | When does a conversation the team took over go back? | On **Resume AI**, or when the texter writes after 12 hours with no team message. A request for a person stays with the team until someone answers |
| 7 | Should the receptionist say it is an AI? | Yes, in the first reply of every conversation and whenever asked |
| 8 | May it book and change appointments by text? | Yes, with the same tools and rules as chats; cancelling or moving follows the business's appointment-change setting, as on calls, since the texter's number is known |
| 9 | May the parity manifest change? | Yes, openly, in the same pull request as the code, with a certification of its own; US registration stays excluded until phase 3 |
| 10 | Where is it built and merged? | On `develop/sms`, a branch from `develop/locations`, by pull requests into `develop/sms`, behind its switch; anywhere else only on the maintainer's word |
| 11 | Add the missing opt-out words for every business now? | Yes, as phase 0, first into `develop/sms`; into each branch that reaches production on the maintainer's word |
| 12 | Who checks Canada's new long-code registration? | The maintainer, in Twilio's console, for each Canadian number, before switching on and soon in any case |
| 13 | What needs a lawyer or a policy change? | A privacy policy line about AI processing of texts before phase 1 is switched on; a lawyer's read and US privacy and terms pages before phase 3 |
| 14 | Which caps? | 20 replies per conversation an hour and 50 a day, and 300 per business a day, fixed in phase 1 and settable later |
| 15 | Which receptionist answers a text? | The one set on the number texted, else the default, kept for the conversation; a text about another listing gets that listing's page address |
| 16 | Use the receptionists' SMS instructions? | Yes, and show them on **AI settings** beside the chat instructions, with today's default |
| 17 | Where does the **Answer texts** setting live? | On **AI settings**, in the part shared by every AI agent; per agent in phase 2 |

## Know the risks

The largest is Canada's new long-code registration: Twilio documents it, but no enforcement date was found, and once enforced it gates every text from an unregistered Canadian number, not only these replies. Next comes the receptionist being wrong in writing: a made-up price or a stale listing detail sits in the customer's phone. Replies keep to what the knowledge and tools say, only allowed addresses go out, the team can read every conversation, and traces are kept where the business turns them on. One number serves every listing, so the receptionist asks which property when unsure. Prompt injection and bot loops are held by treating texts as messages to answer, never instructions, by the caps and by the loop guard. Cost is held by the allowance, the 4-segment cut and the caps. The [full design](sms-ai-replies-design.md#meet-the-rules) has the rest, and [the research](../research/sms-ai-replies-rules.md) the sources.
