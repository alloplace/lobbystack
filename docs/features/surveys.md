# Run a survey through a receptionist

A survey is a short list of questions a receptionist asks on a call or in a chat. Each answer is checked against its question's type, so a business can count the answers, chart them and group the people who gave them. The feature is being built in steps on the branch `develop/survey`, cut from `develop/r3` at `ef81f23` and kept apart from it: nothing merges into another branch until the whole feature is tested, as the maintainer chose ([decisions](../project/decisions.md)). This page describes what the branch holds and grows with each step.

**So far:** the rules for questions and answers, the tables, saving and publishing a survey, in the dashboard the **Surveys** page and a survey's editor with their routes, a running survey in the business's snapshot, and [what a call says](#know-what-a-call-that-runs-a-survey-says) when its receptionist runs one: the call opens with the survey's opening, both models are told to run the survey, and a phone caller can press an answer on the keypad. No response is saved yet, and a website chat still answers as it would without the survey. None of it has been tried on a real call. [What is still to build](#know-what-is-still-to-build) lists the rest. Checked against the code on `develop/survey` at `2fdcdb7`.

## Know what a survey is

- **A draft and its versions.** A survey keeps the draft its owner edits. **Publishing** freezes the draft as version 1, then 2, 3 and so on. Conversations run the current version, never the draft, so editing a running survey changes nothing until it is published again, and every response will know the exact questions it answered. A version never changes after it is saved.
- **Four statuses:** `draft` until its first publication, which starts it; `active` while it runs; `paused`, when its receptionists answer as they would without it; and `archived`. Publishing a paused survey leaves it paused. The database refuses a running or paused survey without a version (`surveys_running_has_version`).
- **Its receptionists.** A survey runs for the receptionists it is given (`survey_placements`): their conversations are the survey. A receptionist runs one survey at most, and the default receptionist none, since it answers the business's own calls and those of every paused receptionist. A paused receptionist can be given a survey, which runs once it resumes. One that is archived, or made the default one, after it was chosen is left off the survey's list, and is back on it if it is restored or stops being the default. The table's `mode` is `conversation` today; `end_of_call`, an offer at the end of an ordinary call, is kept for a later step.
- **Archived, not deleted.** A published survey is archived: it stops running, its receptionists are free for another survey, and its versions stay, as its responses will. Restoring brings it back paused, without receptionists. Only a survey that was never published can be deleted.
- **The repeat window:** `repeat_days`, 30 unless changed and up to 365, is how long the same phone or browser will count as the same respondent. 0 counts every response.
- **Limits:** 50 surveys for a business, archived ones aside (`MAX_SURVEYS_PER_BUSINESS`); 20 questions, 10 choices to a question, 5 closings that depend on an answer, and 15 minutes at most (`packages/shared/src/surveys/definition.ts`). What a call's voice model is given to run the survey may take 7,500 estimated tokens ([room in the instructions](#know-what-a-call-that-runs-a-survey-says)), which no survey in English reaches.
- **A form later.** `surveys.kind` is `survey` today. `form`, which collects details instead of opinions, is kept for [intake forms](../roadmap/intake-forms.md) on the same engine.

## Know what a survey says and asks

A definition (`SurveyDefinition`) holds what the receptionist says first (`opening`), one line on what the survey is for (`purpose`), who reads the answers (`audience`), about how many minutes it takes (`maxMinutes`), the questions, what it says last (`closing`), and up to five closings for respondents whose answers meet a condition, such as an apology after a low score.

| Type | The answer saved | A condition can compare it |
| --- | --- | --- |
| `text` | The respondent's words, up to 2,000 characters | Only whether it was answered |
| `number` | A number, within `min` and `max` when the question sets them | Equal, not equal, at least, at most |
| `yes_no` | True or false | Equal, not equal |
| `single_choice` | One choice's key | Equal, not equal |
| `multiple_choice` | Several choices' keys, in the question's order | Includes, excludes |
| `rating` | A whole number from 1 to 5 | Equal, not equal, at least, at most |
| `nps` | A whole number from 0 to 10 | Equal, not equal, at least, at most |
| `date` | A calendar date as `YYYY-MM-DD` | At least, at most, within a number of days |

- **Each question** has a key, a short label for charts and exports, and its wording (`ask`). Keys are lower-case letters, digits and underscores; exports, conditions and cohort rules name a question by its key.
- **Options:** `required` (asked once more when the answer is unclear; no question forces an answer), `choices` with other words people use for each (`synonyms`), `rotateChoices` for choices with no natural order, `lowLabel` and `highLabel` for the ends of a scale, `keypad` when a phone caller may press the answer, `sensitive` when the receptionist must never read the answer back, and `onlyIf`, a condition on an earlier question.
- **Consent to follow up** is a yes or no question with the role `follow_up_consent`, one per survey at most. Without a yes, a response counts only in the totals.
- **A draft is saved whatever it still lacks.** `validateSurveyDefinition` lists what keeps it from being published, each with a path such as `questions.2.choices.0.label` and a code, and publishing refuses a draft with any.

## Write a survey in the dashboard

**Surveys** sits in the sidebar's **Agent** group, right below **Rules**, at `/agent/surveys`, and a survey's name opens its editor at `/agent/surveys/{surveyId}`. Everyone on the team reads both; owners and admins change them. The help center has a page for each screen, `surveys` and `survey-editor`, which name every field with its limit ([help pages](help-pages.md)).

- **The list** shows the surveys in use or, under **Show**, the archived ones, each with its name and number of questions, what it is doing, who asks it, and the version conversations get with the day it was published. What a survey is doing is one of **Draft**, **Running**, **No receptionist** (published, with nobody chosen to ask it), **Paused** and **Archived**. **New survey** takes a name and opens the editor on the new draft. A row's menu opens a survey, pauses, resumes or restores it, and after a confirmation archives it or deletes one that was never published.
- **The editor** shows the draft in cards, top to bottom as a conversation meets it: **About the survey**, **Opening and closing**, **Questions**, **Closings by answer** and **Who asks**. A question is added by its type of answer, moved with arrows and removed, and its card shows only the settings its type takes.
- **Save and Publish.** **Save** sends one request with only what changed. The draft waits for **Publish**, while the name, the receptionists and the repeat window apply as soon as they are saved, as their card says. **Publish** saves first, then publishes the revision it saved. On a survey that already has a version it reads **Publish changes**, and is offered only while the draft differs from that version. A survey too long for a call isn't published: the draft stays, and a message says to shorten its questions and choices or remove some.
- **The opening's hint** says that the receptionist goes on to say that it is an AI and that the conversation is recorded, and asks whether to start, so the owner's own words shouldn't end with a question.
- **What the draft still needs** is listed above the cards, from the checks the server runs before it publishes (`validateSurveyDefinition`), run in the browser as the draft is typed. A field that is only empty says nothing until its owner asks to publish; one that holds something wrong, such as text past its limit, says so at once.
- **Keys are never typed.** A question's key is made from its short name and follows it until a published version asks the question. From then on the key stays, whatever the name becomes, so responses, exports and rules keep naming the same answers, and a key that the published version uses is never given to a new question. A choice's key works the same way within its question (`packages/shared/src/surveys/editing.ts`).
- **Another type of answer** keeps a question's key, short name, wording and condition, and drops what the new type has no use for, such as its choices. A condition that compared its answer stays as it is, and the list above the cards names it until it fits again.
- **Who asks** offers only the receptionists that are free: never the default one, and one that asks another survey is named with that survey instead. **Add a receptionist** opens the **AI agents** page (`/agent/receptionists`) with its form for a new one.
- **Two people editing:** the second one's save or publication is refused (`survey_draft_conflict`). The editor says so and offers **Reload**, which reads the survey again and drops what wasn't saved there.
- **Leaving with unsaved changes:** the browser asks before a reload or a closed tab, and the editor's own links, back to the list and **Add a receptionist**, ask in the dashboard's dialog (`survey-leave-guard.tsx`). The sidebar's links don't ask, as on the dashboard's other screens.
- **Read-only:** schedulers and viewers see the same cards with every control off, and so does everyone on an archived survey until it is restored.
- **Languages:** the pages' own words are in the four interface languages (`apps/admin/public/locales/{lng}/surveys.json`). What a survey says and asks is in the language its owner writes it in.

| Method | Path | What it does | Who |
| --- | --- | --- | --- |
| GET | `/api/surveys` | The surveys in use, or with `view=archived` the archived ones, without their drafts | Any member |
| POST | `/api/surveys` | Adds a draft from a name | Owners and admins |
| GET | `/api/surveys/{surveyId}` | One survey with its draft, what the draft still lacks and what is published | Any member |
| PATCH | `/api/surveys/{surveyId}` | Saves the name, the repeat window, the draft or the receptionists | Owners and admins |
| POST | `/api/surveys/{surveyId}` | Publishes, pauses, resumes, archives or restores (`action`) | Owners and admins |
| DELETE | `/api/surveys/{surveyId}` | Deletes a survey that was never published | Owners and admins |

Each route checks the person's place on the business's team (`withOperatorTransaction`) and calls one function of [the saving code](#know-what-saving-does) inside that transaction; a refusal comes back with that function's code and status. The [route catalog](../reference/routes.md#surveys) has every body, answer and refusal.

## Know how an answer is checked

`surveyAnswerValue` (`packages/shared/src/surveys/answers.ts`) turns what a model or a chat tool proposes into a value of the question's type, or nothing. Nothing is rounded or guessed: 7.5 is not a score, and an unknown choice is no choice. A choice is named by its key, its label or one of its synonyms, whatever the capitals; one unknown choice among several spoils the whole answer, since saving the rest would hide what the respondent said.

- **What became of a question** in one response: `answered`, `unclear` (the respondent said something that doesn't fit), `declined`, or `not_asked`.
- **Where an answer came from:** `voice`, `keypad`, `chat`, or `edit` when the team corrects it.
- **The keypad** (`surveyKeypadValue`): a score or a number as typed, 1 for yes and 2 for no, or the choice in that place on the list, for up to nine choices. A number typed with a leading zero is refused.

## Know which question comes next

The code decides, from the answers so far, never the model (`packages/shared/src/surveys/flow.ts`). The next question is the first one, in the survey's order, that applies and has nothing recorded yet; a question with `onlyIf` applies when its condition holds. Only an answered question can meet a comparison, so one that was declined, unclear or never asked fails every comparison and meets only `not_answered`. The closing is the first one whose condition holds, or the survey's own.

## Know how responses will be grouped and counted

Written and tested, and used by nothing yet:

- **Rule cohorts** (`cohorts.ts`): a cohort is up to five conditions on answers, joined by "all" or "any", such as "0 to 6 on the recommend question". The same answers always land in the same cohorts, and each membership records the comparison that put it there, such as `recommend ≤ 6`. A survey may have 20.
- **Figures** (`stats.ts`): the Net Promoter Score and the average of a rating or a number, each with its margin of error, and whether a score differs between two periods by more than samples of that size do by chance. A group under 30 responses (`SURVEY_SMALL_GROUP`) shows its count and nothing computed from it.

## Know where a survey is stored

Migration `0160_surveys.sql` adds three tables, each with forced row-level security on `business_id`, the dashboard's and the worker's roles reading and writing, and the read-only role reading. `pnpm --filter @lobbystack/db db:verify-rls` checks the grants (`packages/db/src/survey-grants.ts`).

| Table | What a row is | What the database keeps true |
| --- | --- | --- |
| `surveys` | A survey: its name, kind, status, draft, the draft's revision, its current version and its repeat window | A running or paused survey has a version; an archived one has its date; its current version is one of its own (`surveys_current_version_fk`) |
| `survey_versions` | One publication: the definition, frozen, with who published it | A version belongs to a survey of the same business; numbers don't repeat within a survey |
| `survey_placements` | A receptionist that runs a survey | Both belong to the same business; one row for each receptionist (`survey_placements_receptionist_unique`) |

Deleting a business takes all three with it. Their Drizzle tables are in `packages/db/src/schema/surveys.ts`, which `schema/index.ts` reads through `schema/featureTables.ts`.

## Know what saving does

`packages/domain/src/server/surveys/` holds the functions the dashboard's routes call inside a business transaction, and the v1 API will. Callers authorize: reading is for anyone on the team, every change for owners and admins.

| Function | What it does | Refuses with |
| --- | --- | --- |
| `listSurveysInTransaction` | The surveys in use, newest first, or the 200 archived most recently, without their drafts |  |
| `getSurveyInTransaction` | One survey with its draft, what the draft still lacks (`draftIssues`) and the definition conversations get (`published`, nothing before the first publication) |  |
| `createSurveyInTransaction` | Adds a draft, empty or from a first draft | `survey_limit` (409) at 50 |
| `updateSurveyInTransaction` | Changes the name, the repeat window, the draft or the receptionists | `survey_draft_conflict` (409), `survey_archived` (409), `receptionist_not_found` (404), `default_receptionist` (409), `receptionist_has_survey` (409) |
| `publishSurveyInTransaction` | Saves the draft as the next version and makes it current; the first publication starts the survey | `survey_incomplete` (422), `survey_too_long_for_calls` (422), `survey_draft_conflict` (409), `survey_archived` (409) |
| `setSurveyStatusInTransaction` | Pauses or resumes | `survey_not_published` (409), `survey_archived` (409) |
| `archiveSurveyInTransaction`, `restoreSurveyInTransaction` | Archives, freeing the receptionists; restores paused, or as a draft when never published | `survey_limit` (409) on restore |
| `deleteSurveyInTransaction` | Deletes a survey that was never published | `survey_published` (409) |

- **Two people editing:** each saved edit raises `draft_revision`. An edit and a publication name the revision they read, and are refused when someone saved another meanwhile, so nobody overwrites or publishes words they haven't seen.
- **Publishing a draft that is what already runs** makes no new version.
- **The audit log** gets `survey.created`, `survey.updated` (a new name or repeat window, with the values before and after), `survey.published`, `survey.paused`, `survey.resumed`, `survey.archived`, `survey.restored`, `survey.receptionists_changed` and `survey.deleted`. Saving a draft writes none.
- **A change to what runs queues the existing `snapshot.refresh` job,** since conversations read a receptionist's survey from [the business's snapshot](#know-how-a-conversation-finds-its-survey): a publication of a running survey, a pause, a resume, an archive, and new receptionists on a running survey. Saving a draft queues nothing.

## Know how a conversation finds its survey

A call or a chat reads its receptionist's view of the business's snapshot when it starts, and asks the database nothing more about the survey ([receptionists](receptionists.md#know-how-its-built)).

- **In the stored snapshot:** `refreshBusinessSnapshot` keeps each running survey once under `surveys`, as the version conversations ask: the survey's `id`, the version's `versionId` and number, and its `definition`. Each receptionist that runs one names it with `surveyId` (`loadSnapshotSurveys` in `packages/domain/src/server/surveys/surveySnapshot.ts`). A snapshot with no running survey has neither field, so it is what it was before surveys.
- **Which surveys run:** one that is `active`, has a published version and is placed on a receptionist that is neither archived nor the default one. The draft is never read, so an unpublished edit reaches nobody. A paused or archived survey, and one with no receptionist, isn't in the snapshot.
- **In a receptionist's view:** `snapshotForReceptionist` gives the receptionist its survey as `survey`, and nothing of any other survey. The default receptionist's view never has one. A paused receptionist's conversations get the default's view, as before, so they run no survey until it resumes.
- **The notice is always on for a survey.** A view with a survey sets `recordingNotice`, whatever the business chose under **AI settings**: a survey tells every respondent that an AI is asking and that the conversation is recorded and transcribed. The business's own calls keep its choice ([calls](calls.md#tell-callers-theyre-speaking-with-an-ai-and-the-call-is-recorded)).
- **Through the cache and a browser call's check:** `snapshotSchema` (`packages/contracts/src/index.ts`) names the three fields, so neither drops them. It checks that a survey names its version and leaves the definition's shape to `packages/shared/src/surveys/definition.ts`, which checked it when it was published.
- **Calls read `survey`,** for their opening and both models' instructions, as the next section describes. A website chat uses the view as it did, apart from the notice.

## Know what a call that runs a survey says

A phone or browser call of a receptionist that runs a survey is the survey from its first words. The voice model has the questions in its instructions from the start, as a script. Nothing feeds it one question at a time: GPT-Live leaves a command sent in the middle of a call unspoken about half the time ([the voice runtime](../voice/runtime.md#greet-the-caller-before-they-speak)), and a question that never arrives is a silent call. Answers will be typed from the transcript after the call, so nothing during the call records one.

- **The opening** is the survey's `opening`, then the AI and recording notice, then "Shall we start?" in the language the call opens in (`surveyStartQuestions` in `packages/shared/src/surveys/opening.ts`, the 13 languages). `callOpening` builds it, so everything that says a call's opening says this one: the greeting command, the line in the instructions, the worker's fallback and the recording. The receptionist's own greeting isn't said. The question hands the caller the next turn, since the voice model stops and listens after an opening, and it is where someone who doesn't want to take part says so.
- **The opening's recording** is made like any other, in a session that has the business's instructions without the survey's script (`recordGreeting`): with the script, GPT-Live could go on to the first question. An opening that takes more than 30 seconds to say gets no recording, and the voice model says it.
- **The voice model's instructions** (`buildLiveInstructions`) are an ordinary call's with four lines replaced and the script added after the delegation policy. The four are its job (run the survey, answer a question about the business briefly and return to the question it was on, offer no bookings unless asked), how it turns down something off topic (briefly, then on with the survey), when the call goes to the backend to be ended (when the survey is over, in place of "the caller says goodbye or is done"), and what it says once the backend ends the call (the survey's closing, once, or a short thank-you when the caller didn't take part or stopped).
- **The script** (`surveyLiveScript` in `packages/shared/src/surveys/script.ts`) has four parts:
  - what the survey is for, who reads the answers, and how long it takes;
  - how to run it: once the caller agrees, say who reads the answers and how long it takes, then ask question 1; ask one question at a time, in its own words, translated faithfully on a call in another language; acknowledge an answer in a few neutral words without commenting on it; skip a question whose condition doesn't hold; ask a required question once more when the answer doesn't fit; let the caller skip any question or stop; take "no", "nothing else" or "that's all" as an answer, not a goodbye; repeat a number or a date back unless the question says never to;
  - each question on two lines: its number, its condition in words when it has one ("Only if the answer to question 1 was 6 or lower"), and its wording, then what its answer may be, such as "Takes a whole number from 0 to 10", the choices to read out or a number's range, with `Required.` and `Never repeat the answer back.` where the question says so;
  - the closing: the survey's own, or a list of the closings by answer, the first that fits, then "Otherwise" the survey's own.
- **Choices with no natural order** are read from another starting place on each call. The second the call starts turns them, each such question by its own amount, and the order holds for the whole call. A choice keeps the key of its place in the survey whatever the order.
- **Keypad answers** are for a phone call whose survey has a question that offers the keypad (`surveyCallTakesKeypad` in `packages/agent-core/src/surveyCall.ts`). The script then says which keys answer each such question: the score itself, a number followed by the pound key, 1 for yes and 2 for no, or each choice's key, read out with the choice. GPT-Live never hears a key press, so the worker tells it:
  - **Collecting the keys** (`KeypadAnswers` in `packages/agent-core/src/live/keypadAnswers.ts`). A press is the whole answer at once, unless another key could still belong to it on some question of the survey (`surveyKeypadMayContinue`): a 1 may be the start of 10 on a 0 to 10 score, and a number goes on while it stays inside its question's range. Then the answer ends at the pound key, or 3 seconds after the last key. The star key starts it over, and no answer has more than 12 keys. The worker can't tell which question a press answers, so a survey with a 0 to 10 score waits those 3 seconds after any lone 1, and one with a number question after any digits that could still grow into a number it takes, unless the pound key ends them.
  - **Telling GPT-Live.** The worker appends a notice to GPT-Live's instructions (`session.instructions.append`, `surveyKeypadNotice`): "The caller pressed 7 on the keypad. If you just asked a survey question, that is their answer to it: treat it as if they had said it, and go on in the language of the conversation. If you didn't, tell them briefly that you weren't expecting a key press, and go on." GPT-Live, which knows what it asked, takes it from there. Callers press as soon as they hear their choice, often while the others are still being read, so a notice waits until the receptionist has been quiet for a second and its words have played: words already under way would otherwise pass for its answer to the notice. It waits 20 seconds at most, then goes out whatever the receptionist is saying, once. A newer answer replaces one still waiting.
  - **Telling it again.** GPT-Live can leave an appended instruction unspoken ([the voice runtime](../voice/runtime.md#greet-the-caller-before-they-speak)), and a caller who pressed a key and hears nothing has no reason to speak. So when the receptionist hasn't spoken 4.5 seconds after a notice, it goes out again, three times in all. A repeated notice says that it is the same press, to respond to only if it hasn't yet: taken for a new one, it would answer the next question too. A newer answer replaces one still unanswered.
  - **Where it stops.** Nothing is told while the call is ending, being transferred or waiting to hang up, and a call tells at most 60 answers, since each notice stays in GPT-Live's context and a survey has 20 questions at most.
  - **The transcript** keeps each press as `[pressed 7]`, as on any call, and the backend agent is told that such a press answers the question before it, so a survey whose last answer was pressed still ends.
  - **Spoken answers only** in a browser, which has no keypad, and for a business whose appointment changes need a PIN typed on the keypad: its calls keep every key out of the transcript, since any of them may be the PIN ([the voice runtime](../voice/runtime.md#keypad-pins)).
- **How the call ends.** Only the backend agent can hang up. Allowed to say goodbye first, GPT-Live handed an ordinary call over in only 7 of 12 test runs, and in 24 of 24 when the goodbye came after the backend's result ([the voice runtime](../voice/runtime.md#what-the-worker-does-during-a-call)). So the voice model hands the call over first and says the closing once the result says the call is ending. The backend agent is told what the survey is and its questions (`surveyBackendNote`, in its instructions on phone and browser calls). It ends the call when every question that applies has been answered or skipped, or the caller doesn't want to take part, wants to stop or says goodbye. Handed the call in the middle, as after "nothing else" to an open question, it answers that the survey isn't over, and the voice model asks the next question. It still looks up what a caller asks about the business, and books or takes a message, as on any call.
- **The hangup waits for the closing.** On any call the worker hangs up 2 seconds after GPT-Live's last words have played, and 20 seconds after the hand-over at most, even if it is still talking. A goodbye never needs that long, and a closing of 300 characters can. So a survey call may wait for as long as its longest closing takes to say slowly (`surveyLastWordsMs`): 8 seconds for it to start, a tenth of a second a letter, three tenths for a character of Chinese, Japanese or Korean, 90 seconds at most, and never less than the 20 seconds of any call. A closing of 300 letters gets 38 seconds. The call still ends 2 seconds after the closing has played: the longer wait only keeps a long one from being cut.
- **Room in the instructions.** GPT-Live's instructions hold 16,384 tokens, and the script has to be whole. A script of up to 2,000 estimated tokens leaves everything else as it is; a survey of four questions takes about 1,000. A longer one takes its room from the answers the business wrote for common questions, which the backend can still look up. Publishing refuses a survey whose script would take more than 7,500 (`SURVEY_SCRIPT_MAX_TOKENS` in `packages/domain/src/server/surveys/surveyCallLength.ts`). The heaviest business's own instructions take about 7,300 beside it, so a call's stay under 15,000. The longest survey the field limits allow in English takes about 6,900, so only a very long one in a script that costs more tokens a letter, such as Japanese or Russian, is refused. The count is the repository's estimate (`countKnowledgeTokens`), which never ran under the real count in its own measurements.
- **A business that fills its own instructions in such a script** can come near GPT-Live's limit without any survey, since the prompt's other parts are limited each on its own and partly by characters. That was so before surveys, and a survey's script adds to it.
- **Not tried on a real call.** These are tests of the text the models are given, not of what GPT-Live does with it. `pnpm voice:eval` and `pnpm voice:call` ([testing voice](../voice/testing.md)) need an OpenAI key and a staging number, so they are the maintainer's step before anything merges, as the repository's guidelines ask after any change to GPT-Live's instructions.

## Know how it is tested

- **The rules:** `packages/shared/src/surveys/*.test.ts`, one file beside each module: definitions and what keeps one from being published, answers and the keypad, which question comes next, the editor's changes to a definition, cohorts and figures.
- **Saving:** `packages/domain/src/server/surveys/surveys.integration.test.ts` runs every function against PostgreSQL under row-level security, as the dashboard's role and the worker's, and checks that one business's team can't reach another's surveys; `surveyInput.test.ts` covers the bodies a route accepts.
- **The snapshot:** the same integration file builds the snapshot as the worker does and checks which survey each receptionist gets: the published version and never the draft, none while the survey is a draft, paused or archived, and none for a receptionist that is archived, paused or the default one. `packages/domain/src/snapshot.test.ts` covers the view, and `packages/contracts/src/snapshot.test.ts` that a survey comes through the schema whole.
- **What a call says:** `packages/shared/src/surveys/script.test.ts` checks the script line by line for a survey with every type of question, each condition in words, the reading order and the closings, and `callTranscripts.test.ts` the opening in every language. `packages/agent-core/src/surveyInstructions.test.ts` compares a survey call's instructions with the same call's without the survey, paragraph by paragraph, so the two differ only where this page says, for the voice model and for the backend agent; it also checks the room a long script takes and that calls with no survey are told nothing of one. `live/session.test.ts` and `live/greetingRecorder.test.ts` cover the opening in the session's history and its recording, and the admin's `live-greeting.test.ts` that the recording looked up is the survey opening's.
- **Keypad answers:** `answers.test.ts` covers which keys may go on to a longer answer, and `packages/agent-core/src/live/keypadAnswers.test.ts` how keys become an answer, that a notice waits for the receptionist to stop speaking, and when GPT-Live is told again, on a faked clock. `surveyCall.test.ts` covers which calls take the keypad, the time a closing gets and what the call controller is given. The call controller's tests (`live/callController.test.ts`) press keys on a faked session: what GPT-Live is sent, that a key pressed while the receptionist speaks is held until it stops, that a PIN check keeps its keys, that nothing is told on an ending or transferred call, and that the hangup waits the longer time and no longer. The worker's `liveCalls.test.ts` checks that a survey call's controller gets these, and an ordinary call's nothing more than before.
- **The limit on length:** `surveyCallLength.test.ts` measures the longest survey in English, which fits, and the same in Japanese and in Russian, which don't; the integration file checks that publishing refuses one that doesn't and keeps its draft. The agent core's test builds the heaviest business's instructions with a survey right at the limit, so a change that makes either side longer has to look at the other.
- **The routes:** `apps/admin/app/api/surveys/route.test.ts` and `[surveyId]/route.test.ts`: who may call each, what each refuses, and what reaches the saving code.
- **The pages:** `page.test.tsx` beside each page, and `page.questions.test.tsx` beside the editor's, render the real screens against a stand-in for the routes that keeps surveys as the server does (`apps/admin/src/components/surveys/survey-testing.ts`). The tests beside the components cover the request a save sends, the sentences for each issue and each refusal, and the question before leaving.
- **In a browser:** `apps/admin/e2e/surveys.e2e.ts` signs up an owner who writes a survey, saves it, publishes it for a receptionist of its own, renames a published question, then pauses, archives, restores and deletes, and reads the database after each step. It is in the list `scripts/e2e-local.sh` runs.
- **The words:** the locale checks hold the four `surveys.json` files to the same keys, `help-content.test.ts` wants a help page for each screen, and `scripts/help-kb.test.ts` wants the brands' screen guides in step with the help pages.

## Know what is still to build

Each step lands on `develop/survey` as its own tested commits:

1. Running a survey on a call. The survey is in the receptionist's snapshot, the call says it, and a phone caller can press an answer. Still to build: a response row for each conversation, and a survey scenario for `pnpm voice:eval`.
2. QR codes, the website widget and chat as ways in.
3. Typed answers after each conversation: a worker job reads the whole transcript, and the code checks every quote and type.
4. The results page with its charts, and CSV export.
5. Rule cohorts on the page, team alerts and webhooks.
6. A first draft of a survey written by AI from a description.
7. The v1 API and CLI, retention of responses, and a last check of the help pages against real calls.

The help pages for the two screens describe a survey on a call as it is built: the opening that ends by asking whether to start, the keys a caller can press, spoken answers only for a business that takes PINs on the keypad, and the survey too long for a call. They also say that a receptionist's chats become the survey, which comes with step 2. After a change to either page, `pnpm help:kb` rewrites the brands' screen guides in `devops/kb/`. Nothing here has been tried on a real call yet: the branch is checked by tests only.
