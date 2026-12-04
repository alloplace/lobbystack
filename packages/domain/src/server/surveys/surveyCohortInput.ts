import {
  readSurveyCohortRule,
  surveyCohortAlerts,
  surveyConditionOperators,
  SURVEY_COHORT_DESCRIPTION_MAX_LENGTH,
  SURVEY_COHORT_NAME_MAX_LENGTH,
  type SurveyCohortAlert,
  type SurveyCohortRule,
} from "@lobbystack/shared";

import { failure, isRecord } from "../requestHelpers";

// What the dashboard sends to add and change a survey's cohort, read into
// this module's types. These readers refuse what can't be a cohort at all.
// Whether a rule fits the survey's questions is for the survey to say
// (surveyCohorts.ts), since only it knows them.

/** A new cohort: its name, a line on what it is for, its rule, and whether the team hears of each response that joins. */
export type SurveyCohortInput = { name: string; description: string; rule: SurveyCohortRule; alert: SurveyCohortAlert };

/** What an edit changes on a cohort: any of the same. */
export type SurveyCohortPatch = Partial<SurveyCohortInput>;

// A rule of five conditions is a few hundred characters. More than this isn't one.
const RULE_MAX_CHARS = 4_000;

function readName(value: unknown): string {
  if (typeof value !== "string") throw failure("name must be a string.", 400, "invalid_name");
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) throw failure("Give the cohort a name.", 400, "invalid_name");
  if (name.length > SURVEY_COHORT_NAME_MAX_LENGTH) throw failure(`Names can be up to ${SURVEY_COHORT_NAME_MAX_LENGTH} characters.`, 400, "invalid_name");
  return name;
}

function readDescription(value: unknown): string {
  if (typeof value !== "string") throw failure("description must be a string.", 400, "invalid_description");
  const description = value.replace(/\s+/g, " ").trim();
  if (description.length > SURVEY_COHORT_DESCRIPTION_MAX_LENGTH) throw failure(`Descriptions can be up to ${SURVEY_COHORT_DESCRIPTION_MAX_LENGTH} characters.`, 400, "invalid_description");
  return description;
}

function readRule(value: unknown): SurveyCohortRule {
  if (!isRecord(value) || !Array.isArray(value.conditions) || (value.match !== "all" && value.match !== "any")) {
    throw failure('rule must have match, "all" or "any", and a list of conditions.', 400, "invalid_rule");
  }
  if (JSON.stringify(value).length > RULE_MAX_CHARS) throw failure("The rule is too long to save.", 400, "invalid_rule");
  // A condition that can't be read is refused here. Read leniently, as a stored one is, it would be
  // dropped or become "answered", and the cohort would mean something its owner never wrote.
  const readable = (entry: unknown) => isRecord(entry) && typeof entry.question === "string" && (surveyConditionOperators as readonly unknown[]).includes(entry.operator);
  if (!value.conditions.every(readable)) throw failure("Each condition needs a question and one of the comparisons.", 400, "invalid_rule");
  return readSurveyCohortRule(value);
}

function readAlert(value: unknown): SurveyCohortAlert {
  const alert = surveyCohortAlerts.find((entry) => entry === value);
  if (!alert) throw failure(`alert must be one of: ${surveyCohortAlerts.join(", ")}.`, 400, "invalid_alert");
  return alert;
}

/** Reads the body that adds a cohort. Throws a 400 error naming the first field that is wrong. A cohort starts without a description and tells nobody, unless the body says otherwise. */
export function readSurveyCohortInput(body: unknown): SurveyCohortInput {
  if (!isRecord(body)) throw failure("A cohort object is required.", 400, "invalid_body");
  return {
    name: readName(body.name),
    description: body.description === undefined ? "" : readDescription(body.description),
    rule: readRule(body.rule),
    alert: body.alert === undefined ? "none" : readAlert(body.alert),
  };
}

/** Reads the body that changes a cohort: at least one of its name, description, rule and alert. */
export function readSurveyCohortPatch(body: unknown): SurveyCohortPatch {
  if (!isRecord(body)) throw failure("A cohort object is required.", 400, "invalid_body");
  const patch: SurveyCohortPatch = {
    ...(body.name !== undefined ? { name: readName(body.name) } : {}),
    ...(body.description !== undefined ? { description: readDescription(body.description) } : {}),
    ...(body.rule !== undefined ? { rule: readRule(body.rule) } : {}),
    ...(body.alert !== undefined ? { alert: readAlert(body.alert) } : {}),
  };
  if (!Object.keys(patch).length) throw failure("Change the name, the description, the rule or the alert.", 400, "invalid_body");
  return patch;
}
