import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";

import { businesses, contacts, entryLinks, receptionistProfiles, surveyAnswers, surveyCohorts, surveyResponseCohorts, surveyVersions, surveys, type DatabaseTransaction } from "@lobbystack/db";
import {
  isSurveyDate,
  isUuid,
  normalizeSpokenLanguage,
  readSurveyDefinition,
  SURVEY_RESPONSES_MAX_PAGE_SIZE,
  SURVEY_RESULTS_MAX_DAYS,
  SURVEY_RESULTS_NONE,
  surveyAnswerModes,
  surveyAnswerSources,
  surveyAnswerStatuses,
  surveyQuestionResults,
  surveyResponseChannels,
  surveyResponseFigures,
  type SurveyAnswerMode,
  type SurveyAnswerSource,
  type SurveyAnswerStatus,
  type SurveyAnswerValue,
  type SurveyDayCount,
  type SurveyKind,
  type SurveyQuestionResult,
  type SurveyResponseChannel,
  type SurveyResponseFigures,
  type SurveyResultsVersion,
  type SurveyStatus,
  type SurveyStatusCount,
  type SurveyValueCount,
} from "@lobbystack/shared";

import { failure } from "../requestHelpers";
import type { SurveyResponseStatus } from "./surveyAnswers";

// What a survey's responses come to (docs/features/surveys.md): the counts
// behind the results page, and the responses themselves, newest first. The
// database counts, and shared's surveys/results.ts turns the counts into each
// question's figures, so every number shown can be checked there.
//
// Everything is read from the responses and their answers as they stand, in
// the caller's transaction. A day is a day where the business is. The team's
// own test conversations are left out unless they are asked for, and so are
// repeats: the responses of a person whose other response already counts
// within the survey's days (surveyRepeats.ts).
//
// Every row read passes its table's tenant policy, whose membership check
// runs once for each row, about 20 microseconds. So the results are counted
// in two passes, one over the responses and one over their answers, however
// many numbers come out of them: 5,000 responses with 30,000 answers take
// under a second. A survey with cohorts adds a third, over the responses'
// places in them: a fifth of a second for 6,600 places. A daily rollup is the
// step for more than that.
//
// Callers authorize: results are for anyone on the team.

/** Which of a survey's responses are in view. */
export type SurveyResultsFilter = {
  /** The first and the last day in view, as YYYY-MM-DD where the business is. Without one, nothing limits that side. */
  from?: string | undefined;
  to?: string | undefined;
  channel?: SurveyResponseChannel | undefined;
  receptionistId?: string | undefined;
  /** A QR link's id, or "none" for the responses no sign brought. */
  signId?: string | undefined;
  /** A language's code, or "none" for the responses whose language isn't known. */
  language?: string | undefined;
  /** A cohort's id: only the responses in it. */
  cohortId?: string | undefined;
  /** Also the team's own test conversations, which are left out otherwise. */
  includeTests?: boolean | undefined;
  /** Also the repeats, which are left out otherwise: a person counts once within the survey's days. */
  includeRepeats?: boolean | undefined;
};

/** How many of an open question's latest answers come with the results. */
export const SURVEY_RESULTS_LATEST_ANSWERS = 5;
/** Responses on a page of the list, unless the request says. SURVEY_RESPONSES_MAX_PAGE_SIZE is the most. */
export const SURVEY_RESPONSES_PAGE_SIZE = 50;

const invalid = (message: string, code: string) => failure(message, 400, code);

/**
 * Reads a results filter from a request's query: `from` and `to` as
 * YYYY-MM-DD, `channel`, `receptionist`, `sign` and `language` (a value or
 * "none" for the last two), `cohort`, `tests=1` to include test
 * conversations, and `repeats=1` to include repeat responses.
 * Throws a 400 error naming the first one that is wrong.
 */
