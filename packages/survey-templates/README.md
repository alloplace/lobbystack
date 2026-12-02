# Survey templates

The ready-made surveys of the Surveys page's template library: a business previews one and installs a copy as a draft survey of its own, which it changes like any other. How the library, Install, the settings and the routes work is in [docs/features/surveys.md](../../docs/features/surveys.md#start-from-a-template). This page is for writing and changing the templates.

## What's in this folder

| Path | What it is |
| --- | --- |
| `src/templates/<key>.ts` | One template: its key, version, group, names and summaries in the dashboard's four languages, and its whole survey in English and in French. |
| `src/templates/index.ts` | Every template, in the library's order. |
| `src/types.ts` | The groups, the languages a survey is written in, and the types of a template. |
| `src/catalog.ts` | The keys in the library's order and the templates a deployment offers (`resolveSurveyTemplateOffer`), with everything in `types.ts`. It holds no survey text, so the brand build and the admin's startup check read it alone. |
| `src/index.ts` | The templates and the helpers that find one, choose the language to install and copy its survey. |
| `src/versionLock.ts` | The hash of what a template installs, and the check that its version goes up when that changes. |
| `versions.lock.json` | A hash of what each version of each template installs. `pnpm survey-templates:lock` keeps it. |

Only the domain package and the admin use this package. By the time a call or a chat asks an installed survey's questions, it is an ordinary survey of the business, and nothing in it points back here: a later change to a template never reaches a copy already installed.

## The templates

| Order | Key | Name | Group | Questions | Minutes | Asks to follow up | Closings after an answer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `customer_satisfaction` | Customer satisfaction | general | 4 | 2 | yes | 1 |
| 2 | `recommend_score` | Would you recommend us | general | 3 | 1 | yes | 2 |
| 3 | `how_easy` | How easy was it | general | 3 | 1 | no | 1 |
| 4 | `how_did_you_hear` | How did you hear about us | general | 3 | 1 | no | 0 |
| 5 | `problem_follow_up` | Problem follow-up | general | 4 | 2 | yes | 1 |
| 6 | `why_customers_leave` | Why customers leave | general | 4 | 2 | yes | 0 |
| 7 | `event_feedback` | Event feedback | general | 4 | 2 | no | 0 |
| 8 | `quick_rating` | Quick rating | general | 2 | 1 | no | 1 |
| 9 | `resident_satisfaction` | Resident satisfaction | property | 6 | 3 | yes | 1 |
| 10 | `after_a_repair` | After a repair | property | 5 | 2 | yes | 1 |
| 11 | `move_in_check_in` | Move-in check-in | property | 5 | 2 | yes | 0 |
| 12 | `move_out_survey` | Move-out survey | property | 4 | 2 | no | 0 |
| 13 | `building_priorities` | Building priorities | property | 4 | 2 | no | 0 |
| 14 | `showing_feedback` | Showing feedback | real_estate | 5 | 2 | no | 0 |
| 15 | `open_house_visitors` | Open house visitors | real_estate | 5 | 2 | yes | 0 |
| 16 | `after_the_sale` | After the sale | real_estate | 5 | 2 | yes | 1 |
| 17 | `after_the_job` | After the job | home_services | 6 | 2 | yes | 1 |
| 18 | `estimate_follow_up` | Estimate follow-up | home_services | 4 | 2 | yes | 0 |
| 19 | `after_a_vehicle_service` | After a vehicle service | auto | 6 | 2 | yes | 1 |
| 20 | `after_an_appointment` | After an appointment | personal_services | 4 | 2 | no | 1 |
| 21 | `dining_feedback` | Dining feedback | hospitality | 5 | 2 | no | 1 |

Every template is at version 1. Nobody has reviewed the wording yet, the French included, and no call or chat has asked any of them: the library stays off behind `SURVEY_TEMPLATES_ENABLED` until both have happened ([open items](../../docs/project/open-items.md)).

The groups after `general` are starter knowledge's own (`packages/starter-knowledge/src/types.ts`), plus `hospitality`, which starter knowledge has no industry for. The library shows the business's own group first, read from the industry it chose, then the templates for any business, then the rest.

## The rules they are written by

