import { surveyQuestionResults, surveyResponseFigures, type SurveyAnswerMode, type SurveyDefinition, type SurveyResponseCounts, type SurveyStatusCount, type SurveyValueCount } from "@lobbystack/shared";

import type { SurveyResponseData, SurveyResponsePageData, SurveyResultsData, SurveyResultsQuestionData } from "./survey-results-queries";
import { surveyId, visitDraft } from "./survey-testing";

// What the results tests share: the clinic's visit survey with its results
// and responses as the two routes send them. Each question's figures come
// from counts through shared's surveyQuestionResults, as the server makes
// them, so a test names counts and checks what the page writes.

/** The version the visit survey runs: its second. */
export const VISIT_VERSION = { id: surveyId("f2"), version: 2 };

export const SURVEY_LINE = { id: "00000000-0000-4000-8000-00000000d001", name: "Survey line" };
export const FRONT_DESK = { id: "00000000-0000-4000-8000-00000000d002", name: "Front desk" };
export const WAITING_ROOM_SIGN = { id: "00000000-0000-4000-8000-00000000e001", label: "Waiting room", code: "wait1" };

type StatusRow = [key: string, mode: SurveyAnswerMode, status: SurveyStatusCount["status"], count: number];
type ValueRow = [key: string, mode: SurveyAnswerMode, value: SurveyValueCount["value"], count: number];

/** Questions' results as the server counts them for one version's answers. */
export function questionResults(definition: SurveyDefinition, statuses: StatusRow[], values: ValueRow[], latest: Record<string, SurveyResultsQuestionData["latest"]> = {}): SurveyResultsQuestionData[] {
  return surveyQuestionResults({
    versions: [{ ...VISIT_VERSION, definition }],
    currentVersionId: VISIT_VERSION.id,
    statusCounts: statuses.map(([questionKey, mode, status, count]) => ({ versionId: VISIT_VERSION.id, questionKey, mode, status, count })),
    valueCounts: values.map(([questionKey, mode, value, count]) => ({ versionId: VISIT_VERSION.id, questionKey, mode, value, count })),
  }).map((question) => ({ ...question, latest: latest[question.key] ?? [] }));
}

/** Results with nothing in them, for a test to fill in. Today at the clinic, in Regina, is November 30, 2026. */
export function surveyResults(values: Partial<SurveyResultsData> & { counts?: SurveyResponseCounts & { spoken: number; typed: number } } = {}): SurveyResultsData {
  const { counts = { completed: 0, partial: 0, declined: 0, started: 0, spoken: 0, typed: 0 }, ...rest } = values;
  const { spoken, typed, ...statuses } = counts;
  return {
    survey: { id: surveyId("b1"), name: "Visit survey", kind: "survey", status: "active", currentVersionId: VISIT_VERSION.id },
    timezone: "America/Regina",
    today: "2026-11-30",
    responses: { ...surveyResponseFigures(statuses), spoken, typed },
    tests: 0,
    repeats: 0,
    days: [],
    channels: [],
    receptionists: [],
    signs: [],
    languages: [],
    versions: [],
    cohorts: [],
    questions: [],
    ...rest,
  };
}

/**
 * The visit survey's results with enough responses to compute from: 58 of
 * them, 46 spoken and 12 typed. 50 said how likely they are to recommend the
 * clinic, 40 aloud and 10 in writing.
 */