export function readSurveyResultsFilter(query: URLSearchParams): SurveyResultsFilter {
  const given = (name: string) => {
    const value = query.get(name)?.trim();
    return value ? value : undefined;
  };
  const day = (name: "from" | "to") => {
    const value = given(name);
    if (value !== undefined && !isSurveyDate(value)) throw invalid(`${name} must be a date as YYYY-MM-DD.`, "invalid_period");
    return value;
  };
  const from = day("from");
  const to = day("to");
  if (from && to) {
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
    if (days < 1) throw invalid("from must not be after to.", "invalid_period");
    if (days > SURVEY_RESULTS_MAX_DAYS) throw invalid(`A period can be up to ${SURVEY_RESULTS_MAX_DAYS} days.`, "invalid_period");
  }
  const channel = given("channel");
  if (channel !== undefined && !(surveyResponseChannels as readonly string[]).includes(channel)) throw invalid(`channel must be one of ${surveyResponseChannels.join(", ")}.`, "invalid_channel");
  const receptionistId = given("receptionist")?.toLowerCase();
  if (receptionistId !== undefined && !isUuid(receptionistId)) throw invalid("receptionist must be a receptionist's id.", "invalid_receptionist");
  const signId = given("sign")?.toLowerCase();
  if (signId !== undefined && signId !== SURVEY_RESULTS_NONE && !isUuid(signId)) throw invalid(`sign must be a QR link's id, or ${SURVEY_RESULTS_NONE}.`, "invalid_sign");
  const asked = given("language")?.toLowerCase();
  const language = asked === undefined || asked === SURVEY_RESULTS_NONE ? asked : normalizeSpokenLanguage(asked);
  if (language === null) throw invalid(`language must be a language code such as en, or ${SURVEY_RESULTS_NONE}.`, "invalid_language");
  const cohortId = given("cohort")?.toLowerCase();
  if (cohortId !== undefined && !isUuid(cohortId)) throw invalid("cohort must be a cohort's id.", "invalid_cohort");
  const tests = given("tests");
  if (tests !== undefined && tests !== "1" && tests !== "0") throw invalid("tests must be 1 or 0.", "invalid_tests");
  const repeats = given("repeats");
  if (repeats !== undefined && repeats !== "1" && repeats !== "0") throw invalid("repeats must be 1 or 0.", "invalid_repeats");
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(channel ? { channel: channel as SurveyResponseChannel } : {}),
    ...(receptionistId ? { receptionistId } : {}),
    ...(signId ? { signId } : {}),
    ...(language ? { language } : {}),
    ...(cohortId ? { cohortId } : {}),
    ...(tests === "1" ? { includeTests: true } : {}),
    ...(repeats === "1" ? { includeRepeats: true } : {}),
  };
}

/** The survey the results are of, as its page names it. */
export type SurveyResultsSurvey = { id: string; name: string; kind: SurveyKind; status: SurveyStatus; currentVersionId: string | null };

type Scope = { businessId: string; surveyId: string; zone: string; filter: SurveyResultsFilter };

/**
 * The survey with the time zone its days are counted in: the business's, or
 * UTC when PostgreSQL doesn't know that zone, so a business whose zone is
 * newer than the database's list still gets its results.
 */
async function readSurvey(tx: DatabaseTransaction, input: { businessId: string; surveyId: string }): Promise<{ survey: SurveyResultsSurvey; zone: string; today: string } | null> {
  if (!isUuid(input.surveyId)) return null;
  const zone = sql<string>`coalesce((select known.name from pg_catalog.pg_timezone_names known where lower(known.name) = lower(${businesses.timezone}) limit 1), 'UTC')`;
  const [row] = await tx
    .select({ id: surveys.id, name: surveys.name, kind: surveys.kind, status: surveys.status, currentVersionId: surveys.currentVersionId, zone })
    .from(surveys)
    .innerJoin(businesses, eq(businesses.id, surveys.businessId))
    .where(and(eq(surveys.businessId, input.businessId), eq(surveys.id, input.surveyId)))
    .limit(1);
  if (!row) return null;
  const { zone: known, ...survey } = row;
  const [clock] = (await tx.execute<{ today: string }>(sql`select to_char((now() at time zone ${known}::text)::date, 'YYYY-MM-DD') as today`)).rows;
  return { survey, zone: known, today: clock!.today };
}

// The conditions below are written for a query that reads public.survey_responses as r.

/** The survey's responses that started on the days in view. A day runs from midnight to midnight where the business is. */
function inPeriod({ businessId, surveyId, zone, filter }: Scope): SQL {
  const parts: SQL[] = [sql`r.business_id = ${businessId}::uuid`, sql`r.survey_id = ${surveyId}::uuid`];
  if (filter.from) parts.push(sql`r.started_at >= (${filter.from}::date::timestamp at time zone ${zone}::text)`);
  if (filter.to) parts.push(sql`r.started_at < ((${filter.to}::date + 1)::timestamp at time zone ${zone}::text)`);
  return sql.join(parts, sql` and `);
}

/** Whether a response counts at all: every one but the team's own tests and the repeats, unless the filter asks for those too. */
function counted(filter: SurveyResultsFilter): SQL {
  const parts: SQL[] = [sql`true`];
  if (!filter.includeTests) parts.push(sql`not r.is_test`);
  if (!filter.includeRepeats) parts.push(sql`r.repeat_of is null`);
  return sql.join(parts, sql` and `);
}

