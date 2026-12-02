"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { SURVEY_KEYPAD_MAX_CHOICES, type SurveyIssue } from "@lobbystack/shared";

import { FieldError } from "@/components/ui/field";
import { Surface } from "@/components/ui/surface";

// What the survey editor says about a draft that can't be published yet:
// one sentence for each thing validateSurveyDefinition finds, under the field
// it is about and in a list above the form. The checks give a path and a
// code; the words are keys in the surveys namespace. A cohort's rule is
// checked the same way (validateSurveyCohortRule), and its conditions say
// what is wrong with them in the same words.

type Translate = (key: string, options: Record<string, string | number>) => string;

/** The part of the survey an issue is about. Numbers count from 1, as the editor shows them. */
export type SurveyIssuePlace =
  | { kind: "survey" }
  | { kind: "question"; question: number }
  | { kind: "choice"; question: number; choice: number }
  | { kind: "onlyIf"; question: number }
  | { kind: "closing"; closing: number }
  /** A condition of a cohort's rule. */
  | { kind: "condition"; condition: number };

const settingNotUsed = "issues.settingNotUsed";

// By the field an issue is about and its code. Anything else gets issues.other.
const messageKeys: Record<string, string> = {
  "purpose:required": "issues.purposeRequired",
  "purpose:too_long": "issues.purposeTooLong",
  "opening:required": "issues.openingRequired",
  "opening:too_long": "issues.openingTooLong",
  "audience:required": "issues.audienceRequired",
  "audience:too_long": "issues.audienceTooLong",
  "closing:required": "issues.closingRequired",
  "closing:too_long": "issues.closingTooLong",
  "maxMinutes:invalid": "issues.minutesInvalid",
  "questions:too_few": "issues.questionsTooFew",
  "questions:too_many": "issues.questionsTooMany",
  "closings:too_many": "issues.closingsTooMany",
  "closing.say:required": "issues.sayRequired",
  "closing.say:too_long": "issues.sayTooLong",
  "condition.question:required": "issues.conditionQuestionRequired",
  "condition.question:unknown_question": "issues.conditionQuestionUnknown",
  "condition.question:not_earlier": "issues.conditionQuestionLater",
  "condition.operator:operator_not_allowed": "issues.conditionOperator",
  "condition.value:required": "issues.conditionValueRequired",
  "condition.value:value_invalid": "issues.conditionValueInvalid",
  "question.key:required": "issues.questionKey",
  "question.key:invalid": "issues.questionKey",
  "question.key:duplicate": "issues.questionKey",
  "question.label:required": "issues.labelRequired",
  "question.label:too_long": "issues.labelTooLong",
  "question.ask:required": "issues.askRequired",
  "question.ask:too_long": "issues.askTooLong",
  "question.choices:too_few": "issues.choicesTooFew",
  "question.choices:too_many": "issues.choicesTooMany",
  "question.choices:choices_not_allowed": settingNotUsed,
  "question.rotateChoices:choices_not_allowed": settingNotUsed,
  "question.min:range_not_allowed": settingNotUsed,
  "question.min:range_invalid": "issues.rangeInvalid",
  "question.lowLabel:scale_labels_not_allowed": settingNotUsed,
  "question.lowLabel:too_long": "issues.scaleLabelTooLong",
  "question.highLabel:too_long": "issues.scaleLabelTooLong",
  "question.keypad:keypad_not_allowed": "issues.keypadNotAllowed",
  "question.role:role_not_allowed": "issues.consentNotAllowed",
  "question.role:duplicate": "issues.consentDuplicate",
  "choice.key:required": "issues.choiceKey",
  "choice.key:invalid": "issues.choiceKey",
  "choice.key:duplicate": "issues.choiceKey",
  "choice.label:required": "issues.choiceLabelRequired",
  "choice.label:too_long": "issues.choiceLabelTooLong",
  "choice.label:duplicate": "issues.choiceLabelDuplicate",
  "choice.synonyms:too_many": "issues.synonymsTooMany",
  "choice.synonym:too_long": "issues.synonymTooLong",
  "choice.synonym:duplicate": "issues.synonymDuplicate",
};

