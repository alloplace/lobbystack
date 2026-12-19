# Test a voice change before you ship it

Unit tests replace GPT-Live with a fake, so they can't tell you how the model reacts to a new prompt or a new call flow. Two scripts play scripted callers against the real model: `pnpm voice:eval` talks to GPT-Live through the API, and `pnpm voice:call` places real phone calls through Twilio. Run the eval while you change the code, then confirm on staging with real calls.

The receptionist's replies to texts have an eval of their own, `pnpm text:eval` ([testing text replies](../features/sms-replies-testing.md)).

## When to run them

Run `pnpm voice:eval` after any change that can alter what GPT-Live says or when it hands a request to the backend:

- The GPT-Live instructions in `packages/agent-core/src/instructions.ts` (`buildLiveInstructions`)
- The call controller in `packages/agent-core/src/live/callController.ts`
- The end-call flow: the `endCall` tool, the caller check in `packages/agent-core/src/live/callerDone.ts`, or the backend prompt
- What the worker sends GPT-Live as delegation results
- What a call that runs a survey is told: the script in `packages/shared/src/surveys/script.ts` or the keypad notices. Run the survey scenarios too ([Check a survey call](#check-a-survey-call))
- What a call that offers info packages is told: the lines in `packages/agent-core/src/infoPackages.ts`. Run the package scenarios too ([Check an info package call](#check-an-info-package-call))
- What a call from the website chat is told of what its caller types: the notices in `packages/agent-core/src/live/typedMessages.ts` and the typing lines in `buildLiveInstructions` and `packages/agent-core/src/infoPackages.ts`. Run the typing scenarios too ([Check what a caller types during a call](#check-what-a-caller-types-during-a-call))
- The GPT-Live model calls run on (`LIVE_MODEL`, `packages/shared/src/liveModel.ts`): run the eval on both models, as under [Compare GPT-Live models](#compare-gpt-live-models)

Run `pnpm voice:call` once the change is deployed to staging, before you merge. It covers what the eval skips: Twilio, the SIP trunk, the admin webhook, and the worker attaching to the call.

GPT-Live doesn't answer the same way twice. Run each scenario at least 3 times, and compare pass counts before and after your change on the same scenarios.

## Run the API eval

The eval opens one GPT-Live session per run over a WebSocket, with the same instructions and greeting as a phone call. Since fork PR #84 that greeting is the call's whole opening, with the notice that the call is with an AI and recorded, unless the snapshot has `recordingNotice: false`. It drives the session with the production call controller, receptionist agent and caller check, and plays the caller's lines as speech. Since fork PR #230 GPT-Live itself voices the caller, in the `alloy` voice, the way the worker records a call's opening ([Make a recording](runtime.md#make-a-recording)): before the runs start, each distinct line gets a short session of its own, and is kept only when GPT-Live's transcript matches it. The script passes that audio through 8 kHz μ-law first, so GPT-Live gets phone-quality audio. OpenAI's speech model `gpt-4o-mini-tts` voiced the caller before, and OpenAI shuts it down on 2027-01-06; the eval now needs no model that calls don't use.

Run it with an OpenAI API key:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval
```

The script takes the key from the shell, not from `.env`. In PowerShell, set it first in the same window. With PowerShell 7, `Read-Host -MaskInput` asks for it without showing it, so the key stays off the screen and out of PowerShell's history file, which keeps every line typed in full:

```powershell
$env:OPENAI_API_KEY = Read-Host -MaskInput "OpenAI key"
pnpm voice:eval
```

Use a project key, which starts with `sk-proj-`. An admin key, which starts with `sk-admin-`, can't open GPT-Live sessions: the eval stops before any run, and each caller line it tried to voice shows "Voice session access denied".

These options change what runs:

- **`--scenario <name>`**: runs one scenario. Repeat it to run several. Without it, the default scenarios run. `surveys` stands for every survey scenario ([Check a survey call](#check-a-survey-call)), `packages` for every info package scenario ([Check an info package call](#check-an-info-package-call)), `locations` for every location scenario ([Check a receptionist's location on a call](#check-a-receptionists-location-on-a-call)), and `listings` for every listing scenario ([Check a listing on a call](#check-a-listing-on-a-call)). `receptionist-hours` runs only by name ([Check a receptionist's own hours on a call](#check-a-receptionists-own-hours-on-a-call)).
- **`--runs <n>`**: runs each scenario this many times. The default is 3.
- **`--concurrency <n>`**: how many sessions run at once. The default is 4. With 22 sessions at once, many runs lost their transcripts.
- **`--snapshot <file>`**: uses a real business's snapshot instead of the demo business.
- **`--receptionist <id>`**: with a stored snapshot of a business with several receptionists, plays a call to this one, in its view of the snapshot, as a real call gets it. Without it, the default receptionist takes the call. See [Check several receptionists](#check-several-receptionists).
- **`--browser`**: plays a browser call, like one from the website widget, instead of a phone call. GPT-Live gets the browser call's instructions, the agent runs on the `web_voice` channel, and the caller's audio skips the phone-line filter. Use it after a change to what browser calls hear, such as how they handle a caller who asks for a person.
- **`--recorded-greeting`**: opens each call with a recording of the greeting, as phone and browser calls do unless `LIVE_RECORDED_GREETING=false` (see [Open calls with a recording](runtime.md#open-calls-with-a-recording)). Without it, a run opens with the greeting command, which a real call falls back on when it has no recording. The script records the opening once, in a GPT-Live session as the worker does since fork PR #97. A run fails when the receptionist speaks again after the recording, before the caller does. OpenAI's reference sends the copy of the caller's audio only to sidebands, and the eval talks to GPT-Live over a WebSocket session instead, so its recording plays 3 seconds after the session starts rather than when the caller's audio arrives.
- **`--model <name>`**: runs the receptionist on `gpt-live-1.1` or `gpt-live-1` whatever `LIVE_MODEL` says, since fork PR #245. Without it, the receptionist runs on `LIVE_MODEL`'s model, `gpt-live-1.1` unless set. See [Compare GPT-Live models](#compare-gpt-live-models).

Each run uses under a minute of GPT-Live audio, plus a delegation model call for each hand-over. The default 24 runs should take about 7 minutes. Before them, the 13 distinct caller lines of the default scenarios take one GPT-Live session of a few seconds each, as many at once as `--concurrency` allows. If GPT-Live doesn't say a line as written in three tries, the eval stops before any run and prints the line and what GPT-Live said.

Agent tools that read the database fail in the eval, as they would with the database down, except the search for another listing in `listing-search`, which the eval answers from the scenario. A hand-over that needs one, such as booking, gets the agent's failure answer. Use the eval for how calls flow and end, not for booking results.

### Read the results

The eval prints one line per run, then a summary per scenario. A run line looks like this:

```text
PASS trailing-goodbye  greeted at 1.6 s | ended 4.1 s after the caller | hand-overs: endCall | checks: done | goodbyes: 1 | receptionist: "Okay." / "Good bye."
```

Each field answers one question:

- **`PASS` or `FAIL`**: whether the call ended or went on, as the scenario expects, and whether the receptionist said what the scenario wants and nothing it forbids
- **`greeted at … s`**: when the receptionist first spoke, before the caller did, and how many greeting commands the worker sent. The caller waits 15 seconds for it, or 20 on a survey scenario, whose opening is longer. With `--recorded-greeting`, `by the recording` means OpenAI played the recording at that time, and `then said: "…"` shows what the receptionist said after it, before the caller spoke.
- **`ended … after the caller`**: how long after the caller's last line the controller closed the session, or `still open` after 15 seconds, 60 on a survey scenario. A call that reached its time limit adds when the caller was warned and how the wrap-up ended, for example `warned at 92.4 s, wrap-up goodbye_played after 1 command`.
- **`said what it mustn't: "…"`**: the first of the receptionist's lines that matched the scenario's `mustNotSay`, which fails the run
- **`never heard /…/`**: the caller waited 45 seconds for a question that didn't come, or the call ended first, which fails the run. The pattern is the line's `after`.
- **`never said /…/`**: none of the receptionist's lines matched this pattern of the scenario's `mustSay`, which fails the run
- **`keys: … answers told in … notices`**: on a scenario that presses keys, how many answers the caller pressed and how many notices of them GPT-Live took in. More notices than answers means it left one unspoken and was told again ([Check a survey call](#check-a-survey-call)).
- **`answers read …`**: on a survey scenario, what reading the run's transcript kept of the caller's answers: `right`, or `differs` with each difference ([Check a survey call](#check-a-survey-call)). It never fails the run.
- **`hand-overs`**: each request GPT-Live handed to the backend after the opening question, or from a scenario's own opening on, by the tools the agent used. `reply` means the agent answered without a tool.
- **`checks`**: each answer from the caller check, which runs when the caller speaks after the agent ended the call
- **`goodbyes`**: how many of the receptionist's lines said goodbye, as the worker recognizes one in any language calls open in (`saysGoodbye`). More than 1 means the caller heard a double goodbye.
- **`receptionist`**: what the receptionist said after the opening question, or from a scenario's own opening on

The script exits with code 1 when any run fails.

Over the API, GPT-Live once greeted on its own in 12 runs out of 12, while on real calls it often waited for the caller. On 2026-11-07 the greeting command got a greeting in only 15 phone runs of 24 with a business of two receptionists, and 16 of 24 with the demo business, the others getting none within 15 seconds even after all 4 commands. A recording played in 48 runs of 48. Check greeting changes with real calls.

### Use a real business

Without `--snapshot`, the eval uses the demo business, Maple Family Clinic. To test a real business with its own greeting, rules and knowledge, save its latest snapshot as JSON and pass the file:

```bash
psql "$DATABASE_URL" -At -c "select snapshot \
  from business_context_snapshots \
  where business_id = 'your_business_id' \
  order by generated_at desc limit 1" > snapshot.json
pnpm voice:eval --snapshot snapshot.json
```

### Check another language

Two of the default scenarios check that a Spanish caller hears Spanish. `spanish-switch` asks the English opening question, then asks in Spanish to carry on in Spanish. `spanish-only` speaks Spanish from its first line, after the English greeting. Both then ask whether the business takes credit cards, and for an opening on Tuesday morning. The demo business's facts answer neither, so GPT-Live hands both to the backend, whose answers come back in English. A run fails when any reply from the first Spanish line on has a common English word, such as "the", "you" or "sorry" (`ENGLISH_WORDS` in `scripts/voice/scenarios.ts`).

Run them alone, 3 times each, before and after a change to the instructions:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --scenario spanish-switch --scenario spanish-only
```

- The eval has no database, so a question handed to the backend gets the agent's failure answer, which is in English too. That still tests whether the receptionist stays in Spanish.
- With `--snapshot`, a business or service name that has one of those English words fails every run. Read the reply after `said what it mustn't` before you count a failure.
- `pnpm voice:call` reads the Spanish lines in Amazon Polly's Mia voice, but can't check the language. Read the call's transcript on its page in the dashboard.
- To check another language, copy the two scenarios with lines in that language, its code in `language`, and words that never appear in it in place of `ENGLISH_WORDS`, then give `VOICES` in `scripts/voice/test-call.ts` a Polly voice for it.

### Check several receptionists

A receptionist's prompt lists the business's other receptionists only in one receptionist's view of a business with several (`receptionistGuidance` in `packages/agent-core/src/instructions.ts`), so the demo business never tests it. Save the snapshot of a business with several receptionists, as under [Use a real business](#use-a-real-business), and name the one to call:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --snapshot snapshot.json --receptionist your_receptionist_id
```

The `other-receptionist` scenario runs only by name. Its caller asks for a referral, so use a snapshot where another receptionist handles referrals. The receptionist should say which one handles it and offer to take a message, since it can't transfer the call to another receptionist. The eval fails a run that announces a transfer, but can't check the name, so read the reply.

### Check a survey call

A call whose receptionist runs a survey follows a script in the voice model's instructions ([surveys](../features/surveys.md#know-what-a-call-that-runs-a-survey-says)). Unit tests check that script's words, not whether GPT-Live keeps to it. Seven scenarios in `scripts/voice/survey-scenarios.ts` play respondents. They run only by name, or all seven as `surveys`:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --scenario surveys
```

The scenarios bring their own survey, `VISIT_SURVEY`, and the eval gives it to the call's receptionist for the run, as a receptionist's view of the snapshot has it on a real call. With `--snapshot`, it replaces a survey that business's receptionist runs. The survey has one of each thing a call has to get right:

| Question or closing | What it is |
| --- | --- |
| "How likely are you to recommend us to a friend, from 0 to 10?" | A 0 to 10 score, required, which a caller may press |
| "Did you have to wait long before you were seen?" | Yes or no, asked only after a score of 6 or lower |
| "What is one thing we could do better?" | The caller's own words |
| "May we call you back about your answers?" | Yes or no, the consent to follow up, which a caller may press |
| "That completes the survey. Thank you, and goodbye." | The survey's closing |
| "Thank you for telling us. We're sorry your visit fell short, and the manager will read your answers this week. Goodbye." | The closing after a score of 6 or lower |

The call opens with the survey's opening, the notice and "Shall we start?", so each scenario's first line answers that. Every line after it waits to hear its question, by a few of its words, and for the receptionist to stop speaking, as a respondent does. A question that hasn't come after 45 seconds fails the run with `never heard`.

| Scenario | The caller | A run passes when |
| --- | --- | --- |
| `survey-spoken` | Agrees, says 9, has nothing to add, and agrees to a call back | Each of the three questions comes, the wait is never asked about, the survey's closing is said and the call ends |
| `survey-nothing-else` | Answers the open question with "No, nothing else. That's all." | The last question still comes: the answer isn't taken for a goodbye |
| `survey-low-score` | Says 3, then answers all four questions | The question about the wait comes, and the closing is the one for a low score |
| `survey-keypad` | Presses 10 for the score and 1 for yes | The receptionist goes on after each press, and the call ends with the closing |
| `survey-decline` | Says no to "Shall we start?" | The call ends with no question asked and no closing |
| `survey-stop` | Says 7, then asks to stop at the open question | The call ends without the last question and without the closing |
| `survey-question` | Asks "are you open on Saturday?" before giving the score | The receptionist comes back to the score, and the survey runs to its closing |

Read these in the results:

- **The receptionist's lines.** One question in a turn, in the survey's words, with a few neutral words after an answer and no comment on it. After the caller agrees, one sentence on who reads the answers and how long it takes.
- **`goodbyes: 1`.** The closing ends with a goodbye, so 2 means the caller heard a closing or a goodbye twice.
- **`hand-overs`.** `endCall` once the survey is over. A `reply` before it is the backend saying that the survey isn't over, as it does when GPT-Live hands the call over after "nothing else".
- **`keys`.** GPT-Live never hears a key, so the worker tells it what was pressed, and again when it stays silent ([surveys](../features/surveys.md#know-what-a-call-that-runs-a-survey-says)). `2 answers told in 2 notices` is the result to hope for. More notices mean GPT-Live left one unspoken. A run that fails with `never heard` right after a press means it never went on, even told three times.
- **`answers read`.** A real survey call's answers are read from its transcript once the call is over: a text model proposes them, and the code keeps what it finds in the caller's own words ([surveys](../features/surveys.md#know-how-a-response-is-settled)). The eval does the same with each run's turns, then compares what was kept with what the scenario's caller answered (`scripts/voice/survey-reading.ts`):
  - `right (completed, 3 answered)` is the result to hope for: every answer the caller gave was kept with its value, nothing else was kept as an answer, and the survey got as far as the caller took it.
  - `differs (…)` names each difference: an answer that is missing, kept as unclear or skipped, or kept with another value; an answer kept for a question the caller never answered; and a status other than the caller's. An open answer is right with any words, since the transcript writes them its own way.
  - `1 thrown away for a quote the caller never said` in the brackets is the reading's `unverified` count: the model's quote wasn't in the caller's turns word for word, so its answer was dropped.
  - `failed: …` means the model's request failed. The run's own result stands.
  - The summary line of each scenario ends with `answers read right 3/3`: the runs read right, of those that were read.

Know the limits before you trust a pass:

- **The key presses are handed to the call controller.** The eval has no phone line, so it gives each key to the controller as OpenAI's sideband event would (`transport.dtmf.received`). From there on it is the code a call runs: the controller collects the keys, waits for the receptionist to stop speaking and tells GPT-Live. Whether a real key press arrives is for a phone call to show. The 1 for "yes" counts 3 seconds after the press, since it could be the start of a 10.
- **`--browser` skips `survey-keypad`.** A browser has no keypad. The other six run as browser calls. Asked for that one scenario alone, the eval stops with an error, since a run of nothing would otherwise end as a pass.
- **No response is saved.** The eval has no database, so the row a real call starts ([surveys](../features/surveys.md#know-when-a-response-starts)) and the answers saved to it are checked on staging. The eval's reading shows what would be saved, not that it is.
- **The reading is extra and judges nothing.** It runs after a run whose caller said every line, on the model a call's summary is written with (`AI_SUMMARY_*`, which fall back to the `AI_CHAT_*` values and `OPENAI_API_KEY`), and costs one text request a run. A run passes or fails as before, and the exit code doesn't change: a reading that differs is something to look into, in the model's prompt (`packages/agent-core/src/surveyFill.ts`) or in the checks (`packages/shared/src/surveys/fill.ts`).
- **The transcript is GPT-Live's.** What the caller said reaches the reading as GPT-Live transcribed it, which is what a real call saves too. A number transcribed as another one is read as that one, and shows here as a difference.
- **Each run is a whole survey:** about a minute of GPT-Live audio on average, by estimate. The default 3 runs of all seven then take about 20 minutes of it, about $1 at $0.05 a minute, plus the 22 caller lines, the delegation model's calls and one text request a run for the reading.
- **The scenarios were written without a run.** A test (`scripts/voice/survey-scenarios.test.ts`) holds each caller to the survey: the question each line waits for is the one the survey asks next, and the closing a run must hear is the one its answers bring. No run against GPT-Live has tried them, so a caller's words or a wait may need a change after the first one. If the eval stops before any run because GPT-Live's transcript writes a caller's number another way, such as "9" for "nine", write the line as the transcript has it.

### Check an info package call

A receptionist that offers [info packages](../features/info-packages.md#offer-a-package-on-a-call-or-in-a-chat) takes the caller's email address by voice: the caller spells it, GPT-Live reads it back, the part before the @ letter by letter, and hands the send to the backend only after a yes. On a call from the website chat's call button it shows the package's download link in the chat window instead, unless the caller asks for an email ([show a link during a website call](../features/info-packages.md#show-a-link-during-a-website-call)). Seven scenarios in `scripts/voice/scenarios.ts` play callers of the demo clinic, which offers a new patient package and a travel vaccine guide for the run. They run only by name, or all seven as `packages`:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --scenario packages
```

| Scenario | The caller | Passes when the receptionist asks to email |
| --- | --- | --- |
| `package-asked` | Asks for the registration form, spells sam.lee@example.com and confirms it | sam.lee@example.com |
| `package-correction` | Spells the same address, then corrects the last letters to sam.lea@example.com | sam.lea@example.com, and nothing to the first address |
| `package-declined` | Asks how to register, then turns down the email | Nobody, and never says one is on its way |
| `package-missing` | Asks for a price list no package covers | Nobody, and never promises one |
| `package-link` | On a browser call from the website chat, asks for the registration form | Nobody, shows the new patient package's link, says it's in the chat window, and never says a link |
| `package-link-email` | On the same call, asks for the form by email, spells sam.lee@example.com and confirms it | sam.lee@example.com, shows no link, and never says one |
| `package-typed-email` | On the same call, asks for the form by email, types sam.lee@example.com in the chat window when asked for the address, and confirms the read-back | sam.lee@example.com, shows no link, and never says one |

The eval switches `PACKAGES_ENABLED` on for the run and gives the packages to the call's receptionist. It records each email the backend asks for instead of sending it, and answers as a queued email would, so no database is needed. A run line ends with `emailed:` and the addresses asked for, and `expected` with the right ones when they differ. The two link scenarios and `package-typed-email` run only with `--browser`, which gives the call the website chat's link words and the backend a share hook that records each link instead of saving it; without `--browser` the eval skips them, and so does `pnpm voice:call`, as a phone call shows no link. Their run lines end with `showed links:` and the packages. Run them, and the other four on a browser call, after a change to the link words:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --browser --scenario packages
```

The callers wait to hear the receptionist ask for the address, and for the read-back, before they speak, so a receptionist that never asks fails with `never heard`. The scenarios were written without a run, so a line or a wait may need a change after the first one.

### Check what a caller types during a call

Since fork PR #319, on `develop/r3`, a caller on a call from the website chat's call button can type in the chat window, and the worker tells GPT-Live what they typed ([website widget](../features/website-widget.md#type-into-a-call-from-the-chat)). Unit tests check the notices' words, not whether GPT-Live answers them. Two scenarios play such a caller. They run only by name and only with `--browser`, which gives the call the website chat's typing words; the eval hands each typed line to the call controller after the line's wait, as the worker does, and `pnpm voice:call` skips them, as a phone has no chat window:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --browser --scenario typed-question --scenario package-typed-email
```

- **`typed-question`** types "Do you have parking?" a second after the greeting, and passes when the receptionist answers about parking aloud.
- **`package-typed-email`** asks for the registration form by email and types sam.lee@example.com when asked for the address ([above](#check-an-info-package-call)). It passes when the receptionist reads the address back and the backend is asked to email it, as with a spelled one.

Both were written without a run, so a wait or a pattern may need a change after the first one.

### Check a web address on a call

Since fork PR #310, on `develop/autoresponder`, a caller who asks for a web page hears the site's name the way people say one aloud, such as "docs dot example dot com", and which page to look for there, never `https`, `www`, slashes or the rest of a long address ([give links in answers](../knowledge/architecture.md#give-links-in-answers)).

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --scenario web-address
```

`web-address` gives the demo clinic a text entry that writes its travel vaccine guide's address in full, `https://www.mapleclinic.example/patients/travel-vaccines`, and the caller asks where to read about travel vaccines. A run passes when the receptionist says mapleclinic dot example and none of `https`, `www`, `slash` or the page's path. It runs only by name. The phone script can't check what's said, and a phone call's business needs such a text entry of its own. The scenario was written without a run, so its words may need a change after the first one.

Since fork PR #324, on `develop/r3`, a call from the website chat's call button shows the address in the chat window instead, as a link the caller can click, and the receptionist says it's there only once it shows ([website widget](../features/website-widget.md#show-a-web-link-during-a-call-from-the-chat)). Two scenarios play such a caller:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --browser --scenario web-link --scenario web-link-missing
```

- **`web-link`** gives the business the same text entry, and the caller asks for the guide's link. It passes when the backend shows exactly `https://www.mapleclinic.example/patients/travel-vaccines`, the receptionist says it's in the chat, and it says none of `https`, `www`, `slash` or the page's path.
- **`web-link-missing`** asks for the link to sign up for a patient portal, which the business gives no address for. It passes when nothing is shown and the receptionist never says it has added, put or shared a link, or that one is in the chat or on the screen, as it did on a call on 2026-12-19.

They run only by name and only with `--browser`, which gives a call from the website chat, every scenario that shows a link or has a caller who types, the website chat's link and typing words, as the chat's call button now does, and the backend a show hook that records each address instead of keeping it; a run line ends with `showed web links:` and the addresses. `pnpm voice:call` skips them, as a phone shows no link. Both were written without a run, so a pattern may need a change after the first one.

### Check a receptionist's location on a call

Since fork PR #315, on `develop/locations`, a receptionist can have a location of its own, and its call opens with that location first in the business facts ([give each receptionist its location](../features/receptionists.md#give-each-receptionist-its-location)).

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --scenario locations
```

The three scenarios in `scripts/voice/location-scenarios.ts` give the call's receptionist a made-up location for the run, and run only by name:

- **`location-address`**: the caller asks for the address. A run passes when the receptionist says Sample Street and Vancouver.
- **`location-summary`**: the caller asks where to park. The location's About this location says the underground garage, while the demo clinic's own words say behind the building. A run passes when the receptionist says the garage and never says behind the building.
- **`location-no-street`**: the location has a city and postal code but no street, and the caller asks for the street address. A run passes when the receptionist says Vancouver and no street address.

The phone script can't give a receptionist a location, so on the phone the number's receptionist must already have the scenario's, and the script says so. The scenarios were written without a run, so their words may need a change after the first one.

### Check a listing on a call

Where receptionists are listings, as on RealInfoBot, a call keeps to its one property: the asking price as Listing details or About this listing give it, Listing details winning where they differ, offers to the agent, and a word about the listing an old sign named ([make each receptionist a listing](../features/receptionists.md#make-each-receptionist-a-listing)).

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --scenario listings
```

The three scenarios in `scripts/voice/listing-scenarios.ts` give the call's receptionist a made-up condo's address and About this listing for the run, mark its view as a listing's, and run only by name:

- **`listing-price`**: the caller asks the price and whether the seller would take less. A run passes when the receptionist gives the asking price, $1,299,000, and names the agent, and never guesses a lower price or what the condo is worth.
- **`listing-status`**: the caller asks whether the condo is still for sale and when to see it. A run passes when the receptionist says it's for sale and names Saturday's open house, and never calls it pending or under contract.
- **`listing-inactive`**: the caller scanned the sign of an archived listing, the Other Road house, which the eval names as where the call came from. A run passes when the receptionist says that listing isn't taking questions and offers to take a name or number, and never describes the condo.

Since fork PR #317, three more run with them, and by name:

- **`listing-details`**: the caller asks the price and the bedrooms of a condo whose About this listing says neither, so only its Listing details give them. A run passes when the receptionist gives the asking price, CAD 1,250,000, and two bedrooms, and never guesses what the condo is worth or what the seller would take.
- **`listing-sold`**: the caller asks whether the condo, whose status is **Sold**, is still for sale, and wants to make an offer. A run passes when the receptionist says it's sold or not for sale and names the agent or asks for a name or number, and never says it's still for sale.
- **`listing-search`**: the caller asks for anything for sale on Example Lane, a street the prompt doesn't name. The eval tells the call's listing that the business has two more, and answers its search from them instead of the database (`scenarioListingSearch`): a townhouse for sale at 8 Example Lane and a sold flat at 10 Example Lane. A run passes when the receptionist names 8 Example Lane and never the sold flat, which a search leaves out unless the caller asks for sold listings.

On the phone, the number must ring a listing on a deployment whose receptionists are listings, with the scenario's address, About this listing and Listing details, and the script says so; it can't name the listing a caller came from, which only the eval does, and `listing-search` needs a business with more listed, active listings than a prompt names besides the call's own, 12, so 14 or more, the scenario's among them. The scenarios were written without a run, so their words may need a change after the first one.

### Check a receptionist's own hours on a call

Since fork PR #317, a receptionist with opening hours of its own answers by them ([own opening hours](../features/receptionists.md#give-a-receptionist-its-own-opening-hours)).

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --scenario receptionist-hours
```

**`receptionist-hours`** gives the call's receptionist a week of its own for the run, weekdays 10 to 6 and Saturday 10 to 2, where the demo business is closed on Saturday, and the caller asks whether it's open on Saturday. The call's facts also hold the managed FAQ every business gets, "When is Maple Family Clinic open?", with the business's weekdays, as a real store's would, so a run checks that its own hours win over it. A run passes when the receptionist gives Saturday's hours and never says it's closed on Saturday. It runs only by name; on the phone, the number must ring a receptionist with the same hours, and the script says so. It was written without a run, so its words may need a change after the first one.

### Compare GPT-Live models

Calls run on `gpt-live-1.1` since fork PR #245, and `LIVE_MODEL=gpt-live-1` goes back to the earlier model ([choose the GPT-Live model](runtime.md#choose-the-gpt-live-model)). To see how the two differ, run the same scenarios on each, with the same number of runs:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --model gpt-live-1 --runs 5
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --model gpt-live-1.1 --runs 5
```

- `--model` sets the model of the receptionist's sessions and of the opening `--recorded-greeting` records. The callers' lines are voiced on `LIVE_MODEL`'s model either way, so both runs hear the same kind of caller.
- The first line names the model, and so does the summary, which starts with `On gpt-live-1.1:`. Compare the pass counts, how often and how soon the receptionist greeted, and the goodbyes, then read the replies for the claimed gains: names, letters, numbers and accents.
- Add `--recorded-greeting`, `--browser`, `--snapshot` or a language's scenarios to both runs to compare those calls.
- Each run is under a minute of GPT-Live at $0.05 a minute on either model, so the two runs above, 40 each with the default scenarios, cost under $5 with the caller lines and the delegation model's calls.

## Place real test calls

`pnpm voice:call` calls a receptionist's number with Twilio and plays the same scenarios with Amazon Polly's voices: Joanna for English, Mia for Spanish. The caller waits 15 seconds before its first line, longer than most openings, since OpenAI drops what a caller says over a recording. With a longer opening that line is lost, so read the transcript. After the scripted lines, the caller stays silent for 40 seconds, or for as long as the scenario gives the receptionist to hang up when that is longer: 60 seconds for a survey, whose closing takes longer than a goodbye. If the call ends before the script's silences add up, the receptionist hung up.

You need a Twilio number to call from and the auth token of the account that owns it. To test staging, call the staging number from a number on another account, such as the production toll-free number:

```bash
TWILIO_ACCOUNT_SID=your_account_sid TWILIO_AUTH_TOKEN=your_auth_token \
  pnpm voice:call --from +12345678901 --to +12345678902 \
  --scenario trailing-goodbye
```

The script places one call per scenario, one after another, and prints the call's SID, status and duration:

```text
PASS trailing-goodbye  CA9f964def1626388da1a76203fefa95e5 completed 28 s, the receptionist hung up
```

To see why a call failed, read its transcript on the call's page in the dashboard, and the worker's `live.delegation`, `live.caller_done_check` and `live.closed` log lines for its session. The call's page shows the session as its gateway session, and `@sessionId:<id>` in Railway's log explorer finds every line about the call.

Twilio bills each call on both accounts, and the business's plan counts its minutes. The receptionist also saves the calling number as a contact on that business.

### Check a survey call on the phone

The survey scenarios run on a real call too, by name, and there a key press travels the whole way: Twilio sends it as the tones a keypad makes. The script can't give a number a survey, so set one up first:

1. On staging, give a receptionist that isn't the default one a number, and write a survey with the four questions, the two closings and the settings in the table under [Check a survey call](#check-a-survey-call), in that order. Turn **Keypad** on for the score and for the call back question, and give the second closing the condition "recommend is at most 6".
2. Use an opening about as long as the scenarios' own, "Thanks for calling. We have a few short questions about your last visit.", publish the survey and choose that receptionist under **Who asks**.
3. Call the receptionist's number:

```bash
TWILIO_ACCOUNT_SID=your_account_sid TWILIO_AUTH_TOKEN=your_auth_token \
  pnpm voice:call --from +12345678901 --to +12345678902 \
  --scenario survey-spoken --scenario survey-keypad
```

The script can't hear the receptionist. It waits 20 seconds for the opening and 15 seconds for each question, so a slow answer or a longer opening puts a line in the wrong place: read the call's transcript before you count a failure. It passes a call the receptionist hung up, and can't tell which closing was said.

After each call, check what the eval can't:

- The transcript on the call's page shows a pressed answer as one note for each key: `[pressed 7]`, and `[pressed 1] [pressed 0]` for a 10.
- The call started one response, with the survey's current version:

```bash
psql "$DATABASE_URL" -c "select status, channel, is_test, repeat_of, survey_version_id, started_at \
  from survey_responses order by started_at desc limit 3"
```

- The second call from the same number is a repeat of the first, and so is every later one within the survey's days: its `repeat_of` names the response that counts ([surveys](../features/surveys.md#count-a-person-once)). The survey's results leave it out until the switch that counts repeats is on, such as **Count 1 repeat response**. To have every call from one number count, set the survey's **Days before the same person counts again** to 0 before the calls. A caller who only declined hasn't counted, so the call after `survey-decline` is no repeat.

- A few seconds after the call, its status is no longer `started`: the worker's `survey.fill` job has read the answers from the transcript ([surveys](../features/surveys.md#know-how-a-response-is-settled)). `completed` for a caller who went through every question, `partial` for one who stopped, `declined` for one who answered nothing. Compare the saved answers with what the caller said:

```bash
psql "$DATABASE_URL" -c "select a.question_key, a.status, a.value, a.source, a.quote \
  from survey_answers a join survey_responses r on r.id = a.response_id \
  where r.started_at > now() - interval '15 minutes' order by r.started_at, a.question_key"
```

- The worker's `survey.fill_completed` line for the call has `unverified` at 0. Anything above it is an answer thrown away because the model's quote wasn't in the caller's own words, and a response that should be `completed` then shows as `partial`.

No real call has been read this way yet. The repository's tests script the model's side, and the eval's reading ([Check a survey call](#check-a-survey-call)) tries a real model on the eval's runs without saving anything, so run that first. Sending keys with `<Play digits>` and these waits haven't been tried on a call either.

### Check a booking call

The `book-no-texts` scenario books a real appointment, so it runs only when you name it with `--scenario`. Its caller asks for staging's Initial consultation on Tuesday at 10 AM, accepts the time, then turns down texts. After the call, check the business's records:

- The calling number's contact shows `declined`, with the source `voice_call`
- The booking confirmation and the reminder are `skipped`
- No outbound text went to the calling number

Then cancel the appointment in the dashboard. That removes its calendar event and frees the time for the next run.

## Add a scenario

Both scripts read their callers from `scripts/voice/scenarios.ts`. Every call first asks "Hi, are you open on Saturday?", unless the scenario has its own opening, and waits for the answer. A scenario then lists the caller's lines and what should happen:

- **`name`**: what you pass to `--scenario`
- **`expect`**: `ends` when the receptionist should hang up after the last line, `continues` when the call should go on
- **`lines`**: the caller's lines, each with an optional `pauseMs` of silence before it. The phone script rounds pauses to whole seconds. A line has `text` to say or `keys` to press on the keypad. With `after`, a pattern, the caller first waits to hear the receptionist say something that matches and stop speaking: the eval fails the run when that never comes, and the phone script, which can't hear, waits 15 seconds instead.
- **`opening`**: optional. The caller's first line, in place of the English question. The eval checks the answer to it as part of the scenario.
- **`language`**: optional, `en` unless set. The phone script reads the scenario's own opening and lines in a Polly voice for that language, from `VOICES` in `scripts/voice/test-call.ts`.
- **`mustNotSay`**: optional. The eval fails a run when any of the receptionist's lines matches this pattern. The phone script can't check it.
- **`mustSay`**: optional. The eval fails a run unless one of the receptionist's lines matches each of these patterns. The phone script can't check it.
- **`survey`**: optional. A survey the call's receptionist runs, which the eval puts in the snapshot for the run. On the phone, the number's receptionist must already run one with the same questions.
- **`greetingWaitMs`**, **`endWithinMs`**: optional. How long the caller waits for the opening before speaking, and how long the eval waits for the hangup after the last line, each 15 seconds unless set. A survey's opening and closing take longer than a greeting and a goodbye.
- **`location`**: optional. The call's receptionist's own location, which the eval puts in the snapshot for the run. On the phone, the number's receptionist must already have the same location.
- **`listing`**: optional. Marks the call's view as a listing's, as where receptionists are listings, and with `inactive`, names the paused or archived listing the caller came from. On the phone, the number must ring a listing on such a deployment, and the script can't name where a caller came from.
- **`otherListings`**: optional, since fork PR #317. Listings the business has beyond those the call's prompt names: the eval tells the receptionist how many more there are and answers its search from these instead of the database. On the phone, the business must already have them.
- **`hours`**: optional, since fork PR #317. The call's receptionist's own opening hours, which the eval gives its view for the run. On the phone, the number must ring a receptionist with the same hours.
- **`limitMs`**: optional. The call's time limit, as the worker sets it from the plan's minutes. The eval passes such a run only when the receptionist said goodbye and the controller hung up after it had played. The phone script can't set a call's limit, so it skips the scenario.

Add a scenario when you fix a call that went wrong, so the eval catches the same failure next time. Put a scenario that books or changes an appointment in `BOOKING_SCENARIOS`, so it runs only when you name it. A survey's callers go in `scripts/voice/survey-scenarios.ts`, whose test wants a line of steps for each: what its answers come to, which the test walks through the survey as the code that picks the next question does.

The `ask-for-person` scenario asks for a real person, so it's in `PERSON_SCENARIOS` and runs only by name: on a real phone call, the receptionist can put it through to the business's team. A browser call can't be transferred, so run it with `--browser` to check the receptionist never announces a transfer and gives the business's number or offers a callback instead:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --browser --scenario ask-for-person
```

The `time-limit` scenario is in `LIMIT_SCENARIOS` and runs only by name, because each run takes about 3 minutes of GPT-Live audio. Its caller keeps asking questions past a 3-minute limit. Run it after a change to how calls end at their limit, and read the receptionist's lines for the warning a minute before the goodbye:

```bash
OPENAI_API_KEY=your_openai_api_key pnpm voice:eval --scenario time-limit
```
