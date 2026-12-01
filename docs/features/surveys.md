# Run a survey through a receptionist

A survey is a short list of questions a receptionist asks on a call or in a chat. Each answer is checked against its question's type, so a business can count the answers, chart them and group the people who gave them. The feature is being built in steps on the branch `develop/survey`, cut from `develop/r3` at `ef81f23` and kept apart from it: nothing merges into another branch until the whole feature is tested, as the maintainer chose ([decisions](../project/decisions.md)). This page describes what the branch holds and grows with each step.

**So far:** the rules for questions and answers, the tables, saving and publishing a survey, in the dashboard the **Surveys** page and a survey's editor with their routes, and a running survey in the business's snapshot, where its receptionist's conversations will read it. No conversation runs a survey yet: a receptionist chosen for one answers as it would without it, except that its calls always say the AI and recording notice, and no response is saved. [What is still to build](#know-what-is-still-to-build) lists the rest. Checked against the code on `develop/survey` at `b2cebd6`.

## Know what a survey is

- **A draft and its versions.** A survey keeps the draft its owner edits. **Publishing** freezes the draft as version 1, then 2, 3 and so on. Conversations run the current version, never the draft, so editing a running survey changes nothing until it is published again, and every response will know the exact questions it answered. A version never changes after it is saved.
- **Four statuses:** `draft` until its first publication, which starts it; `active` while it runs; `paused`, when its receptionists answer as they would without it; and `archived`. Publishing a paused survey leaves it paused. The database refuses a running or paused survey without a version (`surveys_running_has_version`).
- **Its receptionists.** A survey runs for the receptionists it is given (`survey_placements`): their conversations are the survey. A receptionist runs one survey at most, and the default receptionist none, since it answers the business's own calls and those of every paused receptionist. A paused receptionist can be given a survey, which runs once it resumes. One that is archived, or made the default one, after it was chosen is left off the survey's list, and is back on it if it is restored or stops being the default. The table's `mode` is `conversation` today; `end_of_call`, an offer at the end of an ordinary call, is kept for a later step.
- **Archived, not deleted.** A published survey is archived: it stops running, its receptionists are free for another survey, and its versions stay, as its responses will. Restoring brings it back paused, without receptionists. Only a survey that was never published can be deleted.
- **The repeat window:** `repeat_days`, 30 unless changed and up to 365, is how long the same phone or browser will count as the same respondent. 0 counts every response.
- **Limits:** 50 surveys for a business, archived ones aside (`MAX_SURVEYS_PER_BUSINESS`); 20 questions, 10 choices to a question, 5 closings that depend on an answer, and 15 minutes at most (`packages/shared/src/surveys/definition.ts`).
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
- **Save and Publish.** **Save** sends one request with only what changed. The draft waits for **Publish**, while the name, the receptionists and the repeat window apply as soon as they are saved, as their card says. **Publish** saves first, then publishes the revision it saved. On a survey that already has a version it reads **Publish changes**, and is offered only while the draft differs from that version.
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
| `publishSurveyInTransaction` | Saves the draft as the next version and makes it current; the first publication starts the survey | `survey_incomplete` (422), `survey_draft_conflict` (409), `survey_archived` (409) |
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
- **Nothing reads `survey` yet.** Calls and chats use the view as they did, apart from the notice.

## Know how it is tested

- **The rules:** `packages/shared/src/surveys/*.test.ts`, one file beside each module: definitions and what keeps one from being published, answers and the keypad, which question comes next, the editor's changes to a definition, cohorts and figures.
- **Saving:** `packages/domain/src/server/surveys/surveys.integration.test.ts` runs every function against PostgreSQL under row-level security, as the dashboard's role and the worker's, and checks that one business's team can't reach another's surveys; `surveyInput.test.ts` covers the bodies a route accepts.
- **The snapshot:** the same integration file builds the snapshot as the worker does and checks which survey each receptionist gets: the published version and never the draft, none while the survey is a draft, paused or archived, and none for a receptionist that is archived, paused or the default one. `packages/domain/src/snapshot.test.ts` covers the view, and `packages/contracts/src/snapshot.test.ts` that a survey comes through the schema whole.
- **The routes:** `apps/admin/app/api/surveys/route.test.ts` and `[surveyId]/route.test.ts`: who may call each, what each refuses, and what reaches the saving code.
- **The pages:** `page.test.tsx` beside each page, and `page.questions.test.tsx` beside the editor's, render the real screens against a stand-in for the routes that keeps surveys as the server does (`apps/admin/src/components/surveys/survey-testing.ts`). The tests beside the components cover the request a save sends, the sentences for each issue and each refusal, and the question before leaving.
- **In a browser:** `apps/admin/e2e/surveys.e2e.ts` signs up an owner who writes a survey, saves it, publishes it for a receptionist of its own, renames a published question, then pauses, archives, restores and deletes, and reads the database after each step. It is in the list `scripts/e2e-local.sh` runs.
- **The words:** the locale checks hold the four `surveys.json` files to the same keys, `help-content.test.ts` wants a help page for each screen, and `scripts/help-kb.test.ts` wants the brands' screen guides in step with the help pages.

## Know what is still to build

Each step lands on `develop/survey` as its own tested commits:

1. Running a survey on a call. The survey is in the receptionist's snapshot; still to build are what the call says (the opening, the notice and the questions, in the voice model's instructions), keypad answers, and a response row for each conversation.
2. QR codes, the website widget and chat as ways in.
3. Typed answers after each conversation: a worker job reads the whole transcript, and the code checks every quote and type.
4. The results page with its charts, and CSV export.
5. Rule cohorts on the page, team alerts and webhooks.
6. A first draft of a survey written by AI from a description.
7. The v1 API and CLI, retention of responses, and a last check of the help pages against real calls.

Until step 1, the help pages for the two screens describe how a survey runs as it is designed, not as anything runs today. Nothing here has been tried on a real call yet: the branch is checked by tests only.
