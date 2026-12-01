// What a survey's results say of each question, worked out from counts the
// database returns (docs/features/surveys.md). Kept apart from the page and
// the database, like stats.ts, so every number shown can be checked here.
//
// A survey is published again and again, and each response names the version
// it was asked. A question keeps its key from version to version, so its
// answers are counted together for as long as its type stays the same.
// Answers given while the key had another type are left out and counted
// apart, never mixed in: a 1 to 5 rating and a 0 to 10 score are not the same
// numbers.
//
// Fewer than SURVEY_SMALL_GROUP answers show their counts and nothing
// computed from them (stats.ts). A score also comes for spoken and for typed
// answers apart when a question has both, since people rate more kindly
// aloud than in writing.

import { SURVEY_NPS_MAX, SURVEY_NPS_MIN, SURVEY_RATING_MAX, SURVEY_RATING_MIN, type SurveyDefinition, type SurveyQuestion, type SurveyQuestionType } from "./definition";
import { meanSummary, npsGroup, npsSummary, surveyGroupIsSmall, surveyShare, type MeanSummary, type NpsCounts, type NpsSummary } from "./stats";

/** One published version of a survey: its number and the questions it asked. */
export type SurveyResultsVersion = { id: string; version: number; definition: SurveyDefinition };

/** How a response came in: a phone call, a call from a browser, or a website chat. */
export const surveyResponseChannels = ["voice", "web_voice", "web_chat"] as const;
export type SurveyResponseChannel = (typeof surveyResponseChannels)[number];

/** How an answer was given: aloud on a call, the keypad included, or typed in a chat. */
export const surveyAnswerModes = ["spoken", "typed"] as const;
export type SurveyAnswerMode = (typeof surveyAnswerModes)[number];

/** What a results filter names for the responses that came without a sign, or whose language isn't known. */
export const SURVEY_RESULTS_NONE = "none";
/** The longest period a results request may name: ten years of days. */
export const SURVEY_RESULTS_MAX_DAYS = 3660;
/** The most responses one page of a survey's list holds. */
export const SURVEY_RESPONSES_MAX_PAGE_SIZE = 200;

/** How a channel's answers are given: typed in a chat, spoken on either kind of call. */
export function surveyAnswerModeOf(channel: SurveyResponseChannel): SurveyAnswerMode {
  return channel === "web_chat" ? "typed" : "spoken";
}

/** How many responses to one version, given one way, left a question answered, unclear or skipped. */
export type SurveyStatusCount = { versionId: string; questionKey: string; mode: SurveyAnswerMode; status: "answered" | "unclear" | "declined"; count: number };

/**
 * How many answers to one version, given one way, had this value. A question
 * that takes several choices has a row for each choice picked, so its rows
 * add up to more than its answers. Open answers aren't counted by value.
 */
export type SurveyValueCount = { versionId: string; questionKey: string; mode: SurveyAnswerMode; value: string | number | boolean; count: number };

/** One choice of a question in the results. */
export type SurveyChoiceCount = {
  key: string;
  label: string;
  /** Answers that picked it. */
  count: number;
  /** Of the question's answers, the whole percentage that picked it. Null for a small group. */
  share: number | null;
  /** Whether the survey's current version still offers it. */
  offered: boolean;
};

/** What a question's answers come to, by the kind of question. */
export type SurveyFigures =
  /** A 0 to 10 score: how many gave each number, from 0, and the recommend score. */
  | { kind: "nps"; distribution: number[]; score: NpsSummary; byMode: Partial<Record<SurveyAnswerMode, NpsSummary>> }
  /** A 1 to 5 rating: how many gave each number, from 1, and the average. */
  | { kind: "rating"; distribution: number[]; average: MeanSummary; byMode: Partial<Record<SurveyAnswerMode, MeanSummary>> }
  /** A number: the average, and the lowest, the middle and the highest answer. */
  | { kind: "number"; average: MeanSummary; lowest: number | null; middle: number | null; highest: number | null }
  | { kind: "yes_no"; yes: number; no: number; yesShare: number | null }
  | { kind: "choices"; several: boolean; choices: SurveyChoiceCount[] }
  /** A date: how many answers fall in each month, as YYYY-MM, in order. */
  | { kind: "date"; months: Array<{ month: string; count: number }> }
  /** The respondent's own words, which are read and not counted. */
  | { kind: "text" };

