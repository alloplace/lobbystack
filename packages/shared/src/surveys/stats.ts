// The arithmetic behind the results page, kept apart from the page and the
// database so that every number shown can be checked here: the recommend
// score, an average, how far either could be off by chance, and when a group
// is too small to say anything about.

/**
 * A group with fewer responses than this shows its count and nothing
 * computed from it: no percentage, score, average or comparison. Shares of a
 * handful of people swing by tens of points on one answer, and can point at
 * a person.
 */
export const SURVEY_SMALL_GROUP = 30;

/** Whether a group of this many responses is too small to compute from. */
export function surveyGroupIsSmall(responses: number): boolean {
  return responses < SURVEY_SMALL_GROUP;
}

/** Where a 0 to 10 recommend answer falls: 9 and 10 promote, 7 and 8 are passive, 0 to 6 detract. */
export type NpsGroup = "promoter" | "passive" | "detractor";

export function npsGroup(score: number): NpsGroup {
  return score >= 9 ? "promoter" : score >= 7 ? "passive" : "detractor";
}

export type NpsCounts = { promoters: number; passives: number; detractors: number };

export type NpsSummary = NpsCounts & {
  responses: number;
  /** Promoters minus detractors, as a share of all responses times 100: from -100 to 100. Null without responses. */
  score: number | null;
  /** How far the score could be from the true one, 19 times in 20, in points. Null without responses. */
  marginOfError: number | null;
};

// 95 of 100 samples fall within this many standard errors of the true value.
const Z_95 = 1.96;

function npsMoments(counts: NpsCounts): { responses: number; mean: number; variance: number } {
  const responses = counts.promoters + counts.passives + counts.detractors;
  if (!responses) return { responses, mean: 0, variance: 0 };
  const promoters = counts.promoters / responses;
  const detractors = counts.detractors / responses;
  const mean = promoters - detractors;
  // Each response scores 1, 0 or -1; this is the variance of that score.
  return { responses, mean, variance: promoters + detractors - mean * mean };
}

export function npsSummary(counts: NpsCounts): NpsSummary {
  const { responses, mean, variance } = npsMoments(counts);
  if (!responses) return { ...counts, responses, score: null, marginOfError: null };
  return { ...counts, responses, score: Math.round(mean * 100), marginOfError: Math.round(Z_95 * Math.sqrt(variance / responses) * 1000) / 10 };
}

/** Counts 0 to 10 answers into promoters, passives and detractors. */
export function npsCounts(scores: Iterable<number>): NpsCounts {
  const counts: NpsCounts = { promoters: 0, passives: 0, detractors: 0 };
  for (const score of scores) {
    const group = npsGroup(score);
    if (group === "promoter") counts.promoters += 1;
    else if (group === "passive") counts.passives += 1;
    else counts.detractors += 1;
  }
  return counts;
}

/**
 * What to make of the difference between two recommend scores, such as this
 * month's and last month's: "too_few" when either has fewer responses than
 * SURVEY_SMALL_GROUP, "within_chance" when samples this size differ by that
 * much 1 time in 20 or more with nothing changed, and "changed" otherwise.
 */
export type SurveyChange = "too_few" | "within_chance" | "changed";

export function npsChange(before: NpsCounts, after: NpsCounts): SurveyChange {
  const first = npsMoments(before);
  const second = npsMoments(after);
  if (surveyGroupIsSmall(first.responses) || surveyGroupIsSmall(second.responses)) return "too_few";
  const standardError = Math.sqrt(first.variance / first.responses + second.variance / second.responses);
  return Math.abs(second.mean - first.mean) > Z_95 * standardError ? "changed" : "within_chance";
}

export type MeanSummary = {
  responses: number;
  /** Null without responses. */
  mean: number | null;
  /** How far the average could be from the true one, 19 times in 20. Null with fewer than two responses. */
  marginOfError: number | null;
};

/** The average of a rating's or a number question's answers, from their count, sum and sum of squares, as a database query returns them. */
export function meanSummary(input: { count: number; sum: number; sumOfSquares: number }): MeanSummary {
  const { count, sum, sumOfSquares } = input;
  if (count <= 0) return { responses: 0, mean: null, marginOfError: null };
  const mean = sum / count;
  if (count < 2) return { responses: count, mean, marginOfError: null };
  // The sample variance; rounding can leave it a hair under zero.
  const variance = Math.max(0, (sumOfSquares - count * mean * mean) / (count - 1));
  return { responses: count, mean, marginOfError: Z_95 * Math.sqrt(variance / count) };
}

/** A share as a whole percentage, or null for a group too small to compute from. */
export function surveyShare(part: number, whole: number): number | null {
  return surveyGroupIsSmall(whole) || whole <= 0 ? null : Math.round((part / whole) * 100);
}
