import { z } from "zod";

import { surveyAnswerSources, surveyAnswerStatuses } from "../surveys/answers";
import { surveyConditionOperators, surveyIssueCodes, surveyKinds, surveyQuestionRoles, surveyQuestionTypes, surveyStatuses } from "../surveys/definition";
import { surveyResponseChannels } from "../surveys/results";
import { id, nullableTimestamp, timestamp } from "./primitives";

// Surveys in the v1 contract (docs/features/surveys.md): a survey with the
// questions its receptionists ask, and the responses to it, each with its
// answers. A definition is the one the dashboard's editor keeps, with every
// field named in the API's snake_case and always present: what a question's
// type has no use for is null or false, never left out.

const apiSurveyConditionSchema = z.object({
  question: z.string().describe("The key of the question whose answer is tested."),
  operator: z.enum(surveyConditionOperators).describe("How the answer is compared. Every operator but not_answered holds only for a question that was answered."),
  value: z.union([z.string(), z.number(), z.boolean()]).nullable().describe("What the answer is compared with: a number, true or false, a choice's key, a date as YYYY-MM-DD, or a number of days for within_days. Null for answered and not_answered."),
}).describe("A test on one question's answer.");

const apiSurveyChoiceSchema = z.object({
  key: z.string().describe("What answers, conditions and cohort rules name the choice by. It never changes once published."),
  label: z.string().describe("The choice as the receptionist says it."),
  synonyms: z.array(z.string()).describe("Other words people use for the choice, which also count as picking it."),
});

const apiSurveyQuestionSchema = z.object({
  key: z.string().describe("What answers, conditions and cohort rules name the question by. It never changes once published."),
  label: z.string().describe("The short name charts and exports show."),
  ask: z.string().describe("The question as the receptionist asks it."),
  type: z.enum(surveyQuestionTypes).describe("What counts as an answer. text: the respondent's own words. number: a quantity. yes_no: yes or no. single_choice: one of choices. multiple_choice: any number of them. rating: 1 to 5. nps: 0 to 10. date: a calendar day."),
  required: z.boolean().describe("A required question is asked once more when the answer is unclear. No question forces an answer."),
  choices: z.array(apiSurveyChoiceSchema).nullable().describe("The choices a single_choice or multiple_choice question offers. Null for a question that has none."),
  rotate_choices: z.boolean().describe("true reads the choices in a different order in each conversation."),
  min: z.number().nullable().describe("The lowest answer a number question takes. Null for no limit."),
  max: z.number().nullable().describe("The highest answer a number question takes. Null for no limit."),
  low_label: z.string().nullable().describe("What the lowest number of a rating or nps question means. Null when it isn't named."),
  high_label: z.string().nullable().describe("What the highest number of a rating or nps question means. Null when it isn't named."),
  keypad: z.boolean().describe("true lets a phone caller press the answer on the keypad."),
  sensitive: z.boolean().describe("true keeps the receptionist from reading the answer back."),
  only_if: apiSurveyConditionSchema.nullable().describe("The question is asked only when this holds for an earlier question. Null for a question everyone is asked."),
  role: z.enum(surveyQuestionRoles).nullable().describe("follow_up_consent marks the yes_no question that asks whether the team may contact the respondent about their answers. Null for every other question."),
});

export const apiSurveyDefinitionSchema = z.object({
  purpose: z.string().describe("One line on what the survey is for."),
  opening: z.string().describe("What the receptionist says first."),
  audience: z.string().describe("Who reads the answers, as the respondent is told."),
  closing: z.string().describe("What the receptionist says last, unless one of closings fits the answers."),
  closings: z.array(z.object({ when: apiSurveyConditionSchema, say: z.string().describe("What the receptionist says last to a respondent whose answers match when.") })).describe("Closings that depend on an answer. The first one whose condition holds replaces closing."),
  questions: z.array(apiSurveyQuestionSchema).describe("The questions, in the order they are asked."),
  max_minutes: z.number().int().describe("About how many minutes the survey takes, which the respondent is told."),
}).describe("What a survey says and asks: the words around its questions, and the questions with their types and choices.");

const apiSurveyIssueSchema = z.object({
  path: z.string().describe("Where in the draft, such as questions.2.choices.0.label. Lists count from 0."),
  code: z.enum(surveyIssueCodes).describe("What is wrong there."),
  limit: z.number().nullable().describe("The limit the issue is about when it has one, such as the most characters a too_long text may have. Null otherwise."),
});

export const apiSurveySchema = z.object({
  id,
  name: z.string(),
  kind: z.enum(surveyKinds).describe("survey: it asks for opinions. Other kinds may be added."),
  status: z.enum(surveyStatuses).describe("draft until it is first published. active while its receptionists run it. paused while they don't. archived once it is put away, with its responses kept."),
  question_count: z.number().int().describe("Questions in the draft."),
  current_version: z.object({
    id,
    version: z.number().int().describe("1 for the first publication, and one more with each one after."),
    published_at: timestamp,
  }).nullable().describe("The published version conversations run. Null until the survey is first published."),
  unpublished_changes: z.boolean().describe("true when the draft differs from the current version, so publishing would change what conversations run."),
  receptionist_ids: z.array(id).describe("The receptionists whose conversations are this survey, from GET /receptionists."),
  repeat_days: z.number().int().describe("Days before the same phone or browser counts as a new respondent again. 0 counts every response."),
  created_at: timestamp,
  updated_at: timestamp,
  archived_at: nullableTimestamp,
}).describe("A survey a receptionist runs on a call or in a website chat. Editing its draft changes nothing that runs: conversations ask the current version until the survey is published again, and every response names the version it answered.");

