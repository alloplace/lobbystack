import {
  isUuid,
  readSurveyDefinition,
  readSurveyFirstDraftSource,
  MAX_RECEPTIONISTS_PER_REQUEST,
  SURVEY_DEFINITION_MAX_CHARS,
  SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH,
  SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH,
  SURVEY_NAME_MAX_LENGTH,
  SURVEY_REPEAT_DAYS_MAX,
  type SurveyDefinition,
} from "@lobbystack/shared";

import { failure, isRecord } from "../requestHelpers";

// What the dashboard and the API send to add and change a survey, read into
// this module's types. A draft is saved whatever it still lacks, so its owner
// can stop halfway: only publishing asks for a complete one
// (validateSurveyDefinition). These readers refuse only what can't be a draft
// at all.

/**
 * A new survey: its name and, when it starts from a template or a suggestion,
 * its first draft. `template` names the library's template it was installed
 * from, for the audit row; only Install sets it, never a request.
 */
export type SurveyCreateInput = { name: string; draft?: SurveyDefinition; template?: { key: string; version: number; locale: string } };

/** The draft as edited, with the revision the editor started from. */
export type SurveyDraftEdit = { definition: SurveyDefinition; revision: number };

/** What the editor changes on a survey: its name, its repeat window, its draft and the receptionists that run it. */
export type SurveyPatch = { name?: string; repeatDays?: number; draft?: SurveyDraftEdit; receptionistIds?: string[] };

/** What a first draft is written from: its owner's words, and the survey's name when it has one, which says what the survey is about. */
export type SurveyFirstDraftInput = { source: string; name?: string };

function readName(value: unknown): string {
  if (typeof value !== "string") throw failure("name must be a string.", 400, "invalid_name");
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) throw failure("Give the survey a name.", 400, "invalid_name");
  if (name.length > SURVEY_NAME_MAX_LENGTH) throw failure(`Names can be up to ${SURVEY_NAME_MAX_LENGTH} characters.`, 400, "invalid_name");
  return name;
}

function readDraft(value: unknown): SurveyDefinition {
  if (!isRecord(value)) throw failure("draft must be a survey definition.", 400, "invalid_draft");
  const definition = readSurveyDefinition(value);
  if (JSON.stringify(definition).length > SURVEY_DEFINITION_MAX_CHARS) throw failure("The survey is too long to save. Remove some questions or choices.", 400, "survey_too_large");
  return definition;
}

function readRevision(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw failure("draftRevision must be the revision the draft was read at.", 400, "invalid_draft_revision");
  return value;
}

function readRepeatDays(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > SURVEY_REPEAT_DAYS_MAX) {
    throw failure(`repeatDays must be a whole number of days from 0 to ${SURVEY_REPEAT_DAYS_MAX}.`, 400, "invalid_repeat_days");
  }
  return value;
}

function readReceptionistIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_RECEPTIONISTS_PER_REQUEST || !value.every((entry) => typeof entry === "string" && isUuid(entry))) {
    throw failure("receptionistIds must list receptionists.", 400, "invalid_receptionists");
  }
  return [...new Set((value as string[]).map((entry) => entry.toLowerCase()))];
}

/** Reads the body that adds a survey. Throws a 400 error naming the first field that is wrong. */
export function readSurveyCreateInput(body: unknown): SurveyCreateInput {
  if (!isRecord(body)) throw failure("A survey object is required.", 400, "invalid_body");
  return { name: readName(body.name), ...(body.draft !== undefined ? { draft: readDraft(body.draft) } : {}) };
}

/**
 * Reads the body that changes a survey: at least one of its name, repeat
 * window, draft and receptionists. A draft comes with draftRevision, the
 * revision the editor read, so an edit made meanwhile isn't overwritten
 * unseen.
 */
export function readSurveyPatch(body: unknown): SurveyPatch {
  if (!isRecord(body)) throw failure("A survey object is required.", 400, "invalid_body");
  const patch: SurveyPatch = {
    ...(body.name !== undefined ? { name: readName(body.name) } : {}),
    ...(body.repeatDays !== undefined ? { repeatDays: readRepeatDays(body.repeatDays) } : {}),
    ...(body.draft !== undefined ? { draft: { definition: readDraft(body.draft), revision: readRevision(body.draftRevision) } } : {}),
    ...(body.receptionistIds !== undefined ? { receptionistIds: readReceptionistIds(body.receptionistIds) } : {}),
  };
  if (!Object.keys(patch).length) throw failure("Change the name, the repeat window, the draft or the receptionists.", 400, "invalid_body");
  return patch;
}

/** Reads the body that publishes a survey: the revision of the draft its owner is looking at. */
export function readSurveyPublishInput(body: unknown): { draftRevision: number } {
  if (!isRecord(body)) throw failure("A survey object is required.", 400, "invalid_body");
  return { draftRevision: readRevision(body.draftRevision) };
}

/**
 * Reads the body that asks for a survey's first draft (surveys/firstDraft.ts
 * in the shared package). The owner's words are read as they are sent to the
 * model: a pasted list keeps its lines. The name is only a hint to the model,
 * so one that is empty is left out and one that is too long is cut, where a
 * save would refuse it. Throws a 400 error for words that are missing, too
 * few or too many.
 */
export function readSurveyFirstDraftInput(body: unknown): SurveyFirstDraftInput {
  if (!isRecord(body)) throw failure("A description is required.", 400, "invalid_body");
  if (typeof body.source !== "string") throw failure("source must be text.", 400, "invalid_source");
  const source = readSurveyFirstDraftSource(body.source);
  if (source.length < SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH) throw failure("Say what the survey should ask about, in a sentence or more.", 400, "invalid_source");
  if (source.length > SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH) throw failure(`A description can be up to ${SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH} characters.`, 400, "invalid_source");
  if (body.name !== undefined && typeof body.name !== "string") throw failure("name must be a string.", 400, "invalid_name");
  const name = (body.name ?? "").replace(/\s+/g, " ").trim().slice(0, SURVEY_NAME_MAX_LENGTH).trim();
  return { source, ...(name ? { name } : {}) };
}