/** Where an issue's path points, and which field of that place it is about. */
export function surveyIssuePlace(path: string): { place: SurveyIssuePlace; field: string } {
  const parts = path.split(".");
  const number = (part: string | undefined) => Number(part) + 1;
  if (parts[0] === "questions" && parts.length > 1) {
    const question = number(parts[1]);
    if (parts[2] === "choices" && parts.length > 3) return { place: { kind: "choice", question, choice: number(parts[3]) }, field: `choice.${parts.length > 5 ? "synonym" : parts[4] ?? ""}` };
    if (parts[2] === "onlyIf") return { place: { kind: "onlyIf", question }, field: `condition.${parts[3] ?? ""}` };
    return { place: { kind: "question", question }, field: `question.${parts[2] ?? ""}` };
  }
  if (parts[0] === "closings" && parts.length > 1) {
    return { place: { kind: "closing", closing: number(parts[1]) }, field: parts[2] === "when" ? `condition.${parts[3] ?? ""}` : `closing.${parts[2] ?? ""}` };
  }
  if (parts[0] === "conditions" && parts.length > 1) return { place: { kind: "condition", condition: number(parts[1]) }, field: `condition.${parts[2] ?? ""}` };
  return { place: { kind: "survey" }, field: parts[0] ?? "" };
}

/** The key, in the surveys namespace, of the sentence for an issue. */
export function surveyIssueMessageKey(issue: SurveyIssue): string {
  return messageKeys[`${surveyIssuePlace(issue.path).field}:${issue.code}`] ?? "issues.other";
}

/** What is wrong, as the field it is under says it. */
export function surveyIssueText(issue: SurveyIssue, t: Translate): string {
  return t(surveyIssueMessageKey(issue), { keypadChoices: SURVEY_KEYPAD_MAX_CHOICES, ...(issue.limit !== undefined ? { limit: issue.limit } : {}) });
}

/** What is wrong and where, for the list above the form. */
export function surveyIssueLine(issue: SurveyIssue, t: Translate): string {
  const { place } = surveyIssuePlace(issue.path);
  const what = surveyIssueText(issue, t);
  switch (place.kind) {
    case "survey": return what;
    case "question": return t("issues.line", { where: t("issues.where.question", { number: place.question }), what });
    case "choice": return t("issues.line", { where: t("issues.where.choice", { number: place.question, choice: place.choice }), what });
    case "onlyIf": return t("issues.line", { where: t("issues.where.onlyIf", { number: place.question }), what });
    case "closing": return t("issues.line", { where: t("issues.where.closing", { number: place.closing }), what });
    case "condition": return t("issues.line", { where: t("issues.where.condition", { number: place.condition }), what });
  }
}

// Something still to write isn't a mistake, so its field stays quiet until its owner asks to publish.
const quietCodes = new Set<SurveyIssue["code"]>(["required", "too_few"]);

type Finder = (paths: string | string[], within?: boolean) => string | null;

const SurveyIssuesContext = createContext<Finder>(() => null);

/**
 * Gives the fields below it their issues. Until `showAll`, a field says only
 * what is wrong with what was typed, not what is still missing.
 */
export function SurveyIssuesProvider({ issues, showAll, children }: { issues: SurveyIssue[]; showAll: boolean; children: ReactNode }) {
  const { t } = useTranslation("surveys");
  const find = useMemo<Finder>(() => {
    const visible = issues.filter((issue) => showAll || !quietCodes.has(issue.code));
    return (paths, within = false) => {
      const wanted = typeof paths === "string" ? [paths] : paths;
      const issue = visible.find((entry) => wanted.some((path) => entry.path === path || (within && entry.path.startsWith(`${path}.`))));
      return issue ? surveyIssueText(issue, t) : null;
    };
  }, [issues, showAll, t]);
  return <SurveyIssuesContext.Provider value={find}>{children}</SurveyIssuesContext.Provider>;
}

/**
 * The sentence for the first issue at one of these paths, or null. With
 * `within`, an issue anywhere under a path counts too.
 */
export function useSurveyIssue(paths: string | string[], within = false): string | null {
  return useContext(SurveyIssuesContext)(paths, within);
}

/** The line under a field that says what is wrong with it, when something is. */
export function SurveyFieldIssue({ id, message }: { id?: string | undefined; message: string | null }) {
  return message ? <FieldError id={id}>{message}</FieldError> : null;
}

const SUMMARY_LINES = 8;

/** The list above the form of what the draft still needs before it can be published. */
export function SurveyIssuesSummary({ issues }: { issues: SurveyIssue[] }) {
  const { t } = useTranslation("surveys");
  if (!issues.length) return null;
  const shown = issues.slice(0, SUMMARY_LINES);
  return (
    <section aria-labelledby="survey-issues-title" id="survey-issues">
      <Surface className="flex flex-col gap-2 px-4 py-3 text-sm">
        <h2 className="font-medium" id="survey-issues-title">{t("issues.title", { count: issues.length })}</h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
          {shown.map((issue) => <li key={`${issue.path}:${issue.code}`}>{surveyIssueLine(issue, t)}</li>)}
        </ul>
        {issues.length > shown.length ? <p className="text-muted-foreground">{t("issues.more", { count: issues.length - shown.length })}</p> : null}
      </Surface>
    </section>
  );
}