/** What the filter chose among the responses of the period: a channel, a receptionist, a sign, a language, a cohort. */
function chosen(filter: SurveyResultsFilter): SQL {
  const parts: SQL[] = [sql`true`];
  if (filter.channel) parts.push(sql`r.channel = ${filter.channel}`);
  if (filter.receptionistId) parts.push(sql`r.receptionist_id = ${filter.receptionistId}::uuid`);
  if (filter.signId) parts.push(filter.signId === SURVEY_RESULTS_NONE ? sql`r.entry_link_id is null` : sql`r.entry_link_id = ${filter.signId}::uuid`);
  if (filter.language) parts.push(filter.language === SURVEY_RESULTS_NONE ? sql`r.language is null` : sql`r.language = ${filter.language}`);
  if (filter.cohortId) parts.push(sql`exists (select 1 from public.survey_response_cohorts m where m.business_id = r.business_id and m.response_id = r.id and m.cohort_id = ${filter.cohortId}::uuid)`);
  return sql.join(parts, sql` and `);
}

/** The responses in view: of the period, counted, and chosen. */
function inView(scope: Scope): SQL {
  return sql`${inPeriod(scope)} and ${counted(scope.filter)} and ${chosen(scope.filter)}`;
}

/** Spoken on either kind of call, typed in a chat (surveyAnswerModeOf). */
const MODE = sql`case when r.channel = 'web_chat' then 'typed' else 'spoken' end`;

/** A moment as ISO text to the microsecond, which is what the database keeps and a Date doesn't. */
const microseconds = (column: SQL) => sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const dateOf = (text: string) => new Date(`${text.slice(0, 23)}Z`);

type ResponseCountRow = {
  kind: "channel" | "receptionist" | "sign" | "language" | "status" | "day" | "version" | "all";
  key: string | null;
  mode: SurveyAnswerMode | null;
  /** Responses of the period that count: what a filter can choose from. */
  offered: number;
  /** Of those, the ones in view. */
  shown: number;
  /** Test conversations of the period. */
  tests: number;
  /** Repeat responses of the period. */
  repeats: number;
};

/**
 * One pass over the period's responses that counts them every way the page
 * shows: by channel, receptionist, sign and language, each with how many the
 * period has and how many are in view, and the ones in view by status, by
 * day and by version.
 */
async function countResponses(tx: DatabaseTransaction, scope: Scope): Promise<ResponseCountRow[]> {
  return (await tx.execute<ResponseCountRow>(sql`
    select
      case when grouping(v.channel) = 0 then 'channel' when grouping(v.receptionist_id) = 0 then 'receptionist' when grouping(v.entry_link_id) = 0 then 'sign'
        when grouping(v.language) = 0 then 'language' when grouping(v.status) = 0 then 'status' when grouping(v.day) = 0 then 'day'
        when grouping(v.version_id) = 0 then 'version' else 'all' end as kind,
      case when grouping(v.channel) = 0 then v.channel when grouping(v.receptionist_id) = 0 then v.receptionist_id::text when grouping(v.entry_link_id) = 0 then v.entry_link_id::text
        when grouping(v.language) = 0 then v.language when grouping(v.status) = 0 then v.status when grouping(v.day) = 0 then to_char(v.day, 'YYYY-MM-DD')
        when grouping(v.version_id) = 0 then v.version_id::text end as key,
      v.mode,
      count(*) filter (where v.counted)::int as offered,
      count(*) filter (where v.shown)::int as shown,
      count(*) filter (where v.is_test)::int as tests,
      count(*) filter (where v.is_repeat)::int as repeats
    from (
      select r.channel::text as channel, r.receptionist_id, r.entry_link_id, r.language::text as language, r.status::text as status,
        (r.started_at at time zone ${scope.zone}::text)::date as day, r.survey_version_id as version_id, ${MODE} as mode, r.is_test, r.repeat_of is not null as is_repeat,
        (${counted(scope.filter)}) as counted, (${counted(scope.filter)} and ${chosen(scope.filter)}) as shown
      from public.survey_responses r
      where ${inPeriod(scope)}
    ) v
    group by grouping sets ((v.channel), (v.receptionist_id), (v.entry_link_id), (v.language), (v.status, v.mode), (v.day, v.mode), (v.version_id), ())
  `)).rows;
}

/** The versions named, with the questions each asked. */
async function readVersions(tx: DatabaseTransaction, input: { businessId: string; surveyId: string; versionIds: readonly string[] }): Promise<SurveyResultsVersion[]> {
  const ids = [...new Set(input.versionIds)];
  if (!ids.length) return [];
  const rows = await tx
    .select({ id: surveyVersions.id, version: surveyVersions.version, definition: surveyVersions.definition })
    .from(surveyVersions)
    .where(and(eq(surveyVersions.businessId, input.businessId), eq(surveyVersions.surveyId, input.surveyId), inArray(surveyVersions.id, ids)));
  return rows.map((row) => ({ id: row.id, version: row.version, definition: readSurveyDefinition(row.definition) })).sort((a, b) => b.version - a.version);
}