export function visitResults(values: Partial<SurveyResultsData> = {}): SurveyResultsData {
  return surveyResults({
    counts: { completed: 44, partial: 6, declined: 6, started: 2, spoken: 46, typed: 12 },
    tests: 3,
    days: [{ day: "2026-11-23", spoken: 10, typed: 2 }, { day: "2026-11-24", spoken: 20, typed: 6 }, { day: "2026-11-30", spoken: 16, typed: 4 }],
    channels: [{ channel: "voice", responses: 38 }, { channel: "web_chat", responses: 12 }, { channel: "web_voice", responses: 8 }],
    receptionists: [{ ...SURVEY_LINE, responses: 50 }, { ...FRONT_DESK, responses: 8 }],
    signs: [{ ...WAITING_ROOM_SIGN, responses: 18 }, { id: null, label: "", code: null, responses: 40 }],
    languages: [{ language: "en", responses: 50 }, { language: "fr", responses: 6 }, { language: null, responses: 2 }],
    versions: [{ ...VISIT_VERSION, responses: 58 }],
    questions: questionResults(
      visitDraft(),
      [
        ["recommend", "spoken", "answered", 40], ["recommend", "typed", "answered", 10], ["recommend", "spoken", "unclear", 2],
        ["what_went_wrong", "spoken", "answered", 8], ["what_went_wrong", "typed", "answered", 4], ["what_went_wrong", "spoken", "declined", 2],
        ["visit_type", "spoken", "answered", 36], ["visit_type", "typed", "answered", 10], ["visit_type", "spoken", "unclear", 2], ["visit_type", "typed", "declined", 2],
      ],
      [
        // Aloud: 20 promoters, 12 passives and 8 detractors. In writing: 2, 2 and 6.
        ["recommend", "spoken", 10, 12], ["recommend", "spoken", 9, 8], ["recommend", "spoken", 8, 8], ["recommend", "spoken", 7, 4], ["recommend", "spoken", 6, 4], ["recommend", "spoken", 3, 4],
        ["recommend", "typed", 10, 1], ["recommend", "typed", 9, 1], ["recommend", "typed", 8, 2], ["recommend", "typed", 5, 4], ["recommend", "typed", 2, 2],
        ["visit_type", "spoken", "check_up", 18], ["visit_type", "spoken", "treatment", 15], ["visit_type", "spoken", "something_else", 3],
        ["visit_type", "typed", "check_up", 5], ["visit_type", "typed", "treatment", 3], ["visit_type", "typed", "something_else", 2],
      ],
      {
        what_went_wrong: [
          { responseId: surveyId("a3"), text: "The wait was forty minutes.", startedAt: "2026-11-30T21:15:00.000Z" },
          { responseId: surveyId("a1"), text: "Nobody told me the price first.", startedAt: "2026-11-24T16:05:00.000Z" },
        ],
      },
    ),
    ...values,
  });
}

/**
 * The visit survey's results while it has few responses: 13, all spoken, of
 * which 12 gave a score. Nothing is computed from so few.
 */
export function fewVisitResults(values: Partial<SurveyResultsData> = {}): SurveyResultsData {
  return surveyResults({
    counts: { completed: 10, partial: 2, declined: 1, started: 0, spoken: 13, typed: 0 },
    days: [{ day: "2026-11-30", spoken: 13, typed: 0 }],
    channels: [{ channel: "voice", responses: 13 }],
    receptionists: [{ ...SURVEY_LINE, responses: 13 }],
    signs: [{ id: null, label: "", code: null, responses: 13 }],
    languages: [{ language: "en", responses: 13 }],
    versions: [{ ...VISIT_VERSION, responses: 13 }],
    questions: questionResults(
      visitDraft(),
      [["recommend", "spoken", "answered", 12], ["visit_type", "spoken", "answered", 10]],
      [["recommend", "spoken", 10, 5], ["recommend", "spoken", 8, 4], ["recommend", "spoken", 4, 3], ["visit_type", "spoken", "check_up", 7], ["visit_type", "spoken", "treatment", 3]],
    ),
    ...values,
  });
}

/** One response to the visit survey: a finished phone call on the survey line that gave a 9 and came for a check-up. */
export function visitResponse(suffix: string, values: Partial<SurveyResponseData> = {}): SurveyResponseData {
  return {
    id: surveyId(suffix),
    versionId: VISIT_VERSION.id,
    version: VISIT_VERSION.version,
    channel: "voice",
    status: "completed",
    test: false,
    repeatOf: null,
    language: "en",
    startedAt: "2026-11-30T21:15:00.000Z",
    endedAt: "2026-11-30T21:18:00.000Z",
    receptionist: SURVEY_LINE,
    sign: null,
    callId: null,
    conversationId: null,
    followUp: null,
    contact: null,
    answers: [
      { questionKey: "recommend", status: "answered", value: 9, quote: "I'd say a nine", source: "voice" },
      { questionKey: "what_went_wrong", status: "not_asked", value: null, quote: null, source: "voice" },
      { questionKey: "visit_type", status: "answered", value: "check_up", quote: "Just my yearly exam", source: "voice" },
    ],
    cohorts: [],
    ...values,
  };
}

/** A page of the visit survey's responses, with the version they answered. */
export function visitResponsePage(responses: SurveyResponseData[], nextCursor: string | null = null, definition: SurveyDefinition = visitDraft()): SurveyResponsePageData {
  return { responses, versions: [{ ...VISIT_VERSION, definition }], nextCursor };
}