export const apiSurveyDetailSchema = apiSurveySchema.extend({
  draft: apiSurveyDefinitionSchema.describe("The draft the team edits. Nobody is asked it until it is published."),
  draft_revision: z.number().int().describe("Goes up with every saved edit of the draft."),
  draft_issues: z.array(apiSurveyIssueSchema).describe("What keeps the draft from being published. Empty when nothing does."),
  published: apiSurveyDefinitionSchema.nullable().describe("What conversations ask now: the current version's definition. Null until the survey is first published."),
});

/** A cohort as a response names it: the group, and why the response is in it. */
const apiSurveyResponseCohortSchema = z.object({
  id,
  name: z.string(),
  reason: z.string().describe("The comparisons that put the response there, as short text: for each, the question's key, a sign and the value it was compared with."),
});

const apiSurveyAnswerSchema = z.object({
  question_key: z.string().describe("The question's key."),
  label: z.string().describe("The question's short name in the version the response answered."),
  type: z.enum(surveyQuestionTypes).nullable().describe("The question's type in that version. Null only when that version has no question with this key."),
  status: z.enum(surveyAnswerStatuses).describe("answered: a value that fits the question's type. unclear: the respondent said something that doesn't. declined: they chose not to answer. not_asked: the conversation ended first, or the question's only_if didn't hold."),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).nullable().describe("The answer: text; a number, also for rating and nps; true for yes and false for no; a choice's key; several choices' keys; or a date as YYYY-MM-DD. Null unless status is answered."),
  text: z.string().nullable().describe("The answer as plain text: a choice's label, several joined by commas, yes or no, or the number or date as written. Null unless status is answered."),
  quote: z.string().nullable().describe("The respondent's own words the answer was read from, when they are kept."),
  source: z.enum(surveyAnswerSources).describe("voice: said aloud. keypad: pressed on the phone's keypad. chat: typed. edit: corrected by the team."),
});

export const apiSurveyResponseSchema = z.object({
  id,
  survey_id: id,
  version_id: id.describe("The published version whose questions it answered."),
  version: z.number().int().nullable().describe("That version's number."),
  status: z.enum(["started", "partial", "completed", "declined"]).describe("started while the conversation runs. Then completed: no question was left to ask. partial: it ended with questions left. declined: it ended before any question came up."),
  channel: z.enum(surveyResponseChannels).describe("voice: a phone call. web_voice: a call from a browser. web_chat: a website chat."),
  test: z.boolean().describe("true for the team's own test conversation."),
  repeat_of: z.object({ id, started_at: timestamp }).nullable().describe("For a repeat, the same person's response that counts in its place, within the survey's repeat_days. Null for a response that counts."),
  language: z.string().nullable().describe("The language of the conversation, as a code such as en. Null when it isn't known."),
  started_at: timestamp,
  ended_at: nullableTimestamp,
  receptionist_id: id.nullable().describe("The receptionist that asked, from GET /receptionists."),
  qr_link_id: id.nullable().describe("The QR link that brought the respondent, from GET /qr-links. Null without one."),
  call_id: id.nullable().describe("The call it came from, for GET /calls/{call_id}, while the call is kept. Null for a website chat."),
  conversation_id: id.nullable().describe("The website chat it came from, while the chat is kept. Null for a call."),
  follow_up_consent: z.boolean().nullable().describe("Whether the respondent agreed to be contacted about their answers: their answer to the survey's follow_up_consent question. Null when the survey has none or it wasn't answered."),
  contact: z.object({
    id: id.describe("The contact, for GET /contacts/{contact_id}."),
    name: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
  }).nullable().describe("Who to contact, only for a respondent who agreed and whose conversation knows them. Null otherwise: without that yes, a response names nobody."),
  answers: z.array(apiSurveyAnswerSchema).describe("The answers, in the order the version asks its questions. A question that hasn't come up has no entry."),
  cohorts: z.array(apiSurveyResponseCohortSchema).describe("The cohorts the response is in: the groups the team's rules sort responses into by their answers."),
}).describe("One respondent's answers to one version of a survey, from a call or a website chat.");

/** What the survey_response.cohort_assigned event carries: the response, and the cohort it has just joined. */
export const apiSurveyResponseCohortAssignedSchema = apiSurveyResponseSchema.extend({
  cohort: apiSurveyResponseCohortSchema.describe("The cohort the response has just joined. It is one of cohorts."),
}).describe("A response to a survey, with the cohort it has just joined.");

export type ApiSurveyDefinition = z.infer<typeof apiSurveyDefinitionSchema>;
export type ApiSurvey = z.infer<typeof apiSurveySchema>;
export type ApiSurveyDetail = z.infer<typeof apiSurveyDetailSchema>;
export type ApiSurveyResponse = z.infer<typeof apiSurveyResponseSchema>;
export type ApiSurveyResponseCohortAssigned = z.infer<typeof apiSurveyResponseCohortAssignedSchema>;
