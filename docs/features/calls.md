# Understand phone and browser calls

OpenAI's GPT-Live speaks with every caller. Phone calls reach it through a Twilio Elastic SIP trunk; browser calls from the website widget, the dashboard's test call and demos reach it over WebRTC. The admin starts each call and the worker runs it. [The voice runtime](../voice/runtime.md) is the full reference, and [testing voice changes](../voice/testing.md) says how to check a change. This page sums up what the fork changed and what hasn't been tried on a real line. Checked against `main` at `62517d2`, with the changes of fork PRs #84, #96, #97, #98, #99 and #100.

## Follow a call

1. A phone call arrives at OpenAI through the SIP trunk, and OpenAI posts `live.transport.incoming` to the admin's `/api/webhooks/openai/live`. A browser call asks the admin's `/api/voice/live/session`.
2. The admin finds the business by the dialled number (or the widget key), checks the plan's minutes, loads the business's context snapshot, records the call and accepts it with the business's instructions.
3. The admin hands the call to the worker at `/internal/live/attach`. Since fork PR #99, it has answered a phone call's webhook by then, so a worker that's slow to load the business no longer makes OpenAI deliver the webhook again. The worker opens the session's control connection and runs the call: it answers GPT-Live's delegated requests with the agent core (`packages/agent-core`), takes keypad presses, enforces the time limit, and finishes the call with a transcript and a summary, which queues the [email after each call](email.md#email-the-team-after-each-call) for those who turned it on. Since fork PR #80, the transcript leaves out the sounds GPT-Live's transcription marks in square brackets, such as `[tongue click]`, and keeps the worker's own notes, such as `[pressed 1]`.

Since fork PR #129 a business can have several receptionists. The admin also finds the receptionist that answers: the dialled number's (`app.resolve_receptionist_by_phone`), or for a browser call the page's or the widget key's, or the one a test call picks under **Receptionist for test calls**. A paused or archived one's calls go to the default receptionist. The call then runs with that receptionist's view of the snapshot, its greeting, language, transfer, booking and the articles it may use, and the call records it ([receptionists](receptionists.md)).

Only three admin routes must be reachable from the internet for calls and texts: `/api/webhooks/openai/live`, `/api/webhooks/twilio/sms` and `/api/webhooks/twilio/status`. The worker only connects out.

## Open calls with a recorded greeting

GPT-Live sometimes ignores the greeting in a call's starting history: it greeted on 8 of 15 phone calls and 16 of 25 browser calls in October. The worker's fallback waits 4 seconds before asking again, so some callers heard nothing for several seconds. A phone caller who heard nothing often said "Hello?", which stopped the fallback, and GPT-Live answered the hello without the greeting or the notice after it. That was the reported "no greeting until the caller says hello", more often on the first call after a quiet spell.

With `LIVE_RECORDED_GREETING=true` on the admin (fork PR #45), a browser call opens with a recording of the business's greeting instead. The worker records the greeting during the first call, keeps it in Redis for a week after the last call that played it, and plays it on later calls. Since fork PR #52 it plays on the caller's first audio, or 3 seconds after the session starts, so it no longer plays before the caller's browser connects, and the widget shows it as the first caption.

Since fork PR #96, phone calls open with the recording too:

- **When it plays:** on the caller's first audio, which on a phone call reaches the worker as soon as it connects, or 1 second after the worker connects without it, so a late worker still opens with the recording.
- **A caller who speaks first** doesn't get the recording played over them. The worker tells GPT-Live to say the whole opening before it answers, so the caller still hears the greeting and the notice. A sound on the line, such as `[static]`, doesn't count as speaking.
- **Recorded ahead:** with `LIVE_RECORDED_GREETING=true` on the worker too, the worker records a business's opening when its snapshot refreshes, and checks every active business with a phone number once a day and when it starts, so the first call after a greeting change, or after a week without calls, still opens with the recording. Without it, that call opens with the greeting command, as before.
- **Turn it off for phone calls only** with `LIVE_RECORDED_GREETING_PHONE=false` on the admin. `LIVE_RECORDED_GREETING=false` turns it off for both.

Since fork PR #139, recorded greetings are on unless `LIVE_RECORDED_GREETING=false`. Until then they needed `LIVE_RECORDED_GREETING=true` on the admin and the worker, and a deployment that never set it, such as one made with the Railway template or `devops/bootstrap.mjs`, opened every call with the greeting command, which GPT-Live ignored on about one browser call in three: the owner making a test call then often heard nothing until they spoke. Also since fork PR #139:

- **Every receptionist's opening is recorded ahead,** whether or not the business has a phone number. Each refresh of a business's snapshot queues one `live.recordGreetings` job for that business on the worker's maintenance queue, which records the opening of each active receptionist that has no recording yet, in that receptionist's own words and language. The daily check goes through every active receptionist of each business with a phone number. A paused receptionist's calls go to the default one, so its opening isn't recorded.
- **The dashboard's test call gets its recording first.** As the dashboard opens, and when the receptionist beside **Test Call** changes, it asks `POST /api/test-call/greeting` about that receptionist's recording, and a missing one is recorded then. A test call started while it's being recorded shows **Connecting** until it's ready, for 15 seconds at most, then opens without it, with the greeting command. Only owners and admins, who make test calls, ask.
- **One recording at a time:** a worker marks an opening it's recording in Redis (`:recording` next to the recording's key, for 2 minutes), so another worker, or the call that comes next, doesn't record it again.