type AnswerCounts = {
  statuses: Array<{ versionId: string; questionKey: string; mode: string; status: string; count: number }>;
  values: Array<{ versionId: string; questionKey: string; mode: string; value: unknown; count: number }>;
  latest: Array<{ questionKey: string; responseId: string; text: string; startedAt: string }>;
};

/**
 * One pass over the answers of the responses in view. It counts them by
 * version, question, how they were given and what became of them; counts the
 * answered ones by value, a choice at a time where a question takes several;
 * and takes each open question's latest answers. Open answers are read, not
 * counted, so the questions in `open`, each in the version that asked it as
 * one, are left out of the count by value and are the only ones read.
 */
async function countAnswers(tx: DatabaseTransaction, scope: Scope, open: ReadonlyArray<{ v: string; k: string }>): Promise<AnswerCounts> {
  const [row] = (await tx.execute<AnswerCounts>(sql`
    with picked as materialized (
      select r.id as response_id, r.survey_version_id as version_id, r.started_at, ${MODE} as mode, a.question_key as key, a.status::text as status, a.value
      from public.survey_responses r
      join public.survey_answers a on a.business_id = r.business_id and a.response_id = r.id
      where ${inView(scope)} and a.status <> 'not_asked'
    ), open_questions as materialized (
      select o.v, o.k from jsonb_to_recordset(${JSON.stringify(open)}::jsonb) as o(v uuid, k text)
    ), statuses as (
      select p.version_id as "versionId", p.key as "questionKey", p.mode, p.status, count(*)::int as count
      from picked p
      group by p.version_id, p.key, p.mode, p.status
    ), valued as (
      select p.version_id as "versionId", p.key as "questionKey", p.mode, e.value, count(*)::int as count
      from picked p
      cross join lateral jsonb_array_elements(case when jsonb_typeof(p.value) = 'array' then p.value else jsonb_build_array(p.value) end) as e(value)
      where p.status = 'answered' and not exists (select 1 from open_questions o where o.v = p.version_id and o.k = p.key)
      group by p.version_id, p.key, p.mode, e.value
    ), latest as (
      select ranked.key as "questionKey", ranked.response_id as "responseId", ranked.text, ${microseconds(sql`ranked.started_at`)} as "startedAt", ranked.place
      from (
        select p.key, p.response_id, p.started_at, p.value #>> '{}' as text, row_number() over (partition by p.key order by p.started_at desc, p.response_id desc) as place
        from picked p
        where p.status = 'answered' and jsonb_typeof(p.value) = 'string' and exists (select 1 from open_questions o where o.v = p.version_id and o.k = p.key)
      ) ranked
      where ranked.place <= ${SURVEY_RESULTS_LATEST_ANSWERS}
    )
    select
      (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from statuses s) as statuses,
      (select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb) from valued v) as "values",
      (select coalesce(jsonb_agg(to_jsonb(l) - 'place' order by l."questionKey", l.place), '[]'::jsonb) from latest l) as latest
  `)).rows;
  return row ?? { statuses: [], values: [], latest: [] };
}

const isMode = (value: unknown): value is SurveyAnswerMode => (surveyAnswerModes as readonly unknown[]).includes(value);
const isCountedStatus = (value: unknown): value is SurveyStatusCount["status"] => value === "answered" || value === "unclear" || value === "declined";
const isCountedValue = (value: unknown): value is SurveyValueCount["value"] => typeof value === "string" || typeof value === "number" || typeof value === "boolean";

/** A question's result with, for an open question, its latest answers, newest first. */
export type SurveyResultsQuestion = SurveyQuestionResult & { latest: Array<{ responseId: string; text: string; startedAt: Date }> };

/** One value a filter can choose, with how many of the responses in view have it. */
type Counted<T> = T & { responses: number };

export type SurveyResults = {
  survey: SurveyResultsSurvey;
  /** The time zone the days are counted in, and today's date there. */
  timezone: string;
  today: string;
  /** How many responses are in view, how far they got, and how many were spoken and typed. */
  responses: SurveyResponseFigures & Record<SurveyAnswerMode, number>;
  /** Test conversations in the period, whether or not they are in view. */
  tests: number;
  /** Repeat responses in the period, whether or not they are in view: a person's other responses within the days their survey counts them once. */
  repeats: number;
  /** The days in view that have responses, oldest first. */
  days: SurveyDayCount[];
  /**
   * What the period's responses can be told apart by, each with how many of
   * the responses in view it has: none when another choice of the filter
   * leaves it out. A sign without an id stands for the responses no sign
   * brought, and a language of null for the ones whose language isn't known.
   */
  channels: Array<Counted<{ channel: SurveyResponseChannel }>>;
  receptionists: Array<Counted<{ id: string; name: string }>>;
  signs: Array<Counted<{ id: string | null; label: string; code: string | null }>>;
  languages: Array<Counted<{ language: string | null }>>;
  /** The versions the responses in view answered, newest first. */
  versions: Array<Counted<{ id: string; version: number }>>;
  /** The survey's cohorts, in the order they were added, each with how many of the responses in view are in it. */
  cohorts: Array<Counted<{ id: string; name: string }>>;
  questions: SurveyResultsQuestion[];
};

