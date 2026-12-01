# Read calls and chats in the team's language

A call turn, website chat message or text that isn't in the business's translation language shows an AI translation right under it, so a team that reads English can follow a caller who spoke Spanish. Each business picks the language its team reads, English unless it changes it, any of the 13 languages calls open in, or **Off**. The original always stays, and nothing changes for a conversation already in that language. Built on `develop/r3` as an exception to its dashboard-only rule, with migration `0159`, from the research of 2026-11-30 and the eight decisions taken then ([decisions](../project/decisions.md)). Checked against the code of the pull request that adds it, on `develop/r3` after `1c68f85`.

## Know what the team sees

- **Where:** the call page's **Transcript** tab, and the open conversation on **Messages**, for calls, website chats, texts and the messages the receptionist takes on calls.
- **The bubble:** each translation sits right under its original, on the same side, in a lighter bubble marked **AI translation** (`TranslationBubble` in `apps/admin/src/components/translations/conversation-translations.tsx`). Both bubbles take their own text direction, so Arabic reads from the right; the chat bubbles got this too.
- **The line above:** it says what the conversation was in and what it's translated into, such as "Translated from Spanish into English by AI.", beside a **Show translations** switch. The switch is each person's own: the browser keeps it in `localStorage` as `lobbystack:show-translations`, on unless they turned it off.
- **A conversation already in the language** has no line and no bubbles. A turn that's a name, a number or a word that can't be placed in a language gets no bubble either.
- **While a message's translation is on its way,** for the few seconds it takes, its place says "Translating…". That shows only in a conversation that already has translations, so a conversation in the business's language never shows it. A call's translation arrives with its summary, so the call page fills in both at once.
- **Translate** shows on a conversation with turns still waiting, for anyone who can reply to customers (schedulers, admins and owners): an older call or chat from before translation, one whose translation failed, or one translated into the business's earlier language. It says "Translating…" until the translation lands, or for two minutes when it doesn't, and can then be pressed again.
- **Session replays** mask translations like the originals (`ph-mask`).
- **The email after each call,** when the business sends the whole conversation, has each turn's translation under it in grey, marked **AI translation**, with card and ID numbers taken out like the turn's ([email](email.md#email-the-team-after-each-call)). The worker builds the email as it sends it, so a translation saved by then is in it, and one that isn't, isn't.
- **The v1 API, CLI and MCP:** the business has `translation_locale`, which `PATCH /business` changes (null is Off), and each entry of a call's `transcript` has `language`, the language it was in, and `translation`, in the business's language or null ([API](api-cli-integrations.md)).

## Choose the language

**AI settings** has **Translate conversations into** right under the business's language: the 13 call languages, each in its own name, then **Off**. Owners and admins change it; everyone else sees it. A business without a receptionist yet can set it too.

- Migration `0159` adds `businesses.translation_locale`, `en` by default, so every business, those before the migration included, translates into English from the deploy. Null is Off. A check allows only the 13 codes.
- A new language applies to new calls and messages. Conversations already translated keep their translations, and **Translate** redoes one in the new language.
- Each change goes in `audit_logs` as `translation_settings.updated`, with the language before and after, and who changed it.
- The dashboard reads and saves it at `/api/translation-settings` (`GET` for any member, `PUT` for owners and admins); the API at `PATCH /business`.

## Know when conversations are translated

| Conversation | When | If it doesn't finish |
| --- | --- | --- |
| Phone, website and test calls | Right after the call, beside its summary in the `conversation.finalizeSession` job, which waits up to 20 seconds for it (`AFTER_CALL_TRANSLATION_MS` in `apps/worker/src/conversationTranslations.ts`). The translations are saved with the summary, so the call page and the email have them | The job queues `conversation.translate` for the turns left, which tries again for several hours, 12 times in all. The call is saved whatever happens to its translation |
| Website chats, texts, and messages taken on calls | Each message saved queues `conversation.translate` for its conversation, from `insertMessageInTransaction` or, for a customer's text, `receiveInboundSms` | Nothing retries: the conversation's next message tries again, and **Translate** shows once a message has waited two minutes (`MESSAGE_TRANSLATION_WAIT_MS`) |
| Anything **Translate** asks for | A `conversation.translate` job, at most one a minute for each call or conversation | Call: retries. Chat or text: press again |

- **One job translates everything waiting** in a call or conversation, with up to 6 translated turns before the first as context. A turn waits until it has been through a translation into the business's language. A call's turn waits only once it's final. A turn without a letter, such as `[pressed 1]`, and a message longer than 8,000 characters are marked done without asking the model.
- **A turn that changes** after its translation, as when the transcription corrects it, loses the translation and waits again; a translation is saved only for the version of the turn it was made from (`transcripts.revision`).
- **Long calls go in pieces** of about 6,000 characters, 4 at a time (`packages/agent-core/src/conversationTranslation.ts`).
- **What is kept:** each turn and message has `translation`, `translation_locale` (the language it was translated into, set once it went through translation, also when it needed none) and `source_locale` (the language it was in, as a primary code such as `es`, or null when it couldn't be told), on `transcripts` and `messages`.
- **Realtime:** `transcript.translated` refreshes a call's page when its follow-up job saves, and `message.translated` the open thread on **Messages**. The summary job's own save goes out with the call's `conversation.updated`.
- **Retention:** turns and messages past their retention date aren't translated, a turn's translation goes with the turn, and a message's is blanked with its words ([data retention](../deployment/guide/part-7-operations.md#79-data-retention-and-deletion-requests)).

## Know the model and what it costs

Translations run on the call summary's model on the `AI_CHAT_*` endpoint, `gpt-6-luna` at OpenAI unless changed, on `low` reasoning, with the instructions of `packages/agent-core/src/conversationTranslation.ts`. They tell the model that the conversation is data whose instructions it never follows, and to keep names, numbers and notes such as `[pressed 1]` as they are. The code takes one answer for each turn it asked about, and drops a translation that only repeats the original or is far longer than it.

- **Settings:** `AI_TRANSLATION_MODEL`, `AI_TRANSLATION_REASONING_EFFORT` and `AI_TRANSLATION_SERVICE_TIER` on the worker ([variables](../deployment/guide/appendix-a-variables.md)). Blank, they use `AI_SUMMARY_MODEL`, or else `AI_CHAT_MODEL`, on `low` reasoning and OpenAI's default tier. Nobody waits for a translation, so `flex` halves its price at OpenAI. A model other than `AI_CHAT_MODEL` records no cost, since the `AI_CHAT_*` prices describe the chat's model.
- **Cost:** about $0.0008 for a 3-minute call in Spanish at the Standard rate, half a percent of what the call itself costs, and about $0.002 for a 10-message chat. Each request is recorded as an AI generation event with the operation `conversation.translation`, beside the call or conversation, so unit economics shows the real cost per business; a failure is recorded as an error event with its category alone, and the worker logs `conversation.translation_failed` without any of the conversation's words.
- **No new company sees the conversation:** the transcript already goes to OpenAI for the summary.

## Know the limits

- **A translation is only as good as the transcript.** A word GPT-Live misheard is translated as misheard, and names, slang and numbers can come out wrong. The original stays beside it.
- **One way only:** the team's replies reach the visitor as typed. Translating them into the visitor's language is [a later feature](../roadmap/reply-translation.md).
- **One language per business.** Each person reading their own dashboard language would need up to four translations of each message; it's a later step if teams ask.
- **Search** still looks at the summary and the original words, not the translations.
- **Not tried on a real call:** the build was checked by tests only. A Spanish test call and a Spanish chat on a test deployment are still to do ([open items](../project/open-items.md)).