export type SurveyQuestionResult = {
  key: string;
  /** The question's short name and wording, as the newest version that asks it has them. */
  label: string;
  ask: string;
  type: SurveyQuestionType;
  /** Whether the survey's current version asks it. */
  current: boolean;
  /** Responses that answered it, answered unclearly, or skipped it. One that never reached it counts nowhere. */
  answered: number;
  unclear: number;
  declined: number;
  /** Responses given while the question had another type, which the figures leave out. */
  otherType: number;
  /** Whether there are too few answers to compute from. */
  small: boolean;
  figures: SurveyFigures;
};

const wholeIn = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

/** A recommend score, without the score for a group too small to have one. */
function shownScore(counts: NpsCounts): NpsSummary {
  const summary = npsSummary(counts);
  return surveyGroupIsSmall(summary.responses) ? { ...summary, score: null, marginOfError: null } : summary;
}

/** An average, without the average for a group too small to have one. */
function shownAverage(values: ReadonlyArray<{ value: number; count: number }>): MeanSummary {
  let count = 0;
  let sum = 0;
  let sumOfSquares = 0;
  for (const entry of values) {
    count += entry.count;
    sum += entry.value * entry.count;
    sumOfSquares += entry.value * entry.value * entry.count;
  }
  return surveyGroupIsSmall(count) ? { responses: count, mean: null, marginOfError: null } : meanSummary({ count, sum, sumOfSquares });
}

/** The answer in the middle when they stand in order: half are at or below it. With an even number of answers, the lower of the two in the middle. */
function middleOf(values: ReadonlyArray<{ value: number; count: number }>): number | null {
  const sorted = [...values].sort((a, b) => a.value - b.value);
  const total = sorted.reduce((sum, entry) => sum + entry.count, 0);
  let seen = 0;
  for (const entry of sorted) {
    seen += entry.count;
    if (seen * 2 >= total) return entry.value;
  }
  return null;
}

type Counted = { value: string | number | boolean; count: number; mode: SurveyAnswerMode };

function scoreFigures(values: readonly Counted[]): SurveyFigures {
  const distribution = Array.from({ length: SURVEY_NPS_MAX - SURVEY_NPS_MIN + 1 }, () => 0);
  const counts = (mode?: SurveyAnswerMode): NpsCounts => {
    const result: NpsCounts = { promoters: 0, passives: 0, detractors: 0 };
    for (const entry of values) {
      if (!wholeIn(entry.value, SURVEY_NPS_MIN, SURVEY_NPS_MAX) || (mode && entry.mode !== mode)) continue;
      const group = npsGroup(entry.value);
      result[group === "promoter" ? "promoters" : group === "passive" ? "passives" : "detractors"] += entry.count;
    }
    return result;
  };
  for (const entry of values) if (wholeIn(entry.value, SURVEY_NPS_MIN, SURVEY_NPS_MAX)) distribution[entry.value - SURVEY_NPS_MIN]! += entry.count;
  const spoken = shownScore(counts("spoken"));
  const typed = shownScore(counts("typed"));
  return { kind: "nps", distribution, score: shownScore(counts()), byMode: spoken.responses && typed.responses ? { spoken, typed } : {} };
}

function ratingFigures(values: readonly Counted[]): SurveyFigures {
  const rated = values.flatMap((entry) => (wholeIn(entry.value, SURVEY_RATING_MIN, SURVEY_RATING_MAX) ? [{ value: entry.value, count: entry.count, mode: entry.mode }] : []));
  const distribution = Array.from({ length: SURVEY_RATING_MAX - SURVEY_RATING_MIN + 1 }, () => 0);
  for (const entry of rated) distribution[entry.value - SURVEY_RATING_MIN]! += entry.count;
  const spoken = shownAverage(rated.filter((entry) => entry.mode === "spoken"));
  const typed = shownAverage(rated.filter((entry) => entry.mode === "typed"));
  return { kind: "rating", distribution, average: shownAverage(rated), byMode: spoken.responses && typed.responses ? { spoken, typed } : {} };
}

function numberFigures(values: readonly Counted[]): SurveyFigures {
  const numbers = values.flatMap((entry) => (typeof entry.value === "number" && Number.isFinite(entry.value) ? [{ value: entry.value, count: entry.count }] : []));
  const average = shownAverage(numbers);
  const small = surveyGroupIsSmall(average.responses);
  return {
    kind: "number",
    average,
    lowest: small ? null : numbers.reduce((lowest, entry) => Math.min(lowest, entry.value), Infinity),
    middle: small ? null : middleOf(numbers),
    highest: small ? null : numbers.reduce((highest, entry) => Math.max(highest, entry.value), -Infinity),
  };
}

