// Reading a survey scenario's call, as a real survey call is read once it is
// over (docs/features/surveys.md, "Know how a response is settled"). After a
// run, the eval hands the call's turns, as the worker would have saved them,
// to the text model that reads a finished call (agent core's surveyFill.ts)
// and to the checks that decide what is kept (shared's surveys/fill.ts), and
// compares what was kept with what the scenario's caller answered. So a run
// shows whether a real model's reading gives the answers the caller gave,
// which the repository's tests, with a scripted model, can't.

import type { SurveyAnswerReader } from "@lobbystack/agent-core";
import { surveyFill, type SurveyAnswerValue, type SurveyDefinition, type SurveyFill, type SurveyFillTurn } from "@lobbystack/shared";

/** An answer in the caller's own words: any words count, since the transcript writes them its own way. */
export const WORDS = "the caller's own words";

/**
 * What a scenario's caller answered: each answered question's value, or
 * WORDS for an open question, and how far the survey got. A question that
 * isn't named was skipped, never asked, or cut short by the caller.
 */
export type ExpectedReading = { status: SurveyFill["status"]; answers: Readonly<Record<string, SurveyAnswerValue>> };

/** A run's reading: how far it says the survey got, how its entries fared in the checks, and where it differs from what the caller answered. */
export type SurveyRunReading = { status: SurveyFill["status"]; counts: SurveyFill["counts"]; language: string | null; differences: string[] };

const shown = (value: unknown) => JSON.stringify(value) ?? "nothing";

/**
 * Where what a reading kept differs from what the caller answered, a line for
 * each difference, none when the reading is right. A question the caller
 * didn't answer may be kept as skipped or unclear, but not as answered.
 */
export function surveyReadingDifferences(expected: ExpectedReading, fill: Pick<SurveyFill, "entries" | "status">): string[] {
  const differences: string[] = [];
  const kept = new Map(fill.entries.map((entry) => [entry.key, entry]));
  for (const [key, value] of Object.entries(expected.answers)) {
    const entry = kept.get(key);
    if (!entry) differences.push(`${key}: nothing was kept, the caller answered ${shown(value)}`);
    else if (entry.status !== "answered") differences.push(`${key}: kept as ${entry.status}, the caller answered ${shown(value)}`);
    else if (value === WORDS ? typeof entry.value !== "string" || !entry.value.trim() : shown(entry.value) !== shown(value)) differences.push(`${key}: kept ${shown(entry.value)}, the caller answered ${shown(value)}`);
  }
  for (const entry of fill.entries) {
    if (entry.status === "answered" && !(entry.key in expected.answers)) differences.push(`${entry.key}: kept ${shown(entry.value)}, which the caller never answered`);
  }
  if (fill.status !== expected.status) differences.push(`status: ${fill.status}, the survey got to ${expected.status}`);
  return differences;
}

/**
 * Reads one run's call as the worker's survey.fill job reads a finished call
 * (apps/worker/src/surveyFill.ts): one request to the model, then the checks.
 * The job asks no model about a caller who said and pressed nothing, which no
 * scenario's caller is. It throws when the model's request does.
 */
export async function readSurveyRun(reader: Pick<SurveyAnswerReader, "read">, input: { definition: SurveyDefinition; turns: readonly SurveyFillTurn[]; callDay: string; expected: ExpectedReading }): Promise<SurveyRunReading> {
  const reading = await reader.read({ definition: input.definition, turns: input.turns, callDay: input.callDay });
  const fill = surveyFill(input.definition, { said: input.turns.filter((turn) => turn.respondent).map((turn) => turn.text), proposals: reading.proposals, context: { today: input.callDay } });
  return { status: fill.status, counts: fill.counts, language: reading.language, differences: surveyReadingDifferences(input.expected, fill) };
}

/** One run's reading in a few words, for the eval's line of the run. */
export function describeSurveyReading(reading: SurveyRunReading): string {
  const { counts } = reading;
  const thrown = counts.unverified ? `, ${counts.unverified} thrown away for a quote the caller never said` : "";
  const summary = `${reading.status}, ${counts.answered} answered${thrown}`;
  return reading.differences.length ? `differs (${summary}): ${reading.differences.join("; ")}` : `right (${summary})`;
}
