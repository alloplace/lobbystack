import { surveyAnswerText, SURVEY_RESPONSES_MAX_PAGE_SIZE, type CsvCell, type SurveyQuestion } from "@lobbystack/shared";

import { fetchSurveyResponses, type SurveyResponseData, type SurveyResponsePageData, type SurveyResultsQuestionData } from "./survey-results-queries";

// A survey's responses as the rows of a spreadsheet: one row to a response,
// one column to a question. The list the page shows is read to its end, a
// page at a time, and the rows are built in the browser, so the export is
// exactly what the team member can open on the page: a respondent's contact
// details come only when they agreed to a follow-up.

/** The most responses one export holds. More than that is exported a period at a time. */
export const SURVEY_EXPORT_MAX_RESPONSES = 20_000;

type Version = SurveyResponsePageData["versions"][number];

/** The words an export is written in: its headings, and the values that aren't a respondent's own. */
export type SurveyExportWords = {
  columns: Record<"response" | "started" | "startedUtc" | "status" | "channel" | "language" | "version" | "receptionist" | "sign" | "test" | "repeat" | "cohorts" | "followUp" | "contactName" | "contactPhone" | "contactEmail", string>;
  yes: string;
  no: string;
  status: (status: SurveyResponseData["status"]) => string;
  channel: (channel: SurveyResponseData["channel"]) => string;
  language: (code: string) => string;
  /** A moment as the clock at the business shows it. */
  started: (moment: string) => string;
};

/** Everything an export is made of. */
export type SurveyExport = { responses: SurveyResponseData[]; versions: Version[]; complete: boolean };

/**
 * Reads the responses in view to the end of the list, or up to the most an
 * export holds, in which case `complete` says no. `onProgress` hears how many
 * have been read after each page.
 */
export async function readSurveyExport(businessId: string, surveyId: string, query: URLSearchParams, onProgress?: (read: number) => void): Promise<SurveyExport> {
  const responses: SurveyResponseData[] = [];
  const versions = new Map<string, Version>();
  let cursor: string | null = null;
  do {
    const page: SurveyResponsePageData = await fetchSurveyResponses(businessId, surveyId, query, { cursor, limit: SURVEY_RESPONSES_MAX_PAGE_SIZE });
    responses.push(...page.responses);
    for (const version of page.versions) versions.set(version.id, version);
    cursor = page.nextCursor;
    onProgress?.(responses.length);
  } while (cursor && responses.length < SURVEY_EXPORT_MAX_RESPONSES);
  return { responses: responses.slice(0, SURVEY_EXPORT_MAX_RESPONSES), versions: [...versions.values()], complete: !cursor && responses.length <= SURVEY_EXPORT_MAX_RESPONSES };
}

/** A column's heading for each question: its short name, with its key when two questions share the name. */
function questionHeadings(questions: readonly SurveyResultsQuestionData[]): string[] {
  const uses = new Map<string, number>();
  for (const question of questions) uses.set(question.label, (uses.get(question.label) ?? 0) + 1);
  return questions.map((question) => ((uses.get(question.label) ?? 0) > 1 ? `${question.label} (${question.key})` : question.label));
}

/** A question's choices under the names the results show them by, so that a renamed choice is one value in a column. */
function shownChoices(question: SurveyResultsQuestionData, asked: SurveyQuestion): Pick<SurveyQuestion, "choices"> {
  if (question.figures.kind !== "choices" || !asked.choices) return asked;
  const names = new Map(question.figures.choices.map((choice) => [choice.key, choice.label]));
  return { choices: asked.choices.map((choice) => ({ ...choice, label: names.get(choice.key) ?? choice.label })) };
}

function answerCell(question: SurveyResultsQuestionData, response: SurveyResponseData, version: Version | undefined, words: SurveyExportWords): CsvCell {
  const asked = version?.definition.questions.find((entry) => entry.key === question.key);
  const answer = response.answers.find((entry) => entry.questionKey === question.key);
  // An answer given while the question took another type of answer is no value of this column.
  if (!asked || asked.type !== question.type || !answer || answer.status !== "answered" || answer.value === null) return "";
  if (typeof answer.value === "number") return answer.value;
  if (typeof answer.value === "boolean") return answer.value ? words.yes : words.no;
  return surveyAnswerText(shownChoices(question, asked), answer.value);
}

/** What sets the cohorts a response is in apart in their one cell. A cohort's name is a line of the team's own, which may hold a comma. */
const COHORT_SEPARATOR = "; ";

/**
 * The export's rows, headings first. The questions are the results' own, in
 * their order: the current ones, then the ones the survey no longer asks. A
 * question a response wasn't asked, skipped or answered unclearly is empty.
 * With `cohorts`, as for a survey that has any, a column names the cohorts
 * each response is in.
 */
export function surveyExportRows(input: { questions: readonly SurveyResultsQuestionData[]; versions: readonly Version[]; responses: readonly SurveyResponseData[]; words: SurveyExportWords; cohorts?: boolean | undefined }): CsvCell[][] {
  const { questions, responses, words } = input;
  const versions = new Map(input.versions.map((version) => [version.id, version]));
  const { columns } = words;
  const yesNo = (value: boolean | null) => (value === null ? "" : value ? words.yes : words.no);
  const cohorts = (cell: CsvCell) => (input.cohorts ? [cell] : []);
  return [
    [columns.response, columns.started, columns.startedUtc, columns.status, columns.channel, columns.language, columns.version, columns.receptionist, columns.sign, columns.test, columns.repeat, ...cohorts(columns.cohorts), columns.followUp, columns.contactName, columns.contactPhone, columns.contactEmail, ...questionHeadings(questions)],
    ...responses.map((response) => [
      response.id,
      words.started(response.startedAt),
      response.startedAt,
      words.status(response.status),
      words.channel(response.channel),
      response.language ? words.language(response.language) : "",
      response.version,
      response.receptionist?.name ?? "",
      response.sign?.label ?? "",
      yesNo(response.test),
      yesNo(response.repeatOf !== null),
      ...cohorts(response.cohorts.map((cohort) => cohort.name).join(COHORT_SEPARATOR)),
      yesNo(response.followUp),
      response.contact?.name ?? "",
      response.contact?.phone ?? "",
      response.contact?.email ?? "",
      ...questions.map((question) => answerCell(question, response, versions.get(response.versionId), words)),
    ]),
  ];
}

/** The export's file name: the survey's name as a file can carry it, and the day at the business. */
export function surveyExportFileName(surveyName: string, today: string): string {
  // Letters and digits of any script stay: a file's name need not be Latin.
  const name = Array.from(surveyName.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()).slice(0, 60).join("").replace(/^-+|-+$/g, "");
  return `${name || "survey"}-responses-${today}.csv`;
}
