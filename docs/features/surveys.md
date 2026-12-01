# Run a survey through a receptionist

A survey is a short list of questions a receptionist asks on a call or in a chat. Each answer is checked against its question's type, so a business can count the answers, chart them and group the people who gave them. The feature is being built in steps on the branch `develop/survey`, cut from `develop/r3` at `ef81f23` and kept apart from it: nothing merges into another branch until the whole feature is tested, as the maintainer chose ([decisions](../project/decisions.md)). This page describes what the branch holds and grows with each step.

**So far:** the rules for questions and answers, the tables, and saving and publishing a survey. No screen, route or conversation uses them yet, so a deployment built from this branch behaves as `develop/r3` does. [What is still to build](#know-what-is-still-to-build) lists the rest. Checked against the code of the commit that adds this page, on `develop/survey` after `ef81f23`.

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

`packages/domain/src/server/surveys/` holds the functions the dashboard and the API will call inside a business transaction. Callers authorize: reading is for anyone on the team, every change for owners and admins.

| Function | What it does | Refuses with |
| --- | --- | --- |
| `listSurveysInTransaction` | The surveys in use, newest first, or the 200 archived most recently, without their drafts |  |
| `getSurveyInTransaction` | One survey with its draft and what the draft still lacks (`draftIssues`) |  |
| `createSurveyInTransaction` | Adds a draft, empty or from a first draft | `survey_limit` (409) at 50 |
| `updateSurveyInTransaction` | Changes the name, the repeat window, the draft or the receptionists | `survey_draft_conflict` (409), `survey_archived` (409), `receptionist_not_found` (404), `default_receptionist` (409), `receptionist_has_survey` (409) |
| `publishSurveyInTransaction` | Saves the draft as the next version and makes it current; the first publication starts the survey | `survey_incomplete` (422), `survey_draft_conflict` (409), `survey_archived` (409) |
| `setSurveyStatusInTransaction` | Pauses or resumes | `survey_not_published` (409), `survey_archived` (409) |
| `archiveSurveyInTransaction`, `restoreSurveyInTransaction` | Archives, freeing the receptionists; restores paused, or as a draft when never published | `survey_limit` (409) on restore |
| `deleteSurveyInTransaction` | Deletes a survey that was never published | `survey_published` (409) |

- **Two people editing:** each saved edit raises `draft_revision`. An edit and a publication name the revision they read, and are refused when someone saved another meanwhile, so nobody overwrites or publishes words they haven't seen.
- **Publishing a draft that is what already runs** makes no new version.
- **The audit log** gets `survey.created`, `survey.updated` (a new name or repeat window, with the values before and after), `survey.published`, `survey.paused`, `survey.resumed`, `survey.archived`, `survey.restored`, `survey.receptionists_changed` and `survey.deleted`. Saving a draft writes none.
- **Conversations will read a receptionist's survey from the business's snapshot,** so a change to what runs queues the existing `snapshot.refresh` job: a publication of a running survey, a pause, a resume, an archive, and new receptionists on a running survey. Saving a draft queues nothing.

## Know what is still to build

Each step lands on `develop/survey` as its own tested commits:

1. The **Surveys** page and editor, their routes, and a first draft written by AI from a description.
2. Running a survey on a call: the survey in the receptionist's snapshot and instructions, keypad answers, and a response row for each conversation.
3. QR codes, the website widget and chat as ways in.
4. Typed answers after each conversation: a worker job reads the whole transcript, and the code checks every quote and type.
5. The results page with its charts, and CSV export.
6. Rule cohorts on the page, team alerts and webhooks.
7. The v1 API and CLI, retention of responses, and the help pages.

Nothing here has been tried on a real call yet: the branch is checked by tests only.
