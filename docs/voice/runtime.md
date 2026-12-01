# Understand the voice runtime

LobbyStack answers calls with OpenAI's GPT-Live model: `gpt-live-1.1` since fork PR #245, and `gpt-live-1` before, which `LIVE_MODEL` still goes back to ([choose the GPT-Live model](#choose-the-gpt-live-model)). OpenAI hosts the audio: phone calls reach it over SIP and browser calls over WebRTC. The admin app starts each call and the worker runs it. This page explains how a call flows, what each runtime does, and how to configure the phone path.

## How a GPT-Live call works

GPT-Live talks with the caller and hands anything that needs business data to LobbyStack. OpenAI calls this client delegation. The worker holds a sideband WebSocket to each session, receives the delegated request, and answers it with the agent core.

The agent core (`packages/agent-core`) is an AI SDK `ToolLoopAgent`. Its tools cover:

- business hours, services, and answers from the business's knowledge
- finding openings and booking, or taking a booking request, depending on the business's booking mode
- looking up, cancelling, and rescheduling a caller's appointment after verifying the caller
- taking a message for the team
- transferring the call (phone only) and ending it

The caller hears silence while the agent works, so calls keep it short:

- GPT-Live's instructions follow the structure in OpenAI's GPT-Live prompting guide: personality, backchannel and interruption policies, then a delegation policy that lists the backend's capabilities for this business.
- GPT-Live gets the business summary, opening hours, upcoming closures, services, the answers the business wrote for common questions, its rules, and the titles of its knowledge sources when the call starts. It answers from those facts and doesn't delegate them. The worker writes the business summary with AI from the knowledge sources (`business.generateSummary`) a few minutes after they change, unless an operator wrote it. A sibling job (`business.extractHours`) fills the opening hours from the passages that state them, unless an operator set the hours. `businesses.hours_source` records who set them: `none`, `generated` or `operator`.
- Booking tools say why a time isn't bookable: no opening hours, closed that day, outside opening hours, a planned closure, no staff for the service, a calendar that hasn't synced, or taken. Only a taken time is reported as booked. With instant booking and no opening hours, the agent and GPT-Live take the caller's request as a message instead of offering times.
- The agent runs on the `AI_CHAT_*` endpoint and model, with `low` reasoning and OpenAI's `priority` processing tier. Set `AI_DELEGATION_MODEL`, `AI_DELEGATION_REASONING_EFFORT` and `AI_DELEGATION_SERVICE_TIER` to change that.
- When a step only calls tools whose result GPT-Live can say as is, the agent returns that result without a second model call. Those tools are hours, services, knowledge search, taking a message, an appointment request, and ending the call. A knowledge search sends GPT-Live the strongest passages as reference facts, and GPT-Live answers from them. Openings and bookings still go through the model.
- Every answer holds facts and the request's status, never instructions. GPT-Live's own instructions say what to do with each kind of result. The worker trims each answer to OpenAI's 500-token limit for an append.
- Answers and the worker's notes are in English. GPT-Live's instructions name the business's default customer language for the start of the call, and tell GPT-Live to switch when the caller asks or clearly speaks another language, then keep that language for the rest of the call, also when an English answer arrives ([which language a call uses](../features/calls.md#know-which-language-a-call-uses)).
- An answer that takes over 4 seconds gets a spoken "still checking" update. A step that needs another one sends quiet progress with `session.thinking.append`, such as "looked up open times. Nothing has been booked yet."
- The worker answers requests one at a time, in order. When the caller makes a new request before an older one finishes, the older result goes to GPT-Live as background facts instead of being spoken, and the newer request's agent sees it. Each request's agent also sees the actions earlier requests took and the latest lookup, so a changed request reschedules instead of booking twice.
- If OpenAI rejects an answer, the worker sends a short failure in its place, so the caller doesn't wait in silence.
- A booking repeated for the same caller, service and time returns the existing appointment instead of reporting the slot as taken.

