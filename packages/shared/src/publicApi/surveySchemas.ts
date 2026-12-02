import { z } from "zod";

import { MAX_RECEPTIONISTS_PER_REQUEST } from "../receptionists";
import { surveyAnswerSources, surveyAnswerStatuses } from "../surveys/answers";
import {
  surveyConditionOperators,
  surveyIssueCodes,
  surveyKinds,
  surveyQuestionRoles,
  surveyQuestionTypes,
  surveyStatuses,
  SURVEY_AUDIENCE_MAX_LENGTH,
  SURVEY_CHOICE_LABEL_MAX_LENGTH,
  SURVEY_CHOICE_MAX_SYNONYMS,
  SURVEY_CHOICE_SYNONYM_MAX_LENGTH,
  SURVEY_CLOSING_MAX_LENGTH,
  SURVEY_KEYPAD_MAX_CHOICES,
  SURVEY_KEY_MAX_LENGTH,
  SURVEY_MAX_CHOICES,
  SURVEY_MAX_CLOSINGS,
  SURVEY_MAX_MINUTES,
  SURVEY_MAX_QUESTIONS,
  SURVEY_MIN_CHOICES,
  SURVEY_NAME_MAX_LENGTH,
  SURVEY_OPENING_MAX_LENGTH,
  SURVEY_PURPOSE_MAX_LENGTH,
  SURVEY_QUESTION_ASK_MAX_LENGTH,
  SURVEY_QUESTION_LABEL_MAX_LENGTH,
  SURVEY_REPEAT_DAYS_MAX,
  SURVEY_SCALE_LABEL_MAX_LENGTH,
} from "../surveys/definition";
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

// What a request sends to add or change a survey. A draft comes whole, in the
// shape GET /surveys/{survey_id} gives one, so a draft that was read can be
// sent back changed: every field a definition gives is taken here, and what a
// question's type has no use for may be left out or null. Only the types are
// checked here. A draft is saved whatever it still lacks, as the dashboard's
// editor saves one, and the survey's draft_issues say what a publication
// needs, so the limits named below are told, not enforced, by these schemas.

const surveyKeyRule = `lower-case letters, digits and underscores, starting with a letter, up to ${SURVEY_KEY_MAX_LENGTH} characters, and never the word constructor`;

const apiSurveyConditionInputSchema = z.strictObject({
  question: z.string().describe("The key of the question whose answer is tested."),
  operator: z.enum(surveyConditionOperators).describe("How the answer is compared. number, rating and nps questions take equals, not_equals, at_least and at_most. yes_no and single_choice take equals and not_equals. multiple_choice takes includes and excludes. date takes at_least, at_most and within_days. Every type takes answered and not_answered, and a text question takes only those."),
  value: z.union([z.string(), z.number(), z.boolean()]).nullable().optional().describe("What the answer is compared with: a number, true or false, a choice's key, a date as YYYY-MM-DD, or a number of days for within_days. Left out or null for answered and not_answered."),
}).describe("A test on one question's answer.");

const apiSurveyChoiceInputSchema = z.strictObject({
  key: z.string().describe(`What answers, conditions and cohort rules name the choice by: ${surveyKeyRule}, and unlike the question's other choices'. Keep it when the label changes.`),
  label: z.string().describe(`The choice as the receptionist says it, up to ${SURVEY_CHOICE_LABEL_MAX_LENGTH} characters.`),
  synonyms: z.array(z.string()).optional().describe(`Other words people use for the choice, which also count as picking it: up to ${SURVEY_CHOICE_MAX_SYNONYMS}, of up to ${SURVEY_CHOICE_SYNONYM_MAX_LENGTH} characters each. A comma ends a word, so one entry with a comma is saved as two words. A word that is another choice's label or other word keeps the draft from being published. Defaults to none.`),
});

const apiSurveyQuestionInputSchema = z.strictObject({
  key: z.string().describe(`What answers, conditions and cohort rules name the question by: ${surveyKeyRule}, and unlike the survey's other questions'. Keep it when the wording changes, so the question's answers stay together, and give a new question a key that no published version has used.`),
  label: z.string().describe(`The short name charts and exports show, up to ${SURVEY_QUESTION_LABEL_MAX_LENGTH} characters.`),
  ask: z.string().describe(`The question as the receptionist asks it, up to ${SURVEY_QUESTION_ASK_MAX_LENGTH} characters.`),
  type: z.enum(surveyQuestionTypes).describe("What counts as an answer. text: the respondent's own words. number: a quantity. yes_no: yes or no. single_choice: one of choices. multiple_choice: any number of them. rating: 1 to 5. nps: 0 to 10. date: a calendar day."),
  required: z.boolean().optional().describe("true asks the question once more when the answer is unclear. No question forces an answer. Defaults to false."),
  choices: z.array(apiSurveyChoiceInputSchema).nullable().optional().describe(`The choices a single_choice or multiple_choice question offers, ${SURVEY_MIN_CHOICES} to ${SURVEY_MAX_CHOICES} of them. Left out or null for a question of another type.`),
  rotate_choices: z.boolean().optional().describe("true reads the choices in a different order in each conversation. Defaults to false."),
  min: z.number().nullable().optional().describe("The lowest answer a number question takes. Left out or null for no limit."),
  max: z.number().nullable().optional().describe("The highest answer a number question takes. Left out or null for no limit."),
  low_label: z.string().nullable().optional().describe(`What the lowest number of a rating or nps question means, up to ${SURVEY_SCALE_LABEL_MAX_LENGTH} characters. Left out or null to leave it unnamed.`),
  high_label: z.string().nullable().optional().describe(`What the highest number of a rating or nps question means, up to ${SURVEY_SCALE_LABEL_MAX_LENGTH} characters. Left out or null to leave it unnamed.`),
  keypad: z.boolean().optional().describe(`true lets a phone caller press the answer on the keypad: for a number, yes_no, rating or nps question, or a single_choice one with up to ${SURVEY_KEYPAD_MAX_CHOICES} choices. Defaults to false.`),
  sensitive: z.boolean().optional().describe("true keeps the receptionist from reading the answer back. Defaults to false."),
  only_if: apiSurveyConditionInputSchema.nullable().optional().describe("Asks the question only when this holds for a question asked before it. Left out or null to ask everyone."),
  role: z.enum(surveyQuestionRoles).nullable().optional().describe("follow_up_consent marks the one yes_no question that asks whether the team may contact the respondent about their answers. Left out or null for every other question."),
});