function yesNoFigures(values: readonly Counted[]): SurveyFigures {
  const count = (wanted: boolean) => values.reduce((sum, entry) => (entry.value === wanted ? sum + entry.count : sum), 0);
  const yes = count(true);
  const no = count(false);
  return { kind: "yes_no", yes, no, yesShare: surveyShare(yes, yes + no) };
}

/**
 * A question's choices with their counts: the ones its newest version offers,
 * in its order, then any that an earlier version offered and a response
 * picked, each under the name the newest version that had it gave it.
 */
function choiceFigures(question: SurveyQuestion, earlier: readonly SurveyQuestion[], values: readonly Counted[], answered: number): SurveyFigures {
  const picked = new Map<string, number>();
  for (const entry of values) if (typeof entry.value === "string") picked.set(entry.value, (picked.get(entry.value) ?? 0) + entry.count);
  const choices: SurveyChoiceCount[] = [];
  const listed = new Set<string>();
  const list = (key: string, label: string, offered: boolean) => {
    if (listed.has(key)) return;
    listed.add(key);
    const count = picked.get(key) ?? 0;
    choices.push({ key, label, count, share: surveyShare(count, answered), offered });
  };
  for (const choice of question.choices ?? []) list(choice.key, choice.label, true);
  for (const version of earlier) for (const choice of version.choices ?? []) if (picked.has(choice.key)) list(choice.key, choice.label, false);
  // A choice no version names can't be saved; one that is there anyway is shown under its key, not dropped.
  for (const key of picked.keys()) list(key, key, false);
  return { kind: "choices", several: question.type === "multiple_choice", choices };
}

function dateFigures(values: readonly Counted[]): SurveyFigures {
  const months = new Map<string, number>();
  for (const entry of values) {
    if (typeof entry.value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.value)) continue;
    const month = entry.value.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + entry.count);
  }
  return { kind: "date", months: [...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count })) };
}

/**
 * A survey's questions as its results list them, by key: the current
 * version's first, in its order, then the ones only earlier versions asked,
 * newest version first. A question is listed as the newest version that asks
 * it has it, the current one before any other. `current` is the version
 * conversations run now, or the newest when that isn't one of `versions`,
 * and `newestFirst` has it first. A cohort's rule names these questions too
 * (cohorts.ts), so a rule and the results never mean two different ones.
 */
export function surveyListedQuestions(versions: readonly SurveyResultsVersion[], currentVersionId?: string | null | undefined): { current: SurveyResultsVersion | undefined; newestFirst: SurveyResultsVersion[]; listed: Map<string, SurveyQuestion> } {
  const sorted = [...versions].sort((a, b) => b.version - a.version);
  const current = sorted.find((version) => version.id === currentVersionId) ?? sorted[0];
  const newestFirst = current ? [current, ...sorted.filter((version) => version !== current)] : [];
  const listed = new Map<string, SurveyQuestion>();
  for (const version of newestFirst) for (const question of version.definition.questions) if (!listed.has(question.key)) listed.set(question.key, question);
  return { current, newestFirst, listed };
}

/**
 * Each question's result, from the survey's versions and the counts of the
 * responses in view. The current version's questions come first, in its
 * order, then the ones only earlier versions asked, newest version first: a
 * question the survey no longer asks keeps the answers it got. A question is
 * shown as its newest version has it, and counts the answers of every
 * version in which it had that type.
 */
export function surveyQuestionResults(input: {
  versions: readonly SurveyResultsVersion[];
  /** The version conversations run now. The newest of `versions` when it isn't one of them. */
  currentVersionId?: string | null | undefined;
  statusCounts: readonly SurveyStatusCount[];
  valueCounts: readonly SurveyValueCount[];
}): SurveyQuestionResult[] {
  const { current, newestFirst, listed } = surveyListedQuestions(input.versions, input.currentVersionId);
  if (!current) return [];
  const asked = new Map(newestFirst.map((version) => [version.id, new Map(version.definition.questions.map((question) => [question.key, question]))]));

  return [...listed.values()].map((question) => {
    const sameType = (versionId: string) => asked.get(versionId)?.get(question.key)?.type === question.type;
    const result = { answered: 0, unclear: 0, declined: 0, otherType: 0 };
    for (const row of input.statusCounts) {
      if (row.questionKey !== question.key) continue;
      if (sameType(row.versionId)) result[row.status] += row.count;
      else result.otherType += row.count;
    }
    const values = input.valueCounts.filter((row) => row.questionKey === question.key && sameType(row.versionId));
    const earlier = newestFirst.flatMap((version) => {
      const other = asked.get(version.id)?.get(question.key);
      return other && other !== question && other.type === question.type ? [other] : [];
    });
    return {
      key: question.key,
      label: question.label,
      ask: question.ask,
      type: question.type,
      current: current.definition.questions.includes(question),
      ...result,
      small: surveyGroupIsSmall(result.answered),
      figures: figuresOf(question, earlier, values, result.answered),
    };
  });
}