A survey is spoken, so these rules are about what a person can follow on a call. Write a new template the same way.

- **Short.** 2 to 6 questions and 1 to 3 minutes. The tests refuse anything longer.
- **The main question first.** The first question is the one the survey exists for: a score in 14 templates, one choice in 7. It is the only question marked `required`, which means the receptionist asks it once more when the answer is unclear. Nobody is ever made to answer, and the tests hold every template to this.
- **One open question.** 17 templates ask one open question, usually for the reason behind the first answer. Two ask two and two ask none. An open answer is the slowest part of a call: keep it to one where you can.
- **Choices a person can hold in mind.** At most five, each a few words, with "Something else" last where the list may not cover every answer. A list that ends that way never sets `rotateChoices`, so "Something else" stays last. Give each choice the synonyms people say for it.
- **Name the scale in the question.** Each rating starts "On a scale of 1 to 5", and its two ends are `lowLabel` and `highLabel`, which the receptionist says as it asks. A score from 0 to 10 says so in the question too.
- **Follow the answer.** A question that only makes sense after a low score has an `onlyIf` condition, so a happy customer isn't asked what went wrong.
- **Ask before following up.** 12 templates ask whether someone may contact the person, as the question whose `role` is `follow_up_consent`: only after a yes do the results show who answered. Ask about this answer only, as in "to put things right". A yes is not consent to marketing, and a business stays responsible for how it contacts people.
- **Close kindly.** Every template thanks the person. In 12 of them a low score, or a problem that isn't solved, gets a closing that says sorry and that the team reads every answer.
- **Nothing personal.** No question asks for a name, an address, health or payment details. The results already know the phone number or chat the answer came from.
- **No blanks to fill.** A template names no business, brand, product or person, so it reads right the moment it is installed. Write "us" and "the team", and "your recent visit" rather than a date.
- **No trademarked names.** The recommend question and its 0 to 10 score are anyone's to ask, but its owners' marks are not: never name a template, a question or a label after the method. The tests refuse those words.
- **The same in every language.** A template's French survey has the English one's keys, kinds of answer, conditions, choices and closings, in the same order. Only the words differ. The tests compare them.

French uses "vous", a regular space before "?" and ":", and the scale ends "très insatisfait" to "très satisfait".

## Change a template

1. Edit its file under `src/templates/`. Change both languages when the change is more than a fix of the words in one of them.
2. Raise its `version` by one if the version before has shipped in a release. Its version is kept in the audit row of every survey installed from it, so the same version must always install the same words. A version that never shipped can be changed in place: run `pnpm survey-templates:lock --relock <key>`.
3. Run `pnpm survey-templates:lock`, which checks every template's version against `versions.lock.json` and writes it.
4. Run `pnpm --filter @lobbystack/survey-templates test` and `pnpm --filter @lobbystack/domain exec vitest run surveyTemplates`. The package's test fails while the lock is behind the templates.

A template's summaries are left out of its hash, since nothing installs them: changing one doesn't need a new version.

## Add a template

1. Copy a template of the same kind to `src/templates/<key>.ts`. A key is lowercase letters, digits and underscores, and never changes once it has shipped.
2. Write its names and summaries in English, French, Spanish and Serbian (Latin script, formal), and its survey in English and French, by the rules above. A name stays within 60 characters, so a number fits after it when a business installs it twice.
3. Add its key to `SURVEY_TEMPLATE_KEYS` in `src/catalog.ts` and import it in `src/templates/index.ts`, at the same place in both.
4. Run `pnpm survey-templates:lock` and the tests, as for a change.
5. Add it to the table above and to the list in [docs/features/surveys.md](../../docs/features/surveys.md#start-from-a-template). A brand whose `surveyTemplates.include` names its templates doesn't offer the new one until it is added there.

Never remove a template that has shipped: surveys may have been installed from it, and their audit rows name it. The lock check fails when one goes. To stop offering one, leave it out of the brands' lists.

## Add a language

Add the language to `SURVEY_TEMPLATE_LOCALES` in `src/types.ts` and its survey to every template file. Nothing else in the code changes: the install picks the language a business's calls open in when a template is written in it, and English otherwise, which the receptionist asks faithfully in any language.