export const apiSurveyDefinitionInputSchema = z.strictObject({
  purpose: z.string().describe(`One line on what the survey is for, up to ${SURVEY_PURPOSE_MAX_LENGTH} characters.`),
  opening: z.string().describe(`What the receptionist says first, up to ${SURVEY_OPENING_MAX_LENGTH} characters.`),
  audience: z.string().describe(`Who reads the answers, as the respondent is told, up to ${SURVEY_AUDIENCE_MAX_LENGTH} characters.`),
  closing: z.string().describe(`What the receptionist says last, unless one of closings fits the answers, up to ${SURVEY_CLOSING_MAX_LENGTH} characters.`),
  closings: z.array(z.strictObject({
    when: apiSurveyConditionInputSchema,
    say: z.string().describe(`What the receptionist says last to a respondent whose answers match when, up to ${SURVEY_CLOSING_MAX_LENGTH} characters.`),
  })).describe(`Closings that depend on an answer, up to ${SURVEY_MAX_CLOSINGS}. The first one whose condition holds replaces closing. An empty list for none.`),
  questions: z.array(apiSurveyQuestionInputSchema).describe(`The questions, in the order they are asked, up to ${SURVEY_MAX_QUESTIONS}.`),
  max_minutes: z.number().int().describe(`About how many minutes the survey takes, 1 to ${SURVEY_MAX_MINUTES}, which the respondent is told.`),
}).describe("A survey's whole draft, in the shape GET /surveys/{survey_id} gives one. It is saved whatever it still lacks: the survey's draft_issues say what keeps it from being published.");

const surveyName = z.string().trim().min(1).max(SURVEY_NAME_MAX_LENGTH).describe(`The survey's name, up to ${SURVEY_NAME_MAX_LENGTH} characters.`);
const draftRevision = z.number().int().min(1);

export const apiSurveyCreateSchema = z.strictObject({
  name: surveyName,
  draft: apiSurveyDefinitionInputSchema.optional().describe("The draft the survey starts with, whole. Left out, the survey starts with no questions."),
});

export const apiSurveyUpdateSchema = z.strictObject({
  name: surveyName.optional(),
  repeat_days: z.number().int().min(0).max(SURVEY_REPEAT_DAYS_MAX).optional().describe(`Days before the same phone or browser counts as a new respondent again, 0 to ${SURVEY_REPEAT_DAYS_MAX}. 0 counts every response.`),
  draft: apiSurveyDefinitionInputSchema.optional().describe("The draft, whole: it replaces the one that is saved, and changes nothing conversations ask until it is published. Send draft_revision with it."),
  draft_revision: draftRevision.optional().describe("The survey's draft_revision when the draft was read. It goes with draft: a draft someone else saved since is a 409 conflict, never overwritten unseen."),
  receptionist_ids: z.array(id).max(MAX_RECEPTIONISTS_PER_REQUEST).optional().describe("The receptionists whose conversations are this survey, from GET /receptionists: these and no others, so an empty list takes the survey off every receptionist. A receptionist runs one survey at most, and the default receptionist none."),
})
  .refine((value) => value.draft === undefined || value.draft_revision !== undefined, { error: "Send the survey's draft_revision with draft.", path: ["draft_revision"] })
  .refine((value) => value.draft_revision === undefined || value.draft !== undefined, { error: "draft_revision goes with draft.", path: ["draft_revision"] });

export const apiSurveyPublishSchema = z.strictObject({
  draft_revision: draftRevision.describe("The survey's draft_revision as it was last read: the draft to publish. A draft someone changed since is a 409 conflict, so nothing is published unseen."),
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
export type ApiSurveyDefinitionInput = z.infer<typeof apiSurveyDefinitionInputSchema>;
export type ApiSurveyCreate = z.infer<typeof apiSurveyCreateSchema>;
export type ApiSurveyUpdate = z.infer<typeof apiSurveyUpdateSchema>;
export type ApiSurveyPublish = z.infer<typeof apiSurveyPublishSchema>;
export type ApiSurveyResponse = z.infer<typeof apiSurveyResponseSchema>;
export type ApiSurveyResponseCohortAssigned = z.infer<typeof apiSurveyResponseCohortAssignedSchema>;