/**
 * A survey's results for the responses in view, or null for a survey the
 * business doesn't have. An unpublished survey has none, and gives zeros.
 */
export async function getSurveyResultsInTransaction(tx: DatabaseTransaction, input: { businessId: string; surveyId: string; filter?: SurveyResultsFilter | undefined }): Promise<SurveyResults | null> {
  const found = await readSurvey(tx, input);
  if (!found) return null;
  const { survey, zone, today } = found;
  const scope: Scope = { businessId: input.businessId, surveyId: survey.id, zone, filter: input.filter ?? {} };

  const counts = await countResponses(tx, scope);
  const of = (kind: ResponseCountRow["kind"]) => counts.filter((row) => row.kind === kind);
  const shown = (rows: ResponseCountRow[], pick: (row: ResponseCountRow) => boolean) => rows.reduce((sum, row) => (pick(row) ? sum + row.shown : sum), 0);

  const statuses = of("status");
  const responses = {
    ...surveyResponseFigures({
      completed: shown(statuses, (row) => row.key === "completed"),
      partial: shown(statuses, (row) => row.key === "partial"),
      declined: shown(statuses, (row) => row.key === "declined"),
      started: shown(statuses, (row) => row.key === "started"),
    }),
    spoken: shown(statuses, (row) => row.mode === "spoken"),
    typed: shown(statuses, (row) => row.mode === "typed"),
  };

  const byDay = new Map<string, SurveyDayCount>();
  for (const row of of("day")) {
    if (!row.key || !isMode(row.mode) || !row.shown) continue;
    const day = byDay.get(row.key) ?? { day: row.key, spoken: 0, typed: 0 };
    day[row.mode] += row.shown;
    byDay.set(row.key, day);
  }

  const inViewVersions = of("version").filter((row) => row.key && row.shown);
  const versions = await readVersions(tx, { ...scope, versionIds: [...inViewVersions.flatMap((row) => (row.key ? [row.key] : [])), ...(survey.currentVersionId ? [survey.currentVersionId] : [])] });
  const open = versions.flatMap((version) => version.definition.questions.flatMap((question) => (question.type === "text" ? [{ v: version.id, k: question.key }] : [])));
  const answers = responses.total ? await countAnswers(tx, scope, open) : { statuses: [], values: [], latest: [] };
  const questions = surveyQuestionResults({
    versions,
    currentVersionId: survey.currentVersionId,
    statusCounts: answers.statuses.flatMap((row) => (isMode(row.mode) && isCountedStatus(row.status) ? [{ ...row, mode: row.mode, status: row.status }] : [])),
    valueCounts: answers.values.flatMap((row) => (isMode(row.mode) && isCountedValue(row.value) ? [{ ...row, mode: row.mode, value: row.value }] : [])),
  }).map((question) => ({
    ...question,
    latest: question.type === "text" ? answers.latest.filter((row) => row.questionKey === question.key).map((row) => ({ responseId: row.responseId, text: row.text, startedAt: dateOf(row.startedAt) })) : [],
  }));

  const offered = (kind: ResponseCountRow["kind"]) => of(kind).filter((row) => row.offered > 0);
  const receptionistRows = offered("receptionist").filter((row) => row.key);
  const signRows = offered("sign");
  const receptionistNames = await readReceptionistNames(tx, scope.businessId, receptionistRows.map((row) => row.key!));
  const signNames = await readSigns(tx, scope.businessId, signRows.flatMap((row) => (row.key ? [row.key] : [])));
  const versionNumber = new Map(versions.map((version) => [version.id, version.version]));

  return {
    survey,
    timezone: zone,
    today,
    responses,
    tests: of("all")[0]?.tests ?? 0,
    repeats: of("all")[0]?.repeats ?? 0,
    days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
    channels: surveyResponseChannels.flatMap((channel) => {
      const row = offered("channel").find((entry) => entry.key === channel);
      return row ? [{ channel, responses: row.shown }] : [];
    }),
    receptionists: receptionistRows
      .map((row) => ({ id: row.key!, name: receptionistNames.get(row.key!) ?? "", responses: row.shown }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    signs: signRows
      .map((row) => ({ id: row.key, label: (row.key ? signNames.get(row.key)?.label : undefined) ?? "", code: (row.key ? signNames.get(row.key)?.code : undefined) ?? null, responses: row.shown }))
      // The responses no sign brought come last, whatever their number.
      .sort((a, b) => Number(a.id === null) - Number(b.id === null) || b.responses - a.responses || a.label.localeCompare(b.label) || (a.id ?? "").localeCompare(b.id ?? "")),
    languages: offered("language")
      .map((row) => ({ language: row.key, responses: row.shown }))
      .sort((a, b) => Number(a.language === null) - Number(b.language === null) || b.responses - a.responses || (a.language ?? "").localeCompare(b.language ?? "")),
    versions: inViewVersions
      .flatMap((row) => (row.key && versionNumber.has(row.key) ? [{ id: row.key, version: versionNumber.get(row.key)!, responses: row.shown }] : []))
      .sort((a, b) => b.version - a.version),
    cohorts: await countCohorts(tx, scope),
    questions,
  };
}

/**
 * The survey's cohorts, in the order they were added, each with how many of
 * the responses in view are in it: with a cohort chosen, the others show how
 * far they overlap it. A survey without cohorts costs one look in an index.
 */
async function countCohorts(tx: DatabaseTransaction, scope: Scope): Promise<SurveyResults["cohorts"]> {
  const cohorts = await tx.select({ id: surveyCohorts.id, name: surveyCohorts.name }).from(surveyCohorts)
    .where(and(eq(surveyCohorts.businessId, scope.businessId), eq(surveyCohorts.surveyId, scope.surveyId)))
    .orderBy(asc(surveyCohorts.createdAt), asc(surveyCohorts.id));
  if (!cohorts.length) return [];
  const counts = (await tx.execute<{ id: string; responses: number }>(sql`
    select m.cohort_id as id, count(*)::int as responses
    from public.survey_responses r
    join public.survey_response_cohorts m on m.business_id = r.business_id and m.response_id = r.id
    where ${inView(scope)}
    group by m.cohort_id
  `)).rows;
  const inCohort = new Map(counts.map((row) => [row.id, row.responses]));
  return cohorts.map((cohort) => ({ ...cohort, responses: inCohort.get(cohort.id) ?? 0 }));
}

/** The names of the receptionists named, archived ones too: a response keeps the receptionist that ran it. */
async function readReceptionistNames(tx: DatabaseTransaction, businessId: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await tx.select({ id: receptionistProfiles.id, name: receptionistProfiles.name }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, businessId), inArray(receptionistProfiles.id, [...new Set(ids)])));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** The labels and codes of the QR links named, paused ones too. */
async function readSigns(tx: DatabaseTransaction, businessId: string, ids: readonly string[]): Promise<Map<string, { label: string; code: string }>> {
  if (!ids.length) return new Map();
  const rows = await tx.select({ id: entryLinks.id, label: entryLinks.label, code: entryLinks.code }).from(entryLinks)
    .where(and(eq(entryLinks.businessId, businessId), inArray(entryLinks.id, [...new Set(ids)])));
  return new Map(rows.map((row) => [row.id, { label: row.label, code: row.code }]));
}

/** One question's place in a response, as the list gives it. */
export type SurveyResponseAnswer = { questionKey: string; status: SurveyAnswerStatus; value: SurveyAnswerValue | null; quote: string | null; source: SurveyAnswerSource };

/** One response, as the list gives it. */
export type SurveyResponseItem = {
  id: string;
  /** The version whose questions it answered. */
  versionId: string;
  version: number | null;
  channel: SurveyResponseChannel;
  status: SurveyResponseStatus;
  test: boolean;
  /** For a repeat, the response of the same person that counts in its place, and when that one started. Null for a response that counts. */
  repeatOf: { id: string; startedAt: Date } | null;
  language: string | null;
  startedAt: Date;
  endedAt: Date | null;
  receptionist: { id: string; name: string } | null;
  sign: { id: string; label: string; code: string } | null;
  /** The call and the conversation it came from, while they are kept. */
  callId: string | null;
  conversationId: string | null;
  /**
   * Whether the respondent agreed to be contacted about their answers: true
   * or false as they answered the survey's question for it, null when the
   * survey has none or it wasn't answered.
   */
  followUp: boolean | null;
  /** Who to contact, for a respondent who agreed and whose conversation knows them. The list names nobody else: without that yes, a response shows its call or chat and never a name or a number. */
  contact: { id: string; name: string | null; phone: string | null; email: string | null } | null;
  /** The answers, in the order the version asks its questions. */
  answers: SurveyResponseAnswer[];
  /** The cohorts it is in, in the order they were added, each with the comparisons that put it there. */
  cohorts: Array<{ id: string; name: string; reason: string }>;
};

export type SurveyResponsePage = {
  responses: SurveyResponseItem[];
  /** The versions these responses answered, with their questions, newest first. */
  versions: SurveyResultsVersion[];
  /** What the next page is asked with, or null after the last one. */
  nextCursor: string | null;
};

type ResponseCursor = { t: string; i: string };

function encodeCursor(cursor: ResponseCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(value: string): ResponseCursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<ResponseCursor> | null;
    if (parsed && typeof parsed.t === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(parsed.t) && typeof parsed.i === "string" && isUuid(parsed.i)) return { t: parsed.t, i: parsed.i };
  } catch {
    // Not a cursor of ours.
  }
  throw invalid("cursor isn't one this list gave. Start again from the first page.", "invalid_cursor");
}