Since fork PR #97, GPT-Live records the opening itself, in a short session with the calls' voice and the business's instructions, instead of OpenAI's speech model, which shuts down on 2027-01-06. A recording is kept only when GPT-Live's transcript matches the opening, so the notice is never cut short. The worker tries up to three sessions, and after three failures waits 30 minutes before trying that opening again. After the deploy every opening is recorded again, since a recording's key names how it was made.

Since fork PR #98, the spoken greeting that a call without a recording relies on is sturdier:

- **On time:** the worker asks GPT-Live for the greeting 4 seconds into the call by the call's own clock, so a worker that connected late no longer adds its delay. A worker that connected after OpenAI's 3-second replay asks a second after it connects, once the replay shows nobody was speaking.
- **A caller who speaks first** hears the whole opening before the answer, as on a call with a recording.
- **A request OpenAI refused** because the call's session hadn't started yet goes out again 4 seconds after it starts.

On 2026-10-30, the first phone call to the demo after two and a half quiet hours opened with the recording: the worker sent it 0.34 seconds after it attached, GPT-Live played it at 0.56 seconds, and the caller, who said "Hello?", heard the whole opening and the notice.

To check a call, the worker's `live.greeting` log says how the greeting went, and the admin's `live.incoming` (phone) or `live.browser_start` (browser) says whether the call opened with a recording (`greetingRecording`). [The voice runtime](../voice/runtime.md#open-calls-with-a-recording) has the details.

## Tell callers they're speaking with an AI and the call is recorded

Since fork PR #84, every phone and browser call says, right after the greeting: "You're speaking with an AI assistant, and this call is recorded and transcribed." It says it in the business's **Default customer language**, any of the 13 (`callRecordingNotices` in `packages/shared/src/callTranscripts.ts`). A business with no greeting opens its calls with the notice alone. It's on for every business, those made before it too, from the deploy on.

- **Turn it off** under **AI settings** with **Tell callers about AI and recording**, or with `recording_notice: false` on the v1 API's `PATCH /receptionist`. Migration `0118` added it to `receptionist_profiles`, true by default; since fork PR #129 it's `businesses.recording_notice`, which every receptionist shares (`0143` dropped the receptionist's copy), and a change reaches the next call once the business's snapshot refreshes. Many places require telling callers that a call is recorded, so turn it off only when the business tells them another way.
- **How it works:** `callOpening` joins the greeting and the notice, and everything that used the greeting uses it: the greeting command in the session's starting history, the greeting line in the instructions, the worker's fallback when GPT-Live doesn't greet, and the recorded greeting.
- **The recorded greeting** is kept under its words. After the deploy, and after the switch changes, a business's first browser call opens without a recording while the worker records the new opening for the calls after it. Since fork PR #96, a worker with `LIVE_RECORDED_GREETING=true` records the new opening when the snapshot refreshes, before that call, and since fork PR #139 every worker does unless the setting is `false` there.
- **The website widget** shows "Calls are answered by an AI assistant, and they're recorded and transcribed." under **Say Allo!** in the widget's language while the switch is on (`recordingNotice` from `/api/widget/config`).
- **A receptionist that runs a survey always says it,** whatever the switch says, and the widget shows its line for that receptionist. Its calls open with the survey's opening in place of the greeting, and a short question that asks whether to start follows the notice. This is on the branch `develop/survey` only ([how a conversation finds its survey](surveys.md#know-how-a-conversation-finds-its-survey), [what its call says](surveys.md#know-what-a-call-that-runs-a-survey-says)).
- **The greeting's language:** the notice follows the call's language, and the greeting plays as written. A French business that kept the English starter greeting opens in English, then French, so write the greeting in the call's language.

## Archive a call

Since fork PR #100, an owner or admin can archive a call from its page in the dashboard, such as a test call. **Archive**, beside the caller's name, asks first in a dialog: **Archive call** archives it and goes back to **Calls**, and **Cancel** keeps it. Archiving only hides the call. Migration `0128` adds `calls.archived_at`, and nothing is deleted.

- **Where it goes:** the call leaves the **Calls** list, its search and its page count, and the recent calls on **Home**.
- **What stays:** the transcript, the recording, the summary and the call's follow-ups. The contact's history still lists the call, marked **Archived**, and its page still opens from there, from a follow-up on **Home** or from the email after the call. Counts, analytics, billing and the v1 API still include it.
- **Restore** on an archived call's page puts it back in the list.
- **Who:** owners and admins, since it hides the call from the whole team. Schedulers and viewers don't see the button, and the server refuses them (`setCallArchived` in `packages/domain/src/server/voice.ts`). Each archive and restore goes in `audit_logs` as `call.archived` or `call.restored` with who did it, and other open dashboards drop or bring back the call at once.

There's no list of archived calls yet: reach one from its contact or a link to it.

## Block a caller's number

Since fork PR #262, on `develop/r3`, an owner or admin can block the number a phone call came from, on the call's page. **Block number**, beside **Archive**, asks first in a dialog that names the number, and **Unblock number** undoes it the same way. A phone contact is one number per business, so the block is the caller's contact's `operator_blocked_at`, the same one **Contacts** sets. Checked against `develop/r3` at `ad80484`.

- **What a block does:** from the number's next call, its calls are declined with SIP 603 before the receptionist answers and show in **Calls** as **Blocked**, at 0 seconds. Its texts are saved but get no keyword reply and no team alert, and texts to it are held, appointment texts included. A call that's still running goes on.
- **Minutes:** a blocked caller reserves no minutes and is never billed (`startCall` in `packages/domain/src/server/voice.ts`), so the caller is declined, not told the line is busy, even when the plan has no minutes left. Before, the call reserved minutes first and gave them back.
- **Where there's no button:** a website or test call, a call from a hidden number, which has no number to block, and schedulers and viewers. The server refuses them too (`setCallCallerBlocked`), and refuses to block one of the business's own numbers or a staff member's or receptionist's transfer number, with 409 `own_number`.
- **Who blocked it:** each block and unblock, from the call's page, **Contacts** or the receptionist, goes in `audit_logs` as `contact.blocked` or `contact.unblocked`, with its `source` (`call_page`, `contacts` or `receptionist`) and the call, but not the number, since audit rows outlive the business. When the receptionist hung up on an abusive caller, the call's page says **Blocked by your receptionist on** the date, so the owner can unblock a customer who was only upset. Other open dashboards show the change at once.
- **A declined call keeps its mark:** the header's **Blocked** badge and the button follow the number as it is now, and a call that was declined keeps a **Blocked call** mark after the number is unblocked.
- **Contacts** has a **Show** filter, **All contacts** or **Blocked**, which lists every blocked number to unblock.

A block covers one business. Blocking a number that hasn't called yet, or in all of an account's businesses, is for later ([take number blocking further](../roadmap/number-blocking-next.md)).

## Keep the end of the call in its summary

Before fork PR #84, the worker saved each finished turn without waiting for it, and the summary job could start before the last turns were saved, so a summary could miss how a call ended. Now the worker finishes a call once its turn writes are saved, after 5 seconds at most. A write that takes longer logs `live.transcript_save_slow`, and the call finishes without it. The summary job (`conversation.finalizeSession`) also retries for about 3 hours, like alert deliveries, where it used to give up after about 15 seconds.

Since fork PR #106, the summary request also lists the questions the receptionist said it couldn't answer, and the job saves them for the team once it has finalized the call ([unanswered questions](unanswered-questions.md)). So every call but a prospect demo gets the request, even one whose booking or message already describes it; the summary shown stays the booking or message.

## End calls politely at the time limit

Before fork PR #54, website calls stopped after 5 minutes, and the goodbye could start mid-sentence and be cut 4 seconds later. Now:

- A browser call lasts up to 30 minutes, or less when `WEB_CALL_MAX_DURATION_MS` on the admin or the plan's remaining minutes say so. A phone call lasts as long as its reserved minutes, at most 30.
- A minute before the end, the receptionist tells the caller the call is nearly over.
- At the end, the worker waits up to 10 seconds for a pause, asks for a goodbye up to three times, holds the hang-up while the caller is talking, and hangs up at most 25 seconds after the wrap-up started.
- The worker's `live.closed` log records the warning (`limitWarningMs`) and the wrap-up (`wrapUp.hangup`: `goodbye_played`, `silent` or `timed_out`).

A deploy cuts every call on the old worker unless `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=1860` is set on the worker service, which gives a 30-minute call time to finish ([deploy the worker during calls](../voice/runtime.md#deploy-the-worker-during-calls)).

## Keep answers to what the business knows

- **Transfers** (direct commit `85adb66`): when the business takes transfers, GPT-Live is told that only the backend can transfer a call, so it no longer says "Connecting you now" without asking for one.
- **Website calls and chats** never promise a transfer (fork PR #18, [website widget](website-widget.md#know-what-the-receptionist-says-on-the-website)).
- **Made-up names** (fork PRs #50 and #53): a knowledge answer handed to GPT-Live has a budget of 380 tokens. When the matched passage didn't fit, the answer kept the wrong part, and GPT-Live invented the names it was missing. The answer now keeps as much as fits from the matched chunk onward, and GPT-Live is told never to make up names, phone numbers, emails, dates or other business facts, and to offer a message instead. The worker's `live.delegation` log carries the answer of a knowledge-only lookup.

## Trace what the AI was given

With AI traces on for a business, each website chat reply, call and delegated request keeps a trace: the input, every tool call and its result, and the output, with the snapshot and instructions stored once per business (fork PR #51, migration `0106`). Traces are off by default; turn them on with `PATCH /business` (`ai_traces_enabled`). They are kept 30 days and never go to logs, OpenTelemetry or PostHog. Read them with `GET /ai-traces` and `GET /ai-traces/{trace_id}` (`calls:read`), `lobbystack calls traces`, or replay one with `pnpm ai:replay`. [ADR 0009](../adr/0009-ai-conversation-traces.md) explains the design.

## Know which language a call uses

GPT-Live has no language setting. The call's instructions name the language to start in, and GPT-Live understands and speaks other languages on its own. Phone and browser calls work the same way.

- **Opening:** calls start in the business's **Default customer language** in **AI settings**. Since fork PR #82 it can be any of 13 languages: English, Spanish, French, German, Hindi, Japanese, Korean, Portuguese, Mandarin Chinese, Italian, Ukrainian, Russian and Arabic (`runtimeLocales` in `packages/shared/src/locales.ts`). Before, it was English or French. The public API's business `locale` takes the same codes. Onboarding picks the dashboard's language when calls can open in it, so English, French or Spanish, and English from a Serbian dashboard. The greeting plays as written, so write it in that language: a new business's starter greeting ("Thanks for calling" and the business's name) is English. The notice after it, that the call is with an AI and recorded, is always in this language.
- **A receptionist's own language:** with several receptionists (fork PR #129), a call opens in the language of the receptionist that answers it when it has one, set on **Agent > AI agents** or in its **AI settings**, and in the business's language otherwise. The default receptionist always speaks the business's language.
- **Switching:** when a caller asks for another language or clearly speaks one, the receptionist switches, with no menu to press, and keeps answering in that language for the rest of the call, until the caller switches again. The worker's answers and notes to GPT-Live are written in English, so since fork PR #78 the instructions also say to stay in the caller's language when one arrives (`buildLiveInstructions` in `packages/agent-core/src/instructions.ts`).
- **Voice:** every call uses the `marin` voice (`LIVE_VOICE` in `packages/agent-core/src/live/session.ts`), whatever the language. OpenAI has voices made for Brazilian Portuguese, German, French, Hindi, Japanese and Korean, none for Spanish, and the fork uses none of them. A voice per business, or a cloned one, is planned but not built ([custom voices](../roadmap/custom-voices.md)).
- **After the call:** the summary is in the business's language, any of the 13. If the summary model fails, or the caller barely spoke, the summary comes from the transcript instead, and its few fixed words, such as "Call summary:", are English, or French for a French business. Texts to the caller use the contact's preferred language, or else the business's, and have wording in English, French, Spanish and Serbian only, so a German business's texts go out in English. Since translations, each turn keeps the language it was in, but nothing sets the contact's language from it, so texts don't follow it.
- **Captions and transcripts:** since fork PR #78, each line of the widget's captions and of the call page's transcript takes its own text direction, so Arabic and Hebrew read from the right.
- **Translations:** on `develop/r3`, a turn that isn't in the business's translation language, English unless it changes it on **AI settings**, shows an AI translation under it on the call page's **Transcript** tab and in the email after the call, translated right after the call beside its summary ([translations](translations.md)).
- **Which languages work well:** OpenAI publishes no list of languages for GPT-Live. GPT-Live 1.1, which OpenAI announced on 2026-10-15 with better French, German, Hindi, Mexican Spanish, Korean and Japanese, reached its API on 2026-11-19, and calls run on it since fork PR #245, with `LIVE_MODEL=gpt-live-1` to go back ([choose the GPT-Live model](../voice/runtime.md#choose-the-gpt-live-model)). No call has tried those languages on it yet. Test a language before promising it: `pnpm voice:eval` has two Spanish callers ([testing](../voice/testing.md#check-another-language)), and `--model` runs them on either model ([compare GPT-Live models](../voice/testing.md#compare-gpt-live-models)).

## Know what hasn't been tried

- `pnpm voice:call` and `pnpm voice:eval` ran on 2026-11-07 on fork PR #129's branch, the first time since fork PRs #13, #18, #45, #50, #52, #54, #78, #84, #96, #97, #98, #99 and #139. All 10 calls to a test deployment passed, each opening with the recording in under a second of the worker attaching. With a business of two receptionists, the eval passed 23 of 24 phone runs on the greeting command, 21 of 24 with a recording and 23 of 24 browser runs with a recording. The demo business's one receptionist passed 22 of 24 on the greeting command, so a second receptionist didn't make calls worse. The greeting command got a greeting in only 31 runs of those 48, and a recording played in all 48 ([testing](../voice/testing.md#read-the-results)). OpenAI drops what a caller says over the recording, which at about 9 seconds with the notice is long enough to lose a first question ([testing](../voice/testing.md#place-real-test-calls)). Fork PR #84's notice after the greeting has been heard only in English, in the recorded opening of a phone call on 2026-10-30. The time-limit change has its own eval scenario: `pnpm voice:eval --scenario time-limit`. Fork PR #78's Spanish callers, `spanish-switch` and `spanish-only`, have run 24 times over the API: 23 stayed in Spanish, and in the other the late greeting came in English after the caller had spoken Spanish. On 3 real calls with the recording, every reply was in Spanish. No call has opened in one of the languages fork PR #82 added either.
- No real call has typed a keypad PIN ([caller authentication](caller-authentication.md)).
- The [phone call review](../reviews/phone-calls-2026-10-06.md) of 2026-10-06 lists what was open then. Several findings were fixed since, such as calls recovered after a worker crash, withheld numbers and the drain during a deploy, so check a finding against the code before acting on it.
- No phone call has had its caller speak before the recording started (fork PR #96), when GPT-Live should say the whole opening before it answers: `live.greeting` with `trigger` `caller_spoke` will show one.
- GPT-Live's recordings work (fork PR #97), but they don't always. On 2026-11-07, 12 recordings in a row took 1 session 8 times and 2 sessions 4 times, and 2 of the eval's own 11 failed all 3 tries with "GPT-Live didn't speak". The worker's `live.greeting_recorded` lines (with `tries`) and `live.greeting_recording_failed` lines show it on a deployment. So since then the worker waits 30 minutes after a failure instead of 6 hours before it tries that opening again, with its calls on the greeting command meanwhile.
- No real call has tried fork PR #98's spoken greeting: whether the command 4 seconds into the call by its own clock comes before GPT-Live's own late greeting often enough to say the greeting twice, and whether GPT-Live says the opening before answering a caller who spoke first on a call without a recording. `live.greeting` with `trigger` `fallback` or `caller_spoke` will tell.
- Nobody has checked fork PR #99's webhook changes on real calls: how often OpenAI delivers a phone call's webhook twice, and whether a repeated delivery still accepts first. On the admin, two `live.incoming` lines for one `sessionId` mark a repeated delivery, and `"decisionAlreadyMade":true` one whose accept came first.
- A website call reserving minutes in slices instead of its whole length isn't built.