The sideband also receives copies of the call's audio, as OpenAI's [server-side controls guide](https://developers.openai.com/api/docs/guides/voice-server-controls?api=live) describes: the receptionist's as `session.output_audio.delta` and the caller's as `session.input_audio.append`. Both carry 16-bit PCM at 24 kHz. The receptionist's audio includes silence, because GPT-Live is full duplex, so the worker counts a chunk as speech only when it's loud, for the greeting, the goodbye and the silence timeout. Words in the output transcript count as speech too, so all three keep working if OpenAI stops sending the audio events. The worker only measures the caller's audio. `live.closed` logs both in `outputAudio` and `inputAudio`. Latency telemetry measures the receptionist's speech from the output transcript.

Keypad presses on phone calls reach the sideband as `transport.dtmf.received`, an event OpenAI sends only to sidebands. The worker adds each press to the caller's turn as `[pressed 1]`, or as `[pressed a key]` until it has loaded the business, in case the press is part of a PIN (see below). The saved transcript and the next delegated request both show it, and a press resets the silence timeout.

The worker logs each answer as `live.delegation` with `delegationId`, `agentMs`, `totalMs`, `queueMs` (time waiting for an earlier request), `tools`, `modelSteps`, `directAnswer`, `stepMs` (each model step with the tools it called), `toolMs` (time in tools), `failed` and `superseded`. A request the agent couldn't answer also logs `live.delegation_failed` and goes to error tracking. Each answer is a `live.delegation` span in the call's trace, with a `tool.<name>` span for each tool it called. The worker also records each answer's tokens and cost as an AI generation with the operation `voice.delegation`.

The admin and the worker print each of these events as one JSON line, with its name in `message` and the call's `callId`, `sessionId` and `businessId`, so `@sessionId:<id>` in Railway's log explorer finds every line about a call. See [Follow one call](../telemetry/architecture.md#follow-one-call).

### Keypad PINs

A business can require a PIN before the receptionist cancels or reschedules (verification mode `passcode_required`). Operators set each caller's PIN on the contact's **Details** tab, and `contact_passcodes` keeps only a salted scrypt hash of it, with `OTP_HASH_SECRET` (or `ENCRYPTION_KEY`, then `BETTER_AUTH_SECRET`) in the hash input. Changing that secret makes every saved PIN stop matching.

GPT-Live never hears key presses, so the worker takes the PIN:

- On a phone call for such a business, every press goes into the transcript as `[pressed a key]`, without the key, so a PIN typed early stays out of it too. Every phone call does the same until the worker has loaded the business, since until then it can't tell whether the business takes PINs.
- When `verifyAppointmentForChange` returns `requiresPasscode`, the agent calls `requestKeypadPasscode`, and the controller starts taking keys for that verification. GPT-Live is told to ask the caller to type the PIN and press the pound key.
- Once the PIN has 4 digits, it ends at the pound key or 6 seconds after the last key. It also ends at 8 digits. A pound key after fewer than 4 digits isn't checked, so it doesn't use up a try: the digits are dropped and GPT-Live asks the caller to type the whole PIN again. The star key starts it over. With no key for 60 seconds, the controller stops taking a PIN and tells GPT-Live, unless the call is ending, being transferred or waiting to hang up. GPT-Live was waiting quietly, so it asks whether the caller wants to try again, or says nothing about it if the conversation has moved on. The next request sees that the keypad stopped, so the agent verifies the appointment again and starts a new check, which clears that outcome.
- The digits go only to the domain check. The transcript gets `[typed a PIN]`, GPT-Live gets the outcome with `session.instructions.append`, and the next delegated request sees the check's result with the verification and appointment ids, never the PIN. That holds for a PIN typed on the keypad: a PIN the caller says aloud is transcribed and summarized like the rest of the call, though GPT-Live and the agent won't accept it.
- Each change allows 3 tries. Five wrong PINs in a row, across calls, lock the contact's PIN until an operator sets a new one. After a wrong PIN, GPT-Live tells the caller the tries left: the fewer of the change's and those before the lock. A caller without a PIN, or with a locked one, can't change appointments on a call, and the agent passes a cancellation to the team.
- An accepted PIN counts for that appointment and caller on the same call until the verification expires (10 minutes), so the agent doesn't ask for it again for the other change. Each verification records its call in `call_id`, and another call from the same number, which may be spoofed, has to type the PIN again.

## Greet the caller before they speak

GPT-Live waits for the caller by default. To make it greet first, the admin starts every session with the greeting command in its starting history (`input`), as OpenAI's guide suggests for context the model needs from the start, unless the call opens with a recording ([Open calls with a recording](#open-calls-with-a-recording)). In tests against the API, GPT-Live ignored a command appended after `session.started` more often, and on phone calls the worker can only connect after the session has started.

Since fork PR #84, the command asks for the call's opening: the business's greeting, then "You're speaking with an AI assistant, and this call is recorded and transcribed." in the business's default customer language, unless the business turned that off (`callOpening` in `packages/shared/src/callTranscripts.ts`). The greeting line in the instructions, the worker's fallback below and the recorded greeting say the same opening ([calls](../features/calls.md#tell-callers-theyre-speaking-with-an-ai-and-the-call-is-recorded)).

On the branch `develop/survey`, the calls of a receptionist that runs a survey open with the survey's opening in place of the greeting, then the notice, then a short question that asks whether to start, so the caller has the next turn. `callOpening` builds that opening too, so the command, the instructions' line, the fallback and the recording need nothing of their own ([surveys](../features/surveys.md#know-what-a-call-that-runs-a-survey-says)).

GPT-Live doesn't always follow the command. From October 3 to 8, it greeted from the starting history on 24 of 40 calls that connected audio: 8 of 15 phone calls and 16 of 25 browser calls. When it did, it spoke 1.9 to 4.2 seconds after the worker attached.

If the worker hears no voice 4 seconds into the session and the caller hasn't spoken, it sends the command with `session.instructions.append`. Since fork PR #98 the worker counts those 4 seconds by the session's own clock, from where the session's events sit on its timeline, rather than from when it saw `session.started`. The sideband replays the last 3 seconds when it connects, and the receptionist's audio runs through silence, so a worker that connected 2.5 seconds into a phone call sends the command 1.5 seconds later, not 4. GPT-Live can acknowledge that command and still wait: it ignored 8 of 16 acknowledged commands until the caller spoke, or for the rest of the call. When it followed one, it spoke within 4 seconds of the acknowledgment. So after 4.5 seconds without voice from either side, the worker sends the command again, up to 3 commands in all.

The worker stops sending the command once the receptionist or the caller speaks, or the call starts ending. It doesn't resend a command that OpenAI rejected or never acknowledged, except one rejected before the session started, as on an attach that hasn't seen `session.started` yet ("Session not ready"): since fork PR #98 that one goes out again 4 seconds after `session.started`. OpenAI's guide says an acknowledgment waits until the session timeline reaches the end of the command, so it stays pending on a call whose audio never connected.

Since fork PR #98, a caller who speaks before any greeting hears the opening on a call without a recording too. Their words stop the command, and GPT-Live would otherwise answer them without the greeting or the notice that the call is with an AI and recorded, so the worker sends the `caller_spoke` command described under [Open calls with a recording](#open-calls-with-a-recording), once, even after 3 unspoken commands. It doesn't when GPT-Live has spoken by the time the business has loaded, since those words may be the opening, or after an attach that missed the session's start, which can't tell whether GPT-Live said the opening before the replay.

The worker logs each step as `live.greeting` with these fields:

- `step`: `sent`, `acknowledged`, `spoken` or `failed`
- `attempt`: the number of commands sent so far. A `spoken` step with `attempt` 0 means the starting history worked, and with `attempt` 2 that the second command did.
- `trigger`: `fallback` for the first command and `retry` for the others. `recording` marks the steps of a recorded greeting (see [Open calls with a recording](#open-calls-with-a-recording)): `sent` when the worker asked OpenAI to play it, and `acknowledged` and `spoken` when OpenAI started it. `caller_spoke` marks the command that tells GPT-Live to say the opening before answering a caller who spoke before hearing it.
- `sinceAttachMs`: milliseconds since the worker attached
- `inputAudioMs`: milliseconds of caller audio OpenAI has reflected to the sideband so far

### Why a call goes without a greeting

GPT-Live skips the command on phone and browser calls at similar rates. On the October calls, the session also kept running through the silence before the caller spoke:

- On every phone call that connected audio, the receptionist's reflected audio started 200 ms into the session and ran until 1.3 to 3.9 seconds before the call ended, whether or not anyone spoke. On a call where nobody spoke for 75 seconds, it covered 73.0 of 75.5 seconds.
- OpenAI acknowledged each greeting command on those calls within 0.7 seconds of the send, so the session timeline was moving.
- Twilio's Elastic SIP trunks offer G.711 (PCMU and PCMA) by default. Twilio's [codec page](https://www.twilio.com/docs/sip-trunking/codecs) lists voice activity detection and discontinuous transmission only for AMR-NB, a codec Twilio enables only on request. The trunk API has no silence settings.

The two calls whose greeting command was never acknowledged had no audio at all: the reflected output audio never arrived, and OpenAI closed the command with "The session closed before the estimated context injection completed." No greeting change fixes those calls.

To check whether audio reaches GPT-Live while a phone caller is silent, compare `inputAudioMs` on the call's `live.greeting` steps with `sinceAttachMs`, and `inputAudio.coveredMs` on `live.closed` with `durationMs`. Coverage close to the elapsed time means audio flowed through the silence. Coverage that grows only while the caller talks means the trunk or the carrier stops sending audio in silence. Zero on browser calls too means OpenAI isn't reflecting the caller's audio.

OpenAI's [Live conversations guide](https://developers.openai.com/api/docs/guides/live-conversations) recommends a recorded or rendered clip for exact wording and a known end. Calls can open with one, as the next section describes.

### Open calls with a recording

Unless `LIVE_RECORDED_GREETING=false` on the admin, a call opens with a recording of the business greeting instead of waiting for GPT-Live to say it. It's on by default since fork PR #139; before, only `LIVE_RECORDED_GREETING=true` turned it on. Browser calls have it since fork PR #45, and phone calls since fork PR #96, unless `LIVE_RECORDED_GREETING_PHONE=false` on the admin keeps them on the greeting command. The worker sends the recording with `session.output_audio.fixture.play`, and OpenAI plays it through the session's output. A call goes like this:

1. The admin checks Redis for a recording of the greeting in GPT-Live's voice, while a phone call rings or the caller's browser waits. The key comes from the greeting's words and the voice, so a changed greeting gets a new recording, and businesses with the same greeting share one. Since fork PR #84 the words are the whole opening, the greeting and the notice after it, so turning the notice off or on also gets a new recording. A Redis that doesn't answer within a second opens the call without one.
2. When there is one, the session's starting history has the greeting as already said, so GPT-Live waits for the caller. The worker loads the recording while the call connects, and plays it once the caller's audio first reaches the sideband (`session.input_audio.append`):
   - On a browser call, OpenAI starts the session before the browser has connected its audio: on staging calls, the caller's audio reached OpenAI about a second after `session.started`. A recording played sooner can play before the caller can hear it, and GPT-Live then waits for the caller. So the worker waits for the caller's audio for up to 3 seconds after `session.started`. The start response gives the browser the greeting's words, which the widget shows as the call's first caption.
   - On a phone call, the session started before the worker attached, and the line's audio runs from the answer: on the October calls, the receptionist's audio started 200 ms into every session, and Twilio's trunks keep sending through silence. So the caller's audio usually reaches the sideband as soon as it opens. Without it, the worker plays the recording 1 second after the sideband opens, whether or not it saw `session.started`, so a late attach still opens with it. A retried attach that opens the sideband again doesn't play it twice.
3. When there isn't one, the call opens with the greeting command, as with the setting off. Once the call is under way, the worker records the opening (see [make a recording](#make-a-recording)), so the next call plays it. A recording stays in Redis for a week after the last call that played it, and takes about 64 KB of Redis memory per second of speech.

Since fork PR #96, the worker also records a phone business's opening before its calls need it, when `LIVE_RECORDED_GREETING=true` is set on the worker too (since fork PR #139, unless it's `false` there). It records the opening after each refresh of the business's snapshot, so a changed greeting has its recording before the next call. Once a day and whenever the worker starts, one `live.recordGreetings` job on the maintenance queue goes through every active business with a phone number, one at a time: it keeps each recording another week, or records the opening again when Redis no longer has it. A business that went dormant (see `listSchedulerBusinesses`) is skipped, and its next call records its opening as before. Each of these steps only records the opening when the recording is missing, and a failure only means the next call opens with the greeting command. Recordings then stay in Redis for every active business with a phone number, not only those called in the last week: an opening of about 8 seconds takes about 0.5 MB, so size Redis's memory for one per such business.

Since fork PR #129 each receptionist has its own opening, and since fork PR #139 every one is recorded ahead:

- **When a snapshot refreshes,** the worker queues one `live.recordGreetings` job for that business on the maintenance queue (`queueOpeningRecordings` in `apps/worker/src/index.ts`, idempotency key `live-greeting-recordings:<businessId>:<snapshot version>`), instead of recording inside the refresh job. The job records the opening of each active receptionist that has no recording yet, in that receptionist's view of the snapshot (`keepOpeningsRecorded` in `apps/worker/src/greetingRecordings.ts`), whether or not the business has a phone number, since the dashboard's test calls and the website widget's calls open with it too. A paused receptionist's calls go to the default one, so its opening isn't recorded.
- **The daily job** goes through every active receptionist of each active business with a phone number, the default one first.
- **Every plan.** Neither job reads the plan, so a Free business with no number gets its opening recorded too, as does a prospect demo ([decisions](../project/decisions.md#choose-what-to-build)). Each opening costs about 1 cent of GPT-Live and 0.6 MB of Redis for a week. Since 2026-11-07 a business gets at most 200 new recordings a UTC day, the maintainer's limit on greeting saves, counted under `recording-count:<businessId>:<day>` in Redis. Past that, the worker logs `live.greeting_recording_capped` and records nothing, so saving greetings over and over can't run up GPT-Live's bill or fill Redis. A save past the limit still goes through, and the business's calls open with the greeting command until the next day. A business with no number leaves the daily job, so its recording can lapse after a week without a refresh or a call; a test call asks for it again, and a website call records it for the next one.
- **One worker records an opening.** Before it records, a worker sets `<key>:recording` in Redis with `SET NX` for 2 minutes, longer than a recording's 90 seconds. Another worker that finds the mark skips that opening, and the dashboard reads it as a recording under way.
- **The dashboard's test call asks first.** As the dashboard opens, and when the receptionist beside **Test Call** changes, the browser posts to `POST /api/test-call/greeting` (`apps/admin/app/api/test-call/greeting/route.ts`), which answers `{ status }`: `ready`, `recording`, `failed` (the 30-minute wait after three failed tries), `off` (GPT-Live or the setting off, Redis not set up, or a call that opens with nothing to say), or `missing`. For a missing recording the admin asks the worker's `POST /internal/live/greeting` to record it, which answers 202 `{ recording }` before it records, and the route answers `recording`, or `off` when the worker records none, or `missing` when it can't reach the worker. A test call checks again as it starts, beside the microphone and the connection, and while the answer is `recording` asks every second and holds the call at **Connecting**, for 15 seconds at most (`useTestCallGreeting` in `apps/admin/src/components/dashboard-test-call-widget.tsx`). A call closed meanwhile starts no session (`useWebVoiceCall`).

OpenAI mutes the caller's audio while a recording plays and drops what the caller says over it. GPT-Live writes no transcript for a recording, so the worker adds the greeting's words to the call's transcript itself. If the receptionist speaks before the caller, as when GPT-Live says the greeting itself, the widget's captions show its words in place of the recording's.

A caller who speaks before the recording plays, such as a phone caller who says hello as they pick up, doesn't get it played over them. GPT-Live's history has the opening as already said, so unasked it would answer them without the greeting or the notice that the call is with an AI and recorded. The worker sends one command instead, in the wording OpenAI's guide gives for a disclosure that has to come first: say the opening exactly and in full before responding to the caller (`openingAfterCallerCommand` in `packages/agent-core/src/live/greeting.ts`, `trigger` `caller_spoke`). The sounds GPT-Live's transcription marks in square brackets, such as `[static]` on the line, don't count as the caller speaking.

If OpenAI rejects the recording or doesn't start it within 3 seconds, the worker sends the greeting command instead, or the `caller_spoke` command when the caller has spoken by then. When the worker can't load the recording from Redis within a second, it sends the command when it would have played the recording. In `live.greeting` with `trigger` `recording`, an `inputAudioMs` of 0 at step `sent` means the recording played before any of the caller's audio arrived. The worker also logs these lines about recordings:

- `live.greeting_recorded`: a new recording, with its length (`recordingMs`), how long recording it took (`renderMs`) and in how many GPT-Live sessions (`tries`)
- `live.greeting_recording_failed`: no session said the opening, with each one's reason, or Redis failed
- `live.greeting_recording_unread`: Redis failed to return a recording the admin had found
- `live.greeting_recording_capped`: the business had its 200 new recordings for the day, with `recordingsToday`
- `live.greeting_request_failed`: the worker couldn't start recording an opening the dashboard asked for; the admin logs `live.greeting_recording_unrequested` when it can't reach the worker

#### Make a recording

Since fork PR #97, GPT-Live itself records the opening (`recordGreeting` in `packages/agent-core/src/live/greetingRecorder.ts`), so the recording sounds like the rest of the call: the same model, voice and instructions. Before, OpenAI's speech model `gpt-4o-mini-tts` rendered it, and OpenAI shuts that model down on 2027-01-06. A recording goes like this:

1. The worker opens a short GPT-Live session over a WebSocket with a phone call's session config: the business's instructions, `LIVE_VOICE`, and the greeting command with the opening in the starting history, with 24 kHz PCM audio and without OpenAI keeping the session. It sends silence as the caller's audio. On `develop/survey`, the session for a receptionist that runs a survey leaves the survey's questions out of the instructions, so GPT-Live says the opening and doesn't go on to the first question.
2. GPT-Live sends no event when it stops speaking, so the session ends on quiet: 1.5 seconds after the last loud audio once the transcript has the whole opening, and 4 seconds otherwise, since a pause between sentences can last over a second.
3. The worker cuts the quiet before and after the words, keeping 100 ms before and 250 ms after, and keeps the recording only when GPT-Live's transcript matches the opening. Case, punctuation, spacing and the sounds GPT-Live marks in square brackets don't count. The transcript has to start and end with the opening's first and last three letters, so a recording cut short at either end never plays, and one letter in twenty may differ in all, up to six, as when it says "you are" for "you're". Leaving "transcribed" out of the notice that the call is with an AI and recorded is more than that; a dropped two-letter word such as "AI" isn't, so listen to a new recording once.
4. A session that OpenAI refuses or doesn't start within 10 seconds, that doesn't speak within 8, says something else, gives a recording longer than the 30 seconds OpenAI plays, or keeps speaking for 40 seconds is tried again, up to three sessions in 90 seconds. Each one is about 10 to 15 seconds of GPT-Live audio, about a cent at its $0.05 a minute.
5. When all three fail, the worker logs each reason in `live.greeting_recording_failed` and doesn't try that opening again for 30 minutes (a `:failed` key next to the recording's in Redis, 6 hours until the runs of 2026-11-07 showed how often it happens), so the calls of a business whose opening GPT-Live won't say don't each start three more sessions. A changed opening is tried at once.

The key names the recorder and the calls' model, so recordings made before fork PR #97 aren't played. Since fork PR #245 the calls' model is `LIVE_MODEL`'s, so the deploy that moved calls to `gpt-live-1.1` has every opening recorded again on it, as does a later change of `LIVE_MODEL`. After that deploy, a worker with `LIVE_RECORDED_GREETING=true` recorded the opening of every active business with a phone number again when it started, one at a time; other openings were recorded again at their next call, which opened with the greeting command. Old recordings stay in Redis until their week runs out.

## Follow a phone call

A Twilio Elastic SIP trunk sends calls for its numbers to your OpenAI project's SIP address. The call then goes through these steps:

1. OpenAI sends a `live.transport.incoming` webhook to `/api/webhooks/openai/live` on the admin app.
2. The admin finds the business from the dialled number. It tries each number in the SIP `Diversion` headers in order, then `To` and `P-Called-Party-ID`, and uses the first one that belongs to a business. On a forwarded call, the first `Diversion` can hold the business's old line.
3. The admin records the call and reserves minutes for it while it loads the business snapshot and, unless `LIVE_RECORDED_GREETING=false`, checks for a recording of the call's opening. A call reserves 5 minutes, or what the plan has left when that's less, and the worker adds more as the call runs. Calls share what's left, so the free plan's 30 minutes let six calls start at once. An unlimited plan reserves nothing. The admin rejects the call with SIP 486 (busy) when the plan is out of minutes, and 603 when the caller is blocked. On `develop/r3` a blocked caller reserves nothing and is never billed, so they get 603 even when the plan is out of minutes; before, the call reserved minutes first, and a plan with none left gave the blocked caller 486.
4. The admin accepts the call with the business's instructions, on `LIVE_MODEL`'s model or on `gpt-live-1` when OpenAI refuses that one ([choose the GPT-Live model](#choose-the-gpt-live-model)), and answers the webhook, then asks the worker to attach. It passes the reserved length as the call's limit, or no limit on an unlimited plan. With a recording, the session's starting history has the opening as already said, and the attach asks the worker to play it.
5. The worker opens the sideband, then loads the business, opens the call with the greeting or its recording, and handles the call until it ends.

OpenAI delivers the webhook again when the admin doesn't answer it within a few seconds, for example after a crash. Since fork PR #99, the admin answers once the call is accepted and finishes the attach after the response, because the worker answers the attach only once it has loaded the business. A repeated delivery keeps the first one's call record, and its limit is what the call has reserved by then. It accepts the session again, which fails harmlessly if the first delivery did it, and asks the worker to attach as a resume. A call that only this delivery accepts opens with the greeting command, without a recording. If no worker holds the session yet, the one that takes it reads the call's saved transcript before it saves a turn. New turns follow the saved ones, and a call that already has a transcript gets no greeting fallback. A first delivery's attach skips that read.

A repeated delivery can accept first when the first one is slow to reach its accept. OpenAI keeps the first decision on a call and answers a later accept with `decision_already_made`. Since fork PR #99, a first delivery that gets it leaves the call to the repeated one: it asks the worker to attach as a resume, without the recording, which the repeated delivery's accept didn't use, and leaves the call's record open for the worker to finish. Before, it recorded the call as `setup_failed` with 0 seconds while the call went on, and the worker's finish at the end of the call found the record closed, so the call kept 0 seconds and no recording.

The caller hears ringing until step 4. The admin logs `live.incoming` with the milliseconds from the webhook's arrival to each step (`lookupMs`, `recordMs`, `acceptMs`, `attachMs`) and `eventAgeMs`, a rough delivery delay with one-second precision. Since fork PR #99 it writes the line once the attach has finished, after the response. Two lines for one `sessionId` mean a repeated delivery, and `decisionAlreadyMade` marks a first delivery whose accept came after the repeated one's. Since fork PR #245, `model` names the GPT-Live model this delivery accepted the call on. `recordMs` includes the recording check. `routedBy` names the header whose number picked the business, and unless `LIVE_RECORDED_GREETING=false`, `greetingRecording` says whether the call opened with a recording. When the INVITE carries Twilio's `X-Twilio-CallSid` header, the admin saves that call SID on the call and adds it to the call's log lines as `twilioCallSid`, so a call in Twilio's console leads to its logs.

A caller who withholds their number gets a new contact with no number, the same as a browser caller. The agent can't block that contact, and the call's page offers no **Block number** for it. A caller with a number that the agent blocks for abuse is recorded in `audit_logs` as blocked by the receptionist, which the call's page shows beside **Unblock number** ([block a caller's number](../features/calls.md#block-a-callers-number)). The worker also skips the call's Twilio price lookup. The trunk carries every business's calls, so a match on start time alone could pick another business's call.

## Follow a browser call

Dashboard test calls, the website widget, prospect demos, and the landing site demo all start at `/api/voice/live/session`. The browser sends its WebRTC offer, and the admin:

1. checks who is calling: an operator from the dashboard, a widget session token from its allowed site, a prospect demo token, or the landing site's public demo business
2. applies rate limits, checks the plan's minutes, and loads the business snapshot
3. creates the GPT-Live session, records the call, and asks the worker to attach
4. returns OpenAI's answer so the browser connects its audio

The caller hears nothing until step 4. The admin logs `live.browser_start` with the milliseconds each stage took: `accessMs`, `checksMs` (rate limits, minutes and the snapshot), `greetingMs` (the recording check), `openaiMs`, `recordMs` and `attachMs`. The response's `Server-Timing` header shows the browser the same stages. Unless `LIVE_RECORDED_GREETING=false`, `greetingRecording` says whether the call opened with a recording.

A refused start logs `live.browser_refused` with the `status` and `code` the browser got. For a rate limit, `reason` names the count that ran out, such as `rate_limit_ip_day`, and `widgetId` names the kind of call. The website widget lets each visitor start 10 calls an hour and 50 a day, each IP address 20 an hour and 100 a day (counted only when `TRUSTED_CLIENT_IP_HEADER` is set), and each business 60 an hour and 300 a day. The counts restart at the top of each UTC hour and at midnight UTC. When OpenAI refuses to create the session, for example with 429 because its account is out of credit, the browser gets 502 and error tracking gets OpenAI's code, such as `insufficient_quota`. A refusal that `gpt-live-1` may not share, such as a project that doesn't allow `gpt-live-1.1`, first starts the call on `gpt-live-1` ([choose the GPT-Live model](#choose-the-gpt-live-model)). `live.browser_start` names the model the call started on in `model`.

The browser can only close the session. It can't change instructions or answer delegations. Before it sends its WebRTC offer, the browser waits for ICE candidate gathering to finish, for up to 10 seconds. When the caller hangs up, it sends `session.close` and mutes the microphone. It keeps the connection open until `session.closed` arrives, for up to 15 seconds. Prospect demos don't count against minutes, and their agent can only answer questions and take messages.

## What the worker does during a call

Once attached, the worker owns the call until OpenAI closes the session. It:

- speaks the business greeting as soon as the session starts, or plays its recording once the caller's audio arrives, or a second after a phone call's sideband opens without it
- saves each caller and receptionist turn to the transcript, without the sounds GPT-Live's transcription marks in square brackets, such as `[tongue click]` or `[laughs]` (`withoutSoundTags` in `packages/shared/src/transcript.ts`, fork PR #80). A turn that was only sounds isn't saved, and the next delegated request doesn't see them either. The worker's own notes, `[pressed 1]`, `[pressed a key]` and `[typed a PIN]`, stay. Transcripts saved before then keep their tags.
- transfers phone calls with a SIP REFER to the destination number, once GPT-Live has told the caller
- hangs up after the receptionist's goodbye has played, when the agent ends the call
- ends the call after 75 seconds without speech or keypad presses from either side, or at the duration limit. The limit is the minutes the call has reserved, and at most 30 minutes. When the admin sends no limit, as on an unlimited plan, the call stops at 30 minutes. A browser call's limit is 30 minutes, or less when `WEB_CALL_MAX_DURATION_MS` on the admin sets less or the plan has fewer minutes left. A request still being answered pauses the silence timer.
- records the final call state, billed seconds, and estimated cost
- queues a copy of OpenAI's stored recording into LobbyStack storage, where the copy follows the plan's retention (see [Recordings](#recordings))
- reports the call to the dashboard's live-call count

When the caller is done, GPT-Live hands the call to the backend and says nothing while it waits. The caller is done when they say goodbye, "that's it" or "nothing else". Only the backend can hang up, so GPT-Live hands it every ending, even one it could answer itself. The agent then calls `endCall` with the reason `caller_finished` and writes no reply.

On `develop/survey`, a call that runs a survey ends the same way, with the survey's closing as its goodbye. GPT-Live hands the call over when the survey is over, and the agent, which is told the questions, ends it only then: handed the call in the middle, it answers that the survey isn't over ([surveys](../features/surveys.md#know-what-a-call-that-runs-a-survey-says)). None of this has been tried against GPT-Live yet.

The worker sends the answer, "The call is ending.", with `session.commentary.append`, and sends no "still checking" update. GPT-Live says one short goodbye when it hears it. Instructions that let GPT-Live say its goodbye before the answer failed: it took the goodbye for its reply and kept the call in 5 of 12 API runs with phone audio, and in 5 of 6 staging calls. With the goodbye after the answer, GPT-Live handed the call over in 24 runs out of 24. In 3 of them, it also said "Bye" or "Take care" while it waited, so the caller heard two goodbyes.

So when GPT-Live has already said goodbye after the caller's last words, the worker sends that answer as a quiet note instead, with `session.thinking.append`: "The call is ending. You already said goodbye, so don't say it again." The hangup then follows the goodbye already said, 2 seconds after it has played, without waiting for another. On 2026-11-07, before this, 6 of 28 API runs with a recording that ended had two goodbyes; on 2026-11-08, after it, none of 28 did, by phone or browser. The worker recognizes a goodbye by common phrases in each language calls open in (`saysGoodbye` in `packages/agent-core/src/live/goodbye.ts`), leaving out words that also greet, such as "ciao", and "see you", which also confirms a booking. A goodbye it doesn't recognize gets a second one, as before. The instructions also tell GPT-Live not to say it's ending the call, which it said in 2 runs of 2026-11-07, but it still said "Wrapping up the call now" in 1 of 48 runs on 2026-11-08.

For a caller who is done, the worker hangs up once the request has an answer, GPT-Live's goodbye after it has finished playing, and both sides have been quiet for 2 seconds. When GPT-Live says nothing within 4 seconds of the answer, the worker stops waiting for the goodbye. If GPT-Live keeps talking, the worker hangs up 20 seconds after the agent ended the call or the caller last spoke, whichever is later. If the caller says anything after GPT-Live handed the call over, the worker holds the hangup. Once the caller has paused for 0.8 seconds, it sends the conversation to the delegation model, which answers whether the caller's latest words only close the call, such as "Thanks, bye", or keep it going, such as "oh, one more thing". The worker asks only in this case, never on other turns. On "done", the hangup goes ahead once both sides have been quiet for 2 seconds. On "continue", or when the check fails, the worker cancels the hangup and the call goes on. If the caller says more while the check runs, the worker checks their newest words again. GPT-Live handing over another request also cancels the hangup, and it hands the call over again when the caller is done. `live.caller_done_check` logs each answer and how long it took.

The check exists because GPT-Live answers a caller's "bye" after its own goodbye but rarely hands the call over again. Letting only a new hand-over cancel the hangup didn't work either: GPT-Live answered "Oh wait, one more thing" with "Go ahead" and no hand-over, and the call ended before the caller asked their question. With the check, API runs with phone audio ended the call after a trailing "Goodbye" 6 times out of 6, and never ended one in 14 runs where the caller said "Oh wait, one more thing".

When the caller speaks before the agent has answered, the worker sends the answer as a silent note that the caller spoke again, so GPT-Live replies to them instead of saying goodbye. The check still decides whether the call ends.

To test a change to this flow against GPT-Live, see [Test a voice change before you ship it](./testing.md).

A call that ends this way, or that the caller hangs up while the worker waits, gets the disposition `caller_finished`, and `live.closed` logs `end: "caller_finished"`. The worker ends a spam or abusive call once GPT-Live has finished speaking, or after 4 seconds of silence, whatever the caller says. If GPT-Live answers a goodbye without handing it over, the call still ends at the 75-second silence timeout, with a goodbye.

Before a timeout ends the call, the worker waits for a pause, so the goodbye doesn't cut off the receptionist's answer or talk over the caller. A pause is a moment with no request being answered and both sides quiet: for a second after the receptionist spoke, or 2.5 seconds after the caller did. The worker waits up to 10 seconds for one. It then tells GPT-Live why the call is ending and asks it for a short goodbye, and hangs up once the goodbye has played and the caller has been quiet for a second. It listens for the goodbye from the moment OpenAI acknowledges the command, so a sentence GPT-Live was already saying doesn't pass for it. Without an acknowledgment within 2 seconds, it listens from the request.

GPT-Live can ignore a command appended mid-call, and waits for a caller who is talking. So when no goodbye starts within 4 seconds of the command, or of the caller's last words if they talk over it, the worker sends the command again. After the third unspoken command, it hangs up. A request GPT-Live hands over after the goodbye was asked for tells the agent that the call is ending, so the agent starts nothing new and its answer says the call is ending. Whoever is still talking, the worker hangs up 25 seconds after the wrap-up started. `live.closed` logs how it went in `wrapUp`: `reason`, `pauseWaitMs` (how long it waited for a pause), `commands` (how many it sent), `spoken` (whether the receptionist spoke after one) and `hangup` (`goodbye_played`, `silent` or `timed_out`).

The duration limit's goodbye starts 30 seconds early, so it fits inside the reserved minutes. A call that reserved less than a minute gets half its length to talk instead, so a 30-second reservation still gets 15 seconds of conversation. A minute before that goodbye, the worker tells GPT-Live that the call reaches its time limit in about a minute. GPT-Live tells the caller briefly, then carries on. The warning waits for a pause, for up to 20 seconds. A call gets none in its first minute, during a transfer, or once it's ending. `live.closed` logs when it went out, in milliseconds since the worker attached, as `limitWarningMs`.

A phone call on a plan with a minute limit asks for more minutes 60 seconds before the duration limit's goodbye would start. Each top-up adds 5 minutes, or what the plan has left when that's less, and no call goes past 30 minutes. The worker moves the goodbye back by what it got, then asks again a minute before the new goodbye.

When the plan has nothing left, the caller hears the warning at once, and the goodbye starts on time. When the request fails, the worker tries again every 10 seconds until the goodbye starts. A top-up queues no Polar usage sync: the call's finish replaces the reservation with the seconds the call used and syncs those.

When a transfer is already under way or the call is ending, the transfer tool reports that the transfer couldn't start, so GPT-Live doesn't announce one, and no transfer attempt is used. Otherwise the tool reserves one of the plan's transfer attempts, then answers at once so GPT-Live can announce the transfer. The worker sends the REFER after the announcement has played, unless the call started ending in the meantime. From the moment the REFER goes out, the worker counts the call as transferred, so a `session.closed` that arrives before OpenAI answers the REFER still records the transfer. The call record's transfer state shows how far the transfer got:

- `referred`: OpenAI accepted the REFER. Nobody has answered yet.
- `completed`: the sideband reported `transport.answered`, so the destination picked up.
- `failed`: OpenAI refused the REFER, the sideband reported `transport.failed`, or the session was still open 70 seconds after `referred`. The worker tells GPT-Live, which offers to take a message, and the operator gets a transfer alert. The agent can then try another transfer.

OpenAI documents `transport.answered` and `transport.failed` for outbound SIP legs. The worker treats the leg the carrier dials for a REFER as one. An accepted REFER ends OpenAI's leg, so `session.closed` follows. With Twilio it doesn't follow soon: OpenAI doesn't hang up when Twilio's NOTIFY reports the transfer, so Twilio hangs up OpenAI's leg itself 32 seconds after the destination answers, and the destination may ring first. On a Twilio test call on 2026-10-12, the session closed about 35 seconds after the REFER. Twilio sent no `transport.answered`. If the session closes without either event, the transfer stays at `referred`. If neither the close nor an event arrives within 70 seconds, the caller is still talking to GPT-Live, and the worker records the transfer as `failed`. A 30-second limit recorded every Twilio transfer as `failed`.

The worker ends phone calls with OpenAI's SIP hangup and browser calls with `session.close`. Either way it keeps the sideband open until `session.closed` brings the final usage, for up to 15 seconds. If the connection drops first, it records the latest `session.usage.updated` seconds, or its own measurement when that's larger, and logs `usageConfirmed: false` on `live.closed`.

If the sideband connection fails before the session has sent anything, for example when OpenAI answers it with a 504, the worker reconnects up to 3 times, after about 250 ms, 500 ms and 1 second. Once the session has sent an event, a dropped sideband ends the call, because a new connection replays the last 3 seconds of events and could answer a request twice.

The replay window also limits how late the worker can attach. The admin gives a cold worker 10 seconds, but an attach more than 3 seconds after a phone call's session started misses `session.started` and the caller's first words. The delegation event carries no request text, so the worker can't recover them. It flags the attach as late when `session.started` hasn't arrived 3.5 seconds after the connection opens, or when an event before it sits more than 3.5 seconds into the session. Each delegated request then tells the agent that the conversation is missing its start, so the agent asks the caller for missing details instead of guessing. Since fork PR #98, when the replay shows the attach is late, the greeting fallback goes out a second after the connection opened, once the rest of the replay has shown whether anyone was speaking, instead of at 3.5 seconds. `live.closed` logs `lateAttach` and `firstEventMs`, the session time of the first event the worker received.

If the worker can't attach, the admin ends the session and records the call as `setup_failed`, so nothing talks or bills without the worker. A browser session that never started still costs OpenAI's 15-second setup charge, so the admin records those 15 seconds. The admin has no sideband, so it asks the worker to close browser sessions at `/internal/live/end`.

A worker that is shutting down answers the attach with HTTP 503 and closes the connection, so the admin's retry doesn't reach it again over a kept-alive connection.

The admin picks a copy of the worker for each request (since fork PR #168). Railway's private name for the worker, in `WORKER_INTERNAL_URL`, lists one address for each running copy, but Node's `fetch` connects to the first address and keeps that connection, so every call went to one copy, the one shutting down included. So the admin looks the name up itself for each attach, end and greeting request, and tries the addresses in a new random order each time: the family `fetch` would pick first (the first address's, IPv4 or IPv6), then the other. A copy that answers 503 or can't be reached passes the request to the next at once. When every copy refused an attach, the admin waits 250 ms, looks the name up again so a copy that has just started is found, and tries them all again, then waits 750 ms for a last round, all within the same 10-second timeout. That gives the deploy's new instance a chance to take the call. An end or a greeting isn't retried once every copy has refused, nor is any request every copy failed to reach without a refusal. The requests are safe to repeat on another copy: the attach lock below lets one worker answer each session, ending a session twice does nothing, and a recording already under way isn't started again. A name with one address or none, an IP address, and an `https://` address, which needs its name for the certificate check, are used as they are (`apps/admin/src/lib/live-prototype.ts`).

Only one worker answers each session. The worker takes a lock in Redis, `live-attach:<session id>`, when it attaches and renews it every 10 seconds while the call runs. The lock expires 30 seconds after the last renewal. If Redis loses the lock while its worker is alive, for example after a Redis restart, the worker takes it back at its next renewal.

Each renewal checks that the worker still holds the lock. A worker that couldn't reach Redis for longer than 30 seconds can find that a recovery job gave the call to another worker. It then detaches: it closes its sideband without hanging up, leaves the call record and the transcript to the new owner, and logs `live.detached`. When a call ends, the worker keeps the lock until it has finalized the call record, so a recovery job can't take the ending call and finish it with estimated seconds. It then deletes the lock only if it still holds it, so it never frees a lock another worker took over.

## Deploy the worker during calls

When the worker gets SIGTERM or SIGINT, it drains instead of hanging up:

1. `/health/ready` and new attaches return HTTP 503. The admin sends a refused attach to another copy, or retries it, which gives the new deployment a chance to take the call.
2. The worker stops taking background jobs. Calls in progress go on until they end, up to the drain timeout.
3. At the drain timeout, GPT-Live tells each remaining caller that the service is restarting, apologizes and asks them to call back. The worker hangs up once that goodbye has played. The call record gets the disposition `service_restart`, and billing counts the call like any other. An attach that was still taking its lock at the timeout becomes active after it, and gets the same goodbye. The recovery job takes no calls while the worker drains.
4. The worker waits until every call record is finalized, then closes its database pools and exits.

Railway sends SIGKILL `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` after SIGTERM. The default is 0, so every deploy cuts calls off. On the worker service, add `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` as a service variable set to `1860` (31 minutes), so a 30-minute call can finish on its own. Add it as a variable rather than only in the service settings: the worker reads it and drains for that long minus 45 seconds, which leaves time for the goodbyes and finalization. The new deployment takes new calls while the old one drains. `.railway/railway.ts` sets it to 1860 in production and keeps the shorter value staging sets in the dashboard, so `railway config apply` never deletes it. On a self-hosted Railway deployment, add it to the worker yourself.

On other platforms, set `LIVE_DRAIN_TIMEOUT_MS` to the drain timeout. With neither variable set, the worker wraps up calls as soon as it gets the signal. The worker image starts Node directly, so Node receives the signal. A wrapper such as `npm start` would swallow it.

## Recover calls after a worker crash

If the worker process dies mid-call, nobody answers the call's delegations, and its call record stays open with its minutes reserved. One scheduled job, `live.recoverOrphans`, runs every minute on the critical queue and covers every business. Each run takes those calls over:

1. It lists the open GPT-Live calls, phone and browser, that started between 60 seconds and 2 hours ago. It first finds the businesses with such a call, then reads each one's calls under that business's own access rules, one business at a time. If it can't read a business's calls, it logs the error and moves on to the next business.
2. It leaves alone a call that saved a transcript turn in the last 45 seconds, because a worker is still running it.
3. For each other call, it tries to take the attach lock. A missing lock means the call has no worker. When another worker holds the lock, the job leaves the call alone, and two workers running the job at once can't both take it.
4. A dead worker stops topping up its calls, so a phone call that has run past its reservation asks for one more top-up first. The job hangs up a call still past its reserved length and finishes its record. It stops waiting for the hangup after 5 seconds, so a slow OpenAI can't hold up the job or a drain.
5. It attaches to any other call from this worker, with a request rebuilt from the call record: the channel, the conversation, the caller's number, intake-only mode for prospect demos, and what's left of the reserved length. New transcript turns follow the ones already saved, and the worker doesn't send the greeting again. It tops up a phone call's reservation as the first worker did.

No call runs longer than 30 minutes, so an open record older than 2 hours belongs to no running call. The job leaves those for an operator to close, which keeps old records out of the current period's usage and Polar sync. `scripts/operations/voice-recovery.ts` closes old browser calls. It doesn't cover phone calls.

A live session sends events as soon as a sideband connects: the sideband replays the last 3 seconds, and output audio flows even through silence. If 5 seconds pass after the connection opens with nothing but errors, the worker treats the session as gone. It hangs up, which does nothing to an ended session, and stops waiting for the hangup after 5 seconds. Once the hangup goes through, the worker finishes the call as `connection_lost`. The billed length runs from the call's start to its latest saved sign of activity, its last transcript turn or its media start, and stops at the reserved length.

The wait for the first event starts when the connection opens, so a slow connection doesn't count as silence. If the sideband can't connect at all, or the hangup fails, the worker leaves the session running. It releases the lock, logs `live.recovery_deferred`, and the next run tries again. Once the call passes its reserved length, step 4 hangs it up and finishes it, which ends the retries.

A session that answers carries on with the new worker. Delegations made between the crash and the re-attach went unanswered. The transcript also misses what the caller and GPT-Live said in that gap, apart from the 3 seconds the sideband replays, so the agent works from a conversation without its start, as after a late attach. When the call ends, OpenAI's usage in `session.closed` covers the whole session and decides the billed seconds. Without it, the worker measures from the call's original start.

The worker logs `live.recovered` when a session answers, with `gapMs`, the time since the call's last sign of activity. It logs `live.orphan_finished` when it finishes a call itself, with `reason` (`session_gone` or `past_reservation`) and `measuredSeconds`. The job does nothing when `LIVE_PROTOTYPE_ENABLED` isn't `true` or Redis is down, because without Redis it can't tell a dead worker from a live one.

## Recordings

Sessions run with `store: true` (see `packages/agent-core/src/live/session.ts`), so OpenAI keeps each call's recording and the worker can download it. The database write that finishes a call also queues a `call.saveRecording` outbox job. The job downloads the stereo WAV from OpenAI and saves it in LobbyStack storage, where it follows the plan's retention. As an outbox job, the copy survives a worker restart.

OpenAI finishes the recording after the session closes and answers 404 or 409 until it's ready. The job first runs 5 seconds after the call ends. After each 404 or 409 it queues another attempt with twice the delay: 10, 20, 40, 80 and 160 seconds, about 5 minutes over 6 attempts. Any other error from OpenAI ends the copy. A storage or database error fails the job, and the queue retries it.

OpenAI's copy follows OpenAI's rules, not the plan's retention. Its [GPT-Live data controls](https://developers.openai.com/api/docs/guides/your-data) say:

- OpenAI keeps a stored session's recording for 30 days: "Stored sessions and their index expire after 30 days."
- We can't delete it sooner: "The API does not provide a public stored-session deletion endpoint."
- Abuse monitoring logs for `/v1/live/sessions` have their own 30-day retention.
- With Zero Data Retention, OpenAI treats `store` as `false`, so no recording exists to copy.

The [Live conversations guide](https://developers.openai.com/api/docs/guides/live-conversations) adds that storage must be enabled for the OpenAI project and needs a data policy that permits persistence.

When a business deletes a recording, or its plan's retention runs out, OpenAI's copy stays until its 30 days are up. Tell businesses that OpenAI keeps each call's recording for 30 days and that we can't delete it sooner. OpenAI doesn't say whether the 30 days start when the session starts or when it ends.

## Interruptions and background noise

OpenAI handles turn-taking. GPT-Live listens while it speaks, stops when the caller talks over it, and decides when the caller has finished. The session has no turn-detection or noise-reduction settings to tune. You can only shape this behavior through the live instructions in `packages/agent-core/src/instructions.ts`.

In the browser, the microphone runs with echo cancellation, noise suppression, and automatic gain control turned on. Phone audio arrives at OpenAI as the carrier sends it.

## Choose the GPT-Live model

Since fork PR #245, calls run on `gpt-live-1.1`, which OpenAI's API has offered since 2026-11-19. It takes the same Live API events and session config as `gpt-live-1`, over SIP and WebRTC, at the same $0.05 a minute, and OpenAI says it transcribes better, gets letters, numbers and accents right more often, and follows instructions more closely, without publishing figures. It counts against a concurrent session limit of its own, which OpenAI doesn't publish, and OpenAI's data residency table lists only `gpt-live-1`, which has no shutdown date. Checked against `develop/r2` at `3899f54`, with this change on top, and OpenAI's model, pricing and prompting pages as read on 2026-11-27.

- **`LIVE_MODEL`** on the admin and the worker picks the model: unset for `gpt-live-1.1`, or `gpt-live-1` to go back without a code change (`liveModelSetting` in `packages/shared/src/liveModel.ts`). Both services read it as they start and refuse to start on any other value. Give both the same one: openings are recorded per model, so a worker on the other model records openings the admin never looks for, and calls open with the greeting command.
- **Every call starts on it:** phone calls, the website widget's calls, the dashboard's test calls and demos (`buildPhoneSessionConfig` and `buildBrowserSessionConfig` in `packages/agent-core/src/live/session.ts`), and so does each recording of an opening.
- **When OpenAI refuses it,** the admin starts the call on `gpt-live-1` instead and logs `live.model_fallback` as a warning, with OpenAI's `status` and `code`, the `model` it refused and the `fallbackModel` (`withLiveModelFallback`). It does so only for a refusal `gpt-live-1` may not share: a 400, 403, 404, 429 or 503, such as a project that doesn't allow `gpt-live-1.1` or that model's session limit being full. A refusal that holds for every model fails as before: no credit (`insufficient_quota`, `credit_balance_exhausted`), a spend or usage limit, a country OpenAI doesn't serve, or `decision_already_made`. So does a server error, after which the session may exist. It tries `gpt-live-1` once. A phone call is accepted a second time for this, which no real call has needed yet. A call that falls back still plays the opening recorded on `LIVE_MODEL`'s model.
- **The model goes with the call:** the admin passes it in the attach as `model`, and the worker logs it in `live.closed`, adds it to `voice.call_latency_recorded` and `voice.delegation_completed` as `liveModel`, and records the call's cost under it, with that model's price version (`LIVE_PRICING` in `packages/domain/src/server/liveCalls.ts`). A call the worker took over after a crash, or one only a repeated delivery accepted, is recorded under `LIVE_MODEL`'s model.
- **Standby,** OpenAI's $0.02 a minute for a paused session, needs a browser session started with `wake_policy` and `idle_timeout_s`, which calls don't use.
- **Instructions:** OpenAI's prompting guide words the delegation policy for `gpt-live-1.1` as "Delegate to the backend", as `buildLiveInstructions` already did, and `gpt-live-1`'s as a `<|SpawnThinking|>` command. Both models get the same instructions.

Run `pnpm voice:eval` on each model to compare them ([compare GPT-Live models](testing.md#compare-gpt-live-models)). If the admin logs `live.model_fallback` for every call, allow `gpt-live-1.1` on the OpenAI project's **Limits** page, or set `LIVE_MODEL=gpt-live-1` on both services.

## Configure the runtime

The admin and worker read these variables:

| Variable | Service | Purpose |
| --- | --- | --- |
| `LIVE_PROTOTYPE_ENABLED` | admin, worker | Set to `true` to accept GPT-Live calls. Browser calls fail without it. |
| `LIVE_MODEL` | admin, worker | Optional. The GPT-Live model calls run on: unset for `gpt-live-1.1`, or `gpt-live-1`. Set the same on both. See [Choose the GPT-Live model](#choose-the-gpt-live-model). |
| `OPENAI_API_KEY` | admin, worker | Creates, accepts, and ends sessions, and downloads recordings. |
| `OPENAI_WEBHOOK_SECRET` | admin | Verifies OpenAI's incoming-call webhook. Phone path only. |
| `INTERNAL_SERVICE_TOKEN` | admin, worker | Authenticates the admin's attach request to the worker. |
| `WORKER_INTERNAL_URL` | admin | Private URL of the worker's HTTP port, for example `http://worker:3002`. When its name lists several addresses, one per copy of the worker, the admin spreads calls over them (see the attach above). |
| `TWILIO_SIP_TRUNK_SID` | worker | Adds new phone numbers to the SIP trunk. The worker refuses to provision a number without it. |
| `WEB_CALL_MAX_DURATION_MS` | admin | Optional. How long a browser call can last, in milliseconds. The default and the most is `1800000` (30 minutes). Set it lower to shorten website widget, dashboard and demo calls. |
| `LIVE_RECORDED_GREETING` | admin, worker | On unless set to `false` (since fork PR #139; before, only `true` turned it on). On the admin, calls open with a recording of the greeting; on the worker, every active receptionist's opening is recorded before its calls. The admin and worker need the same `REDIS_URL` and `REDIS_PREFIX`. See [Open calls with a recording](#open-calls-with-a-recording). |
| `LIVE_RECORDED_GREETING_PHONE` | admin | Optional. Set to `false` to keep phone calls on the greeting command while browser calls open with the recording. |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | worker, admin | Railway's time between SIGTERM and SIGKILL. Set it to `1860` on the worker so calls can finish during a deploy (see [Deploy the worker during calls](#deploy-the-worker-during-calls)), and to `60` on the admin so a deploy doesn't stop it while it connects a call to a worker. |
| `LIVE_DRAIN_TIMEOUT_MS` | worker | Optional. How long a shutdown lets calls finish on their own before it ends them with a goodbye. Overrides the timeout derived from `RAILWAY_DEPLOYMENT_DRAINING_SECONDS`. |
| `WEB_CALL_PUBLIC_BUSINESS_SLUG`, `WEB_CALL_ALLOWED_ORIGINS` | admin | The business the landing demo calls, and the sites allowed to start it. |
| `AI_CHAT_MODEL`, `AI_CHAT_REASONING_EFFORT` | admin, worker | The agent's model and, on OpenAI, its reasoning effort. Leave both blank for `gpt-6-luna` on `high`. |
| `AI_DELEGATION_MODEL`, `AI_DELEGATION_REASONING_EFFORT`, `AI_DELEGATION_SERVICE_TIER` | worker | The model, reasoning effort and OpenAI processing tier for answering GPT-Live's delegated requests during a call. Leave them blank to use the agent's model on `low` reasoning and the `priority` tier. |
| `AI_SUMMARY_MODEL`, `AI_SUMMARY_REASONING_EFFORT` | worker | The model and reasoning effort for the one-line summary written after each call. Leave both blank to use the agent's model on `low`. |
| `AI_TRANSLATION_MODEL`, `AI_TRANSLATION_REASONING_EFFORT`, `AI_TRANSLATION_SERVICE_TIER` | worker | The model, reasoning effort and OpenAI processing tier for translating each call after it ends, beside its summary, and each chat and text message, on `develop/r3`. Leave them blank to use the summary's model on `low` reasoning and OpenAI's default tier ([translations](../features/translations.md)). |

The worker listens on its health port for `/internal/live/attach`. Keep that port on the private network.

## Set up the phone path

The phone path needs an OpenAI project with SIP enabled and a Twilio account. To connect them:

1. In the OpenAI dashboard, add a webhook for `live.transport.incoming` that points to `https://your_app_domain/api/webhooks/openai/live`, and set its secret as `OPENAI_WEBHOOK_SECRET` on the admin.
2. In Twilio, create an Elastic SIP trunk with the origination URI `sip:your_openai_project_id@sip.api.openai.com;transport=tls`, and set its transfer mode to allow transfers to any number.
3. Set `TWILIO_SIP_TRUNK_SID` on the worker. New numbers join the trunk when you provision them, and provisioning fails without it.
4. Move each existing number onto the trunk with `scripts/operations/move-number-to-gpt-live.ts`.

The script only prints what it would change until you pass `--apply`:

```sh
pnpm exec tsx scripts/operations/move-number-to-gpt-live.ts \
  --business-id your_business_id --number +15815550123 --apply
```

A number off the trunk has nothing to answer its calls, so keep every number on it.

To take calls and texts on a local stack while a deployment keeps its numbers, see [Run and debug LobbyStack on your desktop](./local-debugging.md).