/**
 * Reads the page a list request asks for: `cursor` from the page before, and
 * `limit`, up to 200. Or `response`, the id of the one response a link to it
 * names, which the list then holds alone.
 */
export function readSurveyResponsesPage(query: URLSearchParams): { cursor?: string; limit?: number; only?: string } {
  const cursor = query.get("cursor")?.trim();
  const limit = query.get("limit")?.trim();
  const only = query.get("response")?.trim().toLowerCase();
  if (only && !isUuid(only)) throw invalid("response must be a response's id.", "invalid_response");
  if (limit && !/^\d{1,3}$/.test(limit)) throw invalid(`limit must be a whole number from 1 to ${SURVEY_RESPONSES_MAX_PAGE_SIZE}.`, "invalid_limit");
  const size = limit ? Number(limit) : undefined;
  if (size !== undefined && (size < 1 || size > SURVEY_RESPONSES_MAX_PAGE_SIZE)) throw invalid(`limit must be a whole number from 1 to ${SURVEY_RESPONSES_MAX_PAGE_SIZE}.`, "invalid_limit");
  if (cursor) decodeCursor(cursor);
  return { ...(cursor ? { cursor } : {}), ...(size !== undefined ? { limit: size } : {}), ...(only ? { only } : {}) };
}

type ResponseRow = {
  id: string;
  versionId: string;
  channel: SurveyResponseChannel;
  status: SurveyResponseStatus;
  test: boolean;
  repeatOf: string | null;
  repeatOfStartedAt: string | null;
  language: string | null;
  startedAt: string;
  endedAt: string | null;
  receptionistId: string | null;
  signId: string | null;
  callId: string | null;
  conversationId: string | null;
  contactId: string | null;
};

