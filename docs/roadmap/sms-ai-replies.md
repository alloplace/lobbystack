# Let the receptionist answer texts

Texts sent to a business's number land in **Messages**, and the team answers them by hand: the receptionist answers calls and website chats, but never a text ([texts](../features/sms.md)). A design of 2026-12-06 lets it answer them too, off by default for every deployment and every business, so nothing changes until both switch it on.

- **Status:** not started; waiting on the maintainer's 14 decisions below. The design is on the branch `develop/SMS`, with no code. Checked again on 2026-12-13 against `develop/autoresponder`, which is to become the next `develop/r3`: the design still fits, with info packages left out of texts in phase 1, a line of its own about reminder texts, and the migration renumbered `0174` ([what changed](sms-ai-replies-design.md#know-what-the-next-r3-changes)).
- **Effort:** half a day to a day for phase 0, which adds the missing opt-out words for every business. Then 10 to 14 developer days in 4 pull requests for phase 1, Canadian businesses answering Canadian phones; 7 to 12 for phase 2, with info packages by text; and 10 to 15 for phase 3, texters with US numbers, plus weeks of carrier review.
- **The design:** [the full design](sms-ai-replies-design.md) has the flow, the checks before each reply, the database change, every file it touches, interface sketches, the tests, and how each behaviour of today is kept. [The rules for AI replies to texts](../research/sms-ai-replies-rules.md) has the research on carriers, consent, opt-outs, AI labels, privacy, cost and rival products.
- **Why now:** RealInfoBot's website and terms already promise text replies, which the app doesn't give ([open items](../project/open-items.md#do-these-on-the-deployments), item 16).

## Know what it would give

- A text to a business's number gets a short answer from its receptionist within about half a minute, at any hour and in the texter's language, from the same knowledge, services, opening hours and booking rules as its calls and chats. Its first reply says it's the business's AI assistant.
- A business chooses when: always, or only when its opening hours say it's closed.
- The team sees every conversation in **Messages**, with one alert a day per conversation that the receptionist is answering. A reply from the team takes the conversation over; **Resume AI**, or 12 hours of quiet from the team, hands it back. Switching it on leaves the conversations the team wrote in during the last 12 hours with the team.
- The receptionist stays quiet, and the team gets today's **New message needs a reply** alert, whenever it shouldn't answer: switched off, the business open in the hours mode, the team in the conversation, a texter outside Canada, a picture with no words, a cap reached, the plan's texts used up, or a failed reply.
- STOP, START and HELP work as today, before the receptionist sees a text, and "please stop texting me" opts the texter out too.
- Each reply's segments count against the plan's texts.

## Keep what works today

- **Two switches, both off by default:** `AI_TEXT_REPLIES_ENABLED` for the deployment, and **Answer texts** on **Settings** > **Phone Number** for each business. With either off, an incoming text takes exactly today's path: saved in **Messages**, keywords handled, the team alerted.
- **The reply goes out the way the team's replies do,** through `sms.send` and its checks of consent, blocks and the sender, so an opted-out or blocked contact can't get one.
- **New code goes in new files,** and the files at their size ceilings, `handlers.ts` and the domain's `billing.ts`, gain no line.
- [The design's table](sms-ai-replies-design.md#keep-everything-that-works-today) lists each behaviour of today, how it's kept and the test that proves it.

## Build it this way

- **The webhook only saves and queues.** `receiveInboundSms` queues a new job, `sms.answer`, 8 seconds later instead of the alert, so a burst of texts gets one answer and Twilio's 15-second limit never matters.
- **The worker decides, writes and saves.** The job checks whether to answer, runs the receptionist with a new `sms` channel on the last 20 messages, cleans the reply into plain text of at most 4 segments, and saves it under a lock that checks again that nobody else answered. Saving it queues the existing `sms.send`.
- **The agent core learns texts:** an `sms` channel with the written rules rather than the call's, the receptionist's own `smsInstructions` (stored today but unused), and two tools, `optOutOfTexts` and `passToTeam`.
- **The webhook hands back, the job doesn't:** a conversation the team took over goes back to the receptionist when the texter writes after the team has been quiet for 12 hours, checked where the text is saved, as website chats do after 10 minutes. The text tools only note an opt-out or a request for a person, and the job acts on it after the model is done.
- **One migration, `0174`:** `businesses.text_reply_mode` and `messages.answers_message_id`, whose unique index backs a check under the lock that stops a second reply to the same text.
- **Billing on today's meter:** replies count on `alert_sms_segments`, shown as "Texts" instead of "SMS alerts", so no product, meter or price changes. Their model and Twilio costs join unit economics.
- **The guard is changed openly:** the parity manifest's `billing.ai_sms` goes from excluded to required, with a certification of its own.

## Follow the plan

| Phase | What it does | Developer-days | Needs |
| --- | --- | --- | --- |
| 0 | The opt-out words for every business: REVOKE and OPTOUT, "opt out" with its space, ARRÊT with accents folded, AIDE for help; tests and the consent certification | 0.5 to 1 | None |
| 1, PR 1 | The migration and the deployment switch; nothing answers yet | 2 to 3 | None |
| 1, PR 2 | The `sms` channel, the instructions for texts, the two tools, the text cleaner and the AI label | 3 to 4 | PR 1 |
| 1, PR 3 | The `sms.answer` job, its checks, saving and alerts, the **Answer texts** setting, and take-over in **Messages** | 3 to 4 | PR 2 |
| 1, PR 4 | Billing and unit economics, the manifest and its certification, the "Texts" labels, help pages and knowledge bases, and a set of text conversations for the evaluation | 2 to 3 | PR 3 |
| 2 | Per receptionist, the v1 API and the CLI, webhooks for replies, pictures, an alert when carriers filter replies, a cap for the whole deployment, French replies to AIDE, info packages by text as an email or a download link, and asking a texter who books whether they want reminder texts | 7 to 12 | Phase 1 |
| 3 | Texters with US numbers: each business's A2P 10DLC brand, campaign and Messaging Service through Twilio's flow for software companies, Advanced Opt-Out, privacy and terms pages, and a lawyer's read | 10 to 15, plus carrier review | Phase 1 |

Not counted: Canada's registration of each number in Twilio's console, and runs with real models and real phones.

## Switch it on, once it's built

Nothing can be switched on today, since no code exists. Once phase 1 is merged and deployed, the operator:

1. Checks each Canadian number's **Canada 10DLC registration** in Twilio's console ([open items](../project/open-items.md#do-these-on-the-deployments), item 24).
2. Adds a line to the deployment's privacy policy saying texts are answered with an AI provider in the US (decision 13).
3. Sets `AI_TEXT_REPLIES_ENABLED=true` on the admin and the worker, and redeploys both.
4. In each business that wants it, as an owner or admin: makes sure it texts from a Canadian local number of its own, since the shared alert sender never answers; sets its opening hours, if the receptionist is to answer only when it's closed; then chooses when it answers under **Settings** > **Phone Number** > **Answer texts**.
5. Texts the number from a Canadian phone in English and in French, then tries STOP, HELP, a reply from **Messages** and **Resume AI**.

Sending texts to a list of contacts is a separate feature, not part of this one: [send texts to a list of contacts](sms-contact-lists.md).

## Decide these

| # | Question | Recommended |
| --- | --- | --- |
| 1 | Who gets it first? | Businesses whose texting number is a Canadian local number, answering Canadian phones. US phones need each business's own A2P 10DLC registration first, even to answer from a Canadian number, so they wait for phase 3; US, toll-free, UK and Australian numbers don't answer in phase 1 |
| 2 | How is it switched on? | Off by default twice: `AI_TEXT_REPLIES_ENABLED` on the deployment, then each business's own **Answer texts** |
| 3 | When does the receptionist answer? | The business chooses: always, or only when its opening hours say it's closed |
| 4 | How are replies paid for, and what do invoices call them? | Each reply's segments count against the plan's texts, today's "SMS alerts" renamed "Texts" on screen. Starter and Pro pay overage past the allowance; Free and the packs stop there and the team answers. Invoices keep the billing products' names, "Alert SMS", since renaming them alters the billing catalog and takes `pnpm billing apply` on every deployment; rename them with the price review if you'd rather |
| 5 | Is 2 cents a segment the right overage for replies? | Review it first: with Canada's new carrier fees it is below Twilio's cost for Bell and Rogers customers, and a long French reply takes up to 5 segments |
| 6 | When does a conversation the team took over go back to the receptionist? | On **Resume AI**, or when the texter writes after 12 hours with no message from the team. A request for a person keeps it with the team until someone from the team answers |
| 7 | Should the receptionist say it's an AI? | Yes, in the first reply of every conversation and whenever asked: Maine and Utah require it in some cases, California and Colorado add rules on 2027-01-01, and an area code doesn't say where someone lives |
| 8 | May it book appointments by text? | Yes, with the same tools and rules as in chats; cancelling or moving one stays a request to the team |
| 9 | May the parity manifest change? | Yes, openly, in the same pull request as the code: `billing.ai_sms` becomes required with a certification of its own, `unit_economics.non_sms_ai` counts texts' AI costs, and `compliance.twilio_a2p` stays excluded until phase 3 |
| 10 | Where does it merge? | Into `develop/r3`, as one of the named exceptions, behind its switch, as surveys were. It's built on `develop/autoresponder` once that is in `develop/r3`, so its migration follows `0173`; `develop/SMS` holds the design until then |
| 11 | Add the missing opt-out words for every business now? | Yes, as phase 0, before any AI reply: the FCC's rule naming "revoke" and "opt out" has been in force since 2026-11-25. Into both `develop/r2` and `develop/r3`, since both reach production |
| 12 | Who checks Canada's new registration for long codes? | The maintainer, in Twilio's console, for each Canadian number, before switching replies on, and soon in any case: once it's enforced, the alerts, appointment texts and replies those numbers send today need it too |
| 13 | What needs a lawyer or a policy change? | A line in the deployment's privacy policy, saying texts are processed by an AI provider in the US, before phase 1; a lawyer's read, and the US privacy and terms pages, before phase 3 |
| 14 | Which caps? | 8 replies per conversation an hour and 30 a day, and 300 per business a day, fixed in phase 1 and settable later |

## Know the risks

The largest is Canada's new long-code registration: Twilio documents it, but no enforcement date was found, and once enforced it gates every text from an unregistered Canadian number, not only these replies. Next comes the receptionist being wrong in writing: a price or an availability it made up now sits in the customer's phone. The design keeps replies to what the knowledge and tools say, lets the team read every conversation, and keeps traces where the business turns them on. Prompt injection and bot loops are held by treating texts as messages, allowing only the business's own links, the caps and the loop guard. Cost is held by the plan's allowance, the 4-segment cut and the caps. The [full design](sms-ai-replies-design.md#meet-the-rules) has the rest, and [the research](../research/sms-ai-replies-rules.md) the sources.