function figuresOf(question: SurveyQuestion, earlier: readonly SurveyQuestion[], values: readonly Counted[], answered: number): SurveyFigures {
  switch (question.type) {
    case "nps": return scoreFigures(values);
    case "rating": return ratingFigures(values);
    case "number": return numberFigures(values);
    case "yes_no": return yesNoFigures(values);
    case "single_choice":
    case "multiple_choice": return choiceFigures(question, earlier, values, answered);
    case "date": return dateFigures(values);
    case "text": return { kind: "text" };
  }
}

/** How many responses got how far. `started` ones are still under way, or were never read. */
export type SurveyResponseCounts = { completed: number; partial: number; declined: number; started: number };

export type SurveyResponseFigures = SurveyResponseCounts & {
  total: number;
  /** Responses that answered at least one question. */
  tookPart: number;
  /** Of the responses that are over, the whole percentage that took part. Null for a small group. */
  tookPartShare: number | null;
  /** Of the responses that took part, the whole percentage that reached the end. Null for a small group. */
  completedShare: number | null;
};

/** The responses in view: how many, how many took part, and how many of those finished. */
export function surveyResponseFigures(counts: SurveyResponseCounts): SurveyResponseFigures {
  const tookPart = counts.completed + counts.partial;
  return {
    ...counts,
    total: tookPart + counts.declined + counts.started,
    tookPart,
    tookPartShare: surveyShare(tookPart, tookPart + counts.declined),
    completedShare: surveyShare(counts.completed, tookPart),
  };
}

/** One day's responses, spoken and typed. The day is a date as YYYY-MM-DD where the business is. */
export type SurveyDayCount = { day: string; spoken: number; typed: number };

/** What one point of the trend covers. A week starts on its Sunday, as on the Analytics page. */
export type SurveyTrendStep = "day" | "week" | "month";

/** The responses over time as a chart draws them: one point for each step, named by its first day. */
export type SurveyTrend = { step: SurveyTrendStep; points: Array<{ start: string; spoken: number; typed: number }> };

/** The longest stretch drawn day by day, in days, and week by week, in weeks. A longer one is drawn month by month. */
export const SURVEY_TREND_MAX_DAYS = 92;
export const SURVEY_TREND_MAX_WEEKS = 104;

const DAY_MS = 86_400_000;
const dayNumber = (day: string): number => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS) : Number.NaN);
const dayOf = (number: number): string => new Date(number * DAY_MS).toISOString().slice(0, 10);
// Day 0, the first of January 1970, was a Thursday.
const daysSinceSunday = (number: number): number => (((number + 4) % 7) + 7) % 7;

/**
 * The days with responses as a series for a chart, from `from` to `to`: every
 * day, week or month between them, with zeros where nothing came in, so a
 * quiet stretch shows as one and isn't closed up. Days outside the two are
 * left out. A first week or month that starts before `from` holds only the
 * days from `from` on.
 */
export function surveyTrend(days: readonly SurveyDayCount[], range: { from: string; to: string }): SurveyTrend {
  const first = dayNumber(range.from);
  const last = Math.max(first, dayNumber(range.to));
  const span = last - first + 1;
  const step: SurveyTrendStep = !(span > SURVEY_TREND_MAX_DAYS) ? "day" : span <= SURVEY_TREND_MAX_WEEKS * 7 ? "week" : "month";
  const startOf = (day: number): string => (step === "day" ? dayOf(day) : step === "week" ? dayOf(day - daysSinceSunday(day)) : `${dayOf(day).slice(0, 7)}-01`);
  const points = new Map<string, { start: string; spoken: number; typed: number }>();
  for (let day = first; day <= last; day += 1) {
    const start = startOf(day);
    if (!points.has(start)) points.set(start, { start, spoken: 0, typed: 0 });
  }
  for (const entry of days) {
    const day = dayNumber(entry.day);
    const point = day >= first && day <= last ? points.get(startOf(day)) : undefined;
    if (!point) continue;
    point.spoken += entry.spoken;
    point.typed += entry.typed;
  }
  return { step, points: [...points.values()] };
}