const isAnswerStatus = (value: unknown): value is SurveyAnswerStatus => (surveyAnswerStatuses as readonly unknown[]).includes(value);
const isAnswerSource = (value: unknown): value is SurveyAnswerSource => (surveyAnswerSources as readonly unknown[]).includes(value);

/**
 * The responses in view, newest first, a page at a time, each with its
 * answers; or null for a survey the business doesn't have. The page after
 * this one is asked with `nextCursor`, which names the last response given
 * by its start, to the microsecond the database keeps, and its id: responses
 * that come in meanwhile shift nothing.
 *
 * With `only`, the list is the one response of the survey that has that id,
 * or none: whatever the view leaves out, a test conversation or a repeat
 * among them. It is what a link to a response opens, such as the one in an
 * alert's email.
 */
export async function listSurveyResponsesInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; surveyId: string; filter?: SurveyResultsFilter | undefined; cursor?: string | null | undefined; limit?: number | undefined; only?: string | undefined },
): Promise<SurveyResponsePage | null> {
  const found = await readSurvey(tx, input);
  if (!found) return null;
  const scope: Scope = { businessId: input.businessId, surveyId: found.survey.id, zone: found.zone, filter: input.filter ?? {} };
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? SURVEY_RESPONSES_PAGE_SIZE), 1), SURVEY_RESPONSES_MAX_PAGE_SIZE);
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;

  const rows = (await tx.execute<ResponseRow>(sql`
    select r.id, r.survey_version_id as "versionId", r.channel, r.status, r.is_test as test, r.language,
      ${microseconds(sql`r.started_at`)} as "startedAt", ${microseconds(sql`r.ended_at`)} as "endedAt",
      r.receptionist_id as "receptionistId", r.entry_link_id as "signId", r.call_id as "callId", r.conversation_id as "conversationId", r.contact_id as "contactId",
      r.repeat_of as "repeatOf", ${microseconds(sql`repeated.started_at`)} as "repeatOfStartedAt"
    from public.survey_responses r
    left join public.survey_responses repeated on repeated.business_id = r.business_id and repeated.id = r.repeat_of
    where ${input.only ? sql`r.business_id = ${scope.businessId}::uuid and r.survey_id = ${scope.surveyId}::uuid and r.id = ${input.only}::uuid` : sql`${inView(scope)}${cursor ? sql` and (r.started_at, r.id) < (${cursor.t}::timestamptz, ${cursor.i}::uuid)` : sql``}`}
    order by r.started_at desc, r.id desc
    limit ${limit + 1}
  `)).rows;
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor = rows.length > limit && last ? encodeCursor({ t: last.startedAt, i: last.id }) : null;
  if (!page.length) return { responses: [], versions: [], nextCursor };

  const ids = page.map((row) => row.id);
  const answerRows = await tx
    .select({ responseId: surveyAnswers.responseId, questionKey: surveyAnswers.questionKey, status: surveyAnswers.status, value: surveyAnswers.value, quote: surveyAnswers.quote, source: surveyAnswers.source })
    .from(surveyAnswers)
    .where(and(eq(surveyAnswers.businessId, scope.businessId), inArray(surveyAnswers.responseId, ids)));
  const placeRows = await tx
    .select({ responseId: surveyResponseCohorts.responseId, id: surveyCohorts.id, name: surveyCohorts.name, reason: surveyResponseCohorts.reason })
    .from(surveyResponseCohorts)
    .innerJoin(surveyCohorts, and(eq(surveyCohorts.businessId, surveyResponseCohorts.businessId), eq(surveyCohorts.id, surveyResponseCohorts.cohortId)))
    .where(and(eq(surveyResponseCohorts.businessId, scope.businessId), inArray(surveyResponseCohorts.responseId, ids)))
    .orderBy(asc(surveyCohorts.createdAt), asc(surveyCohorts.id));
  const versions = await readVersions(tx, { ...scope, versionIds: page.map((row) => row.versionId) });
  const versionOf = new Map(versions.map((version) => [version.id, version]));
  const receptionistNames = await readReceptionistNames(tx, scope.businessId, page.flatMap((row) => (row.receptionistId ? [row.receptionistId] : [])));
  const signNames = await readSigns(tx, scope.businessId, page.flatMap((row) => (row.signId ? [row.signId] : [])));

  const answersOf = new Map<string, SurveyResponseAnswer[]>();
  for (const row of answerRows) {
    if (!isAnswerStatus(row.status) || !isAnswerSource(row.source)) continue;
    const list = answersOf.get(row.responseId) ?? [];
    list.push({ questionKey: row.questionKey, status: row.status, value: row.value ?? null, quote: row.quote, source: row.source });
    answersOf.set(row.responseId, list);
  }

  // A respondent is named only after agreeing to be contacted, in answer to the question their version asks for it.
  const agreed = (row: ResponseRow): boolean | null => {
    const key = versionOf.get(row.versionId)?.definition.questions.find((question) => question.role === "follow_up_consent")?.key;
    const answer = key ? answersOf.get(row.id)?.find((entry) => entry.questionKey === key) : undefined;
    return answer?.status === "answered" && typeof answer.value === "boolean" ? answer.value : null;
  };
  const followUps = new Map(page.map((row) => [row.id, agreed(row)]));
  const contactIds = [...new Set(page.flatMap((row) => (row.contactId && followUps.get(row.id) === true ? [row.contactId] : [])))];
  const contactRows = contactIds.length
    ? await tx.select({ id: contacts.id, name: contacts.name, phone: contacts.phone, email: contacts.email }).from(contacts).where(and(eq(contacts.businessId, scope.businessId), inArray(contacts.id, contactIds)))
    : [];
  const contactOf = new Map(contactRows.map((row) => [row.id, row]));

  return {
    responses: page.map((row) => {
      const version = versionOf.get(row.versionId);
      const order = new Map((version?.definition.questions ?? []).map((question, index) => [question.key, index]));
      const place = (answer: SurveyResponseAnswer) => order.get(answer.questionKey) ?? Number.MAX_SAFE_INTEGER;
      const followUp = followUps.get(row.id) ?? null;
      return {
        id: row.id,
        versionId: row.versionId,
        version: version?.version ?? null,
        channel: row.channel,
        status: row.status,
        test: row.test,
        repeatOf: row.repeatOf && row.repeatOfStartedAt ? { id: row.repeatOf, startedAt: dateOf(row.repeatOfStartedAt) } : null,
        language: row.language,
        startedAt: dateOf(row.startedAt),
        endedAt: row.endedAt ? dateOf(row.endedAt) : null,
        receptionist: row.receptionistId ? { id: row.receptionistId, name: receptionistNames.get(row.receptionistId) ?? "" } : null,
        sign: row.signId ? { id: row.signId, label: signNames.get(row.signId)?.label ?? "", code: signNames.get(row.signId)?.code ?? "" } : null,
        callId: row.callId,
        conversationId: row.conversationId,
        followUp,
        contact: followUp === true && row.contactId ? contactOf.get(row.contactId) ?? null : null,
        answers: (answersOf.get(row.id) ?? []).sort((a, b) => place(a) - place(b) || a.questionKey.localeCompare(b.questionKey)),
        cohorts: placeRows.flatMap(({ responseId, ...cohort }) => (responseId === row.id ? [cohort] : [])),
      };
    }),
    versions,
    nextCursor,
  };
}
