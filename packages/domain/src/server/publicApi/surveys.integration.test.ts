import { randomUUID } from "node:crypto";

import { asc, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  billingAccounts,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  entryLinks,
  rlsContextStatement,
  surveyAnswers,
  surveyResponses,
  surveyVersions,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { apiSurveyDetailSchema, apiSurveyResponseSchema, apiSurveySchema, SURVEY_DEFINITION_FORMAT, type SurveyAnswerSource, type SurveyAnswerStatus, type SurveyAnswerValue, type SurveyDefinition, type SurveyResponseChannel } from "@lobbystack/shared";

import { createReceptionistInTransaction } from "../receptionists";
import { archiveSurveyInTransaction, createSurveyCohortInTransaction, createSurveyInTransaction, publishSurveyInTransaction, sortSurveyCohortsPageInTransaction, updateSurveyInTransaction, type SurveyResponseStatus } from "../surveys";
import { createBusiness } from "../tenancy";
import { PublicApiError } from "./errors";
import type { ApiKeyCaller } from "./operations";
import { getSurveyForApi, getSurveyResponseForApi, listSurveyResponsesForApi, listSurveysForApi } from "./surveys";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("The v1 survey integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

async function as(tx: DatabaseTransaction, role: "lobbystack_app" | "lobbystack_worker" | null) {
  await tx.execute(sql`reset role`);
  if (role) await tx.execute(sql.raw(`set local role ${role}`));
}

type Business = { userId: string; businessId: string; receptionistId: string; caller: ApiKeyCaller };

/** Runs a dashboard step as the business's owner, under its row level security, then hands the connection back to the migrator. */
async function owner<T>(tx: DatabaseTransaction, business: Pick<Business, "userId" | "businessId">, run: (actor: { businessId: string; actorUserId: string }) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: business.userId, businessId: business.businessId, actorType: "operator" }));
  try {
    return await run({ businessId: business.businessId, actorUserId: business.userId });
  } finally {
    await as(tx, null);
  }
}

/**
 * A Pro business with its owner, a receptionist for its survey, and an API
 * key's caller. It is in Regina, which is six hours behind UTC all year and
 * has been for decades, so these tests read the same whatever time zone data
 * the database was built with.
 */
async function seedBusiness(tx: DatabaseTransaction, name: string): Promise<Business> {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const { businessId } = await createBusiness({ db: tx as unknown as Database }, { userId, name, timezone: "America/Regina", businessType: "restaurant", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const receptionist = await owner(tx, { userId, businessId }, (actor) => createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: `visits-${userId.slice(0, 8)}` } }));
  return { userId, businessId, receptionistId: receptionist.id, caller: { businessId, apiKeyId: randomUUID() } };
}

/**
 * Runs an API call the way a request does: as the worker, which is what the
 * v1 API reads as, with nothing but the caller to say whose business it is.
 */
async function api<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_worker");
  try {
    return await run({ db: tx as unknown as Database });
  } finally {
    await as(tx, null);
  }
}

/** The v1 error an API call ends in, with the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<unknown>): Promise<{ status: number; code: string; message: string }> {
  const error = await api(tx, (context) => tx.transaction(async (inner) => { await run({ ...context, db: inner as unknown as Database }); }).then(() => null, (thrown: unknown) => thrown));
  if (!(error instanceof PublicApiError)) throw new Error(`Expected a v1 error, got ${String(error)}`);
  return { status: error.status, code: error.code, message: error.message };
}

const base = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 2,
} satisfies Omit<SurveyDefinition, "questions">;

/** The survey as first published. */
function firstVersion(): SurveyDefinition {
  return {
    ...base,
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true },
      { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
      { key: "liked", label: "Liked", ask: "Which of these did you like: the coffee, the food, or the staff?", type: "multiple_choice", required: false, choices: [{ key: "coffee", label: "Coffee", synonyms: [] }, { key: "food", label: "Food", synonyms: [] }, { key: "staff", label: "Staff", synonyms: [] }] },
      { key: "party", label: "Party", ask: "How many people were in your group?", type: "number", required: false, min: 1, max: 30 },
      { key: "follow_up", label: "Follow-up", ask: "May the manager contact you about your answers?", type: "yes_no", required: false, role: "follow_up_consent" },
    ],
  };
}

/** The survey as published again: "party" is now a rating under another name, and the choices changed. */
function secondVersion(): SurveyDefinition {
  return {
    ...base,
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true },
      { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
      { key: "liked", label: "Liked", ask: "Which of these did you like: the coffee, the food, or the music?", type: "multiple_choice", required: false, choices: [{ key: "coffee", label: "Coffee", synonyms: [] }, { key: "food", label: "Food and pastries", synonyms: [] }, { key: "music", label: "Music", synonyms: [] }] },
      { key: "party", label: "Table", ask: "How would you rate your table, from 1 to 5?", type: "rating", required: false },
      { key: "follow_up", label: "Follow-up", ask: "May the manager contact you about your answers?", type: "yes_no", required: false, role: "follow_up_consent" },
    ],
  };
}

type Answer = [key: string, status: SurveyAnswerStatus, value?: SurveyAnswerValue | undefined, quote?: string, source?: SurveyAnswerSource];

type ResponseSeed = {
  versionId: string;
  /** When it started, as ISO text. */
  at: string;
  channel?: SurveyResponseChannel;
  status?: SurveyResponseStatus;
  receptionistId?: string;
  signId?: string;
  language?: string;
  test?: boolean;
  /** The response that counts in this one's place, for a repeat. */
  repeatOf?: string;
  contactId?: string;
  callId?: string;
  conversationId?: string;
  answers?: Answer[];
};

/** Writes a response and its answers as they would stand once the conversation is settled. */
async function respond(tx: DatabaseTransaction, input: { businessId: string; surveyId: string } & ResponseSeed): Promise<string> {
  const startedAt = new Date(input.at);
  const status = input.status ?? "completed";
  const [response] = await tx.insert(surveyResponses).values({
    businessId: input.businessId,
    surveyId: input.surveyId,
    surveyVersionId: input.versionId,
    channel: input.channel ?? "voice",
    status,
    startedAt,
    endedAt: status === "started" ? null : new Date(startedAt.getTime() + 120_000),
    receptionistId: input.receptionistId ?? null,
    entryLinkId: input.signId ?? null,
    language: input.language ?? null,
    isTest: input.test === true,
    repeatOf: input.repeatOf ?? null,
    contactId: input.contactId ?? null,
    callId: input.callId ?? null,
    conversationId: input.conversationId ?? null,
  }).returning({ id: surveyResponses.id });
  const answers = input.answers ?? [];
  if (answers.length) {
    await tx.insert(surveyAnswers).values(answers.map(([questionKey, answerStatus, value, quote, source]) => ({
      businessId: input.businessId,
      responseId: response!.id,
      questionKey,
      status: answerStatus,
      value: answerStatus === "answered" ? value ?? null : null,
      quote: quote ?? null,
      source: source ?? (input.channel === "web_chat" ? "chat" : "voice"),
    })));
  }
  return response!.id;
}

/** A survey published twice and run by the business's survey receptionist, with both versions' ids. */
async function publishedTwice(tx: DatabaseTransaction, business: Business, name = "Visit feedback") {
  const survey = await owner(tx, business, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name, draft: firstVersion() } });
    const first = await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
    const edited = await updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { draft: { definition: secondVersion(), revision: first.draftRevision }, receptionistIds: [business.receptionistId] } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: edited.draftRevision });
  });
  const versions = await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.surveyId, survey.id)).orderBy(asc(surveyVersions.version));
  return { surveyId: survey.id, v1: versions[0]!.id, v2: versions[1]!.id };
}

/**
 * A café whose visit survey has five responses: a phone call whose caller
 * agreed to a follow-up, a chat whose visitor didn't, a call that ended
 * halfway, the team's own test, and a repeat of the phone call. A cohort
 * holds its detractors. A bakery has a survey and one response of its own.
 */
async function scene(tx: DatabaseTransaction) {
  const cafe = await seedBusiness(tx, "Kitsilano Coffee");
  const survey = await publishedTwice(tx, cafe);
  const of = { businessId: cafe.businessId, surveyId: survey.surveyId };
  const [door] = await tx.insert(entryLinks).values({ businessId: cafe.businessId, receptionistId: cafe.receptionistId, code: `d${randomUUID().slice(0, 7)}`, label: "Door" }).returning({ id: entryLinks.id });
  const [ada] = await tx.insert(contacts).values({ businessId: cafe.businessId, name: "Ada Caller", phone: "+16045550101" }).returning({ id: contacts.id });
  const [ben] = await tx.insert(contacts).values({ businessId: cafe.businessId, name: "Ben Visitor", email: "ben@example.invalid" }).returning({ id: contacts.id });
  const [conversation] = await tx.insert(conversations).values({ businessId: cafe.businessId, contactId: ada!.id, channel: "voice", receptionistId: cafe.receptionistId }).returning({ id: conversations.id });
  const [call] = await tx.insert(calls).values({ businessId: cafe.businessId, conversationId: conversation!.id, contactId: ada!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date("2026-11-03T17:00:00Z"), receptionistId: cafe.receptionistId }).returning({ id: calls.id });
  const [chat] = await tx.insert(conversations).values({ businessId: cafe.businessId, contactId: ben!.id, channel: "web_chat", receptionistId: cafe.receptionistId }).returning({ id: conversations.id });

  const phone = await respond(tx, {
    ...of, versionId: survey.v1, at: "2026-11-03T17:00:00Z", receptionistId: cafe.receptionistId, signId: door!.id, language: "en", contactId: ada!.id, callId: call!.id, conversationId: conversation!.id,
    answers: [["follow_up", "answered", true], ["party", "answered", 2], ["liked", "answered", ["coffee", "staff"]], ["why", "answered", "Great coffee", "The coffee is great"], ["recommend", "answered", 10, "[pressed 1] [pressed 0]", "keypad"]],
  });
  const typed = await respond(tx, {
    ...of, versionId: survey.v2, at: "2026-11-04T17:00:00Z", channel: "web_chat", receptionistId: cafe.receptionistId, language: "fr", contactId: ben!.id, conversationId: chat!.id,
    answers: [["recommend", "answered", 3], ["party", "answered", 4], ["follow_up", "answered", false]],
  });
  const halfway = await respond(tx, {
    ...of, versionId: survey.v2, at: "2026-11-05T17:00:00Z", status: "partial", receptionistId: cafe.receptionistId, contactId: ada!.id,
    answers: [["recommend", "unclear", undefined, "Pretty good I guess"], ["why", "declined"]],
  });
  const test = await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-06T17:00:00Z", test: true, answers: [["recommend", "answered", 9]] });
  const repeat = await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-07T17:00:00Z", contactId: ada!.id, repeatOf: phone, answers: [["recommend", "answered", 8]] });

  const cohort = await owner(tx, cafe, (actor) => createSurveyCohortInTransaction(tx, { ...actor, surveyId: survey.surveyId, cohort: { name: "Detractors", description: "", rule: { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] }, alert: "none" } }));
  await as(tx, "lobbystack_worker");
  await tx.execute(rlsContextStatement({ businessId: cafe.businessId, actorType: "worker" }));
  try {
    expect(await sortSurveyCohortsPageInTransaction(tx, { businessId: cafe.businessId, surveyId: survey.surveyId, chain: "survey-cohort:api:sort:1" })).toMatchObject({ done: true });
  } finally {
    await as(tx, null);
  }

  const bakery = await seedBusiness(tx, "Main Street Bakery");
  const theirs = await publishedTwice(tx, bakery, "Bakery feedback");
  const theirResponse = await respond(tx, { businessId: bakery.businessId, surveyId: theirs.surveyId, versionId: theirs.v2, at: "2026-11-04T18:00:00Z", answers: [["recommend", "answered", 7]] });
  return { cafe, survey, door: door!.id, ada: ada!.id, call: call!.id, conversation: conversation!.id, chat: chat!.id, cohortId: cohort.id, responses: { phone, typed, halfway, test, repeat }, bakery, theirs, theirResponse };
}

describe.skipIf(!client)("surveys in the v1 API", () => {
  it("lists a business's surveys in use, or its archived ones, as the schema says", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, survey, bakery, theirs } = await scene(tx);
      const put = await owner(tx, cafe, async (actor) => {
        const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Old survey" } });
        return await archiveSurveyInTransaction(tx, { ...actor, surveyId: created.id });
      });

      const listed = await api(tx, (context) => listSurveysForApi(context, cafe.caller));
      expect(listed.map((row) => row.id)).toEqual([survey.surveyId]);
      expect(listed[0]).toMatchObject({ name: "Visit feedback", kind: "survey", status: "active", question_count: 5, unpublished_changes: false, receptionist_ids: [cafe.receptionistId], repeat_days: 30, archived_at: null });
      expect(listed[0]!.current_version).toMatchObject({ id: survey.v2, version: 2 });
      // Parsing drops what a schema doesn't name, so an equal result means the resource is exactly the published one.
      expect(apiSurveySchema.parse(listed[0])).toEqual(listed[0]);

      const archived = await api(tx, (context) => listSurveysForApi(context, cafe.caller, { archived: true }));
      expect(archived.map((row) => row.id)).toEqual([put.id]);
      expect(archived[0]).toMatchObject({ status: "archived", current_version: null, question_count: 0 });
      expect(archived[0]!.archived_at).toEqual(expect.any(String));
      expect(apiSurveySchema.parse(archived[0])).toEqual(archived[0]);

      // Another business's key sees only its own.
      expect((await api(tx, (context) => listSurveysForApi(context, bakery.caller))).map((row) => row.id)).toEqual([theirs.surveyId]);
    });
  });

  it("gives a survey with its draft, what the draft lacks, and what conversations ask now", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, survey, bakery, theirs } = await scene(tx);
      const given = await api(tx, (context) => getSurveyForApi(context, cafe.caller, survey.surveyId.toUpperCase()));
      expect(given).toMatchObject({ id: survey.surveyId, status: "active", unpublished_changes: false, draft_issues: [] });
      expect(given.published?.questions.map((question) => [question.key, question.label, question.type])).toEqual([["recommend", "Recommend", "nps"], ["why", "Why", "text"], ["liked", "Liked", "multiple_choice"], ["party", "Table", "rating"], ["follow_up", "Follow-up", "yes_no"]]);
      expect(given.published?.questions[4]).toMatchObject({ role: "follow_up_consent", choices: null, only_if: null });
      expect(given.draft).toEqual(given.published);
      expect(apiSurveyDetailSchema.parse(given)).toEqual(given);

      // An edit changes the draft and nothing that runs.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.surveyId, patch: { draft: { definition: { ...secondVersion(), purpose: "", maxMinutes: 99 }, revision: given.draft_revision } } }));
      const edited = await api(tx, (context) => getSurveyForApi(context, cafe.caller, survey.surveyId));
      expect(edited).toMatchObject({ unpublished_changes: true, draft_revision: given.draft_revision + 1, draft: { purpose: "", max_minutes: 99 }, published: { purpose: base.purpose, max_minutes: 2 } });
      expect(edited.draft_issues).toEqual([{ path: "purpose", code: "required", limit: null }, { path: "max_minutes", code: "invalid", limit: 15 }]);
      expect(apiSurveyDetailSchema.parse(edited)).toEqual(edited);

      // A survey of another business is no survey to this key, and neither is an id nothing has.
      expect(await refused(tx, (context) => getSurveyForApi(context, cafe.caller, theirs.surveyId))).toEqual({ status: 404, code: "not_found", message: "Survey not found." });
      expect(await refused(tx, (context) => getSurveyForApi(context, bakery.caller, survey.surveyId))).toMatchObject({ status: 404, code: "not_found" });
      expect(await refused(tx, (context) => getSurveyForApi(context, cafe.caller, randomUUID()))).toMatchObject({ status: 404, code: "not_found" });
    });
  });

  it("lists the responses that count, newest first, each with its answers as its version asked them", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, survey, door, ada, call, conversation, chat, cohortId, responses } = await scene(tx);
      const page = await api(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId));
      expect(page.data.map((row) => row.id)).toEqual([responses.halfway, responses.typed, responses.phone]);
      expect(page).toMatchObject({ next_cursor: null, has_more: false });
      for (const row of page.data) expect(apiSurveyResponseSchema.parse(row)).toEqual(row);

      // The caller agreed to a follow-up, so the response says who they are.
      const [halfway, typed, phone] = page.data;
      expect(phone).toMatchObject({
        survey_id: survey.surveyId, version_id: survey.v1, version: 1, status: "completed", channel: "voice", test: false, repeat_of: null, language: "en",
        started_at: "2026-11-03T17:00:00.000Z", ended_at: "2026-11-03T17:02:00.000Z",
        receptionist_id: cafe.receptionistId, qr_link_id: door, call_id: call, conversation_id: conversation,
        follow_up_consent: true, contact: { id: ada, name: "Ada Caller", phone: "+16045550101", email: null }, cohorts: [],
      });
      // In the order the first version asked, under the names and types it had.
      expect(phone!.answers).toEqual([
        { question_key: "recommend", label: "Recommend", type: "nps", status: "answered", value: 10, text: "10", quote: "[pressed 1] [pressed 0]", source: "keypad" },
        { question_key: "why", label: "Why", type: "text", status: "answered", value: "Great coffee", text: "Great coffee", quote: "The coffee is great", source: "voice" },
        { question_key: "liked", label: "Liked", type: "multiple_choice", status: "answered", value: ["coffee", "staff"], text: "Coffee, Staff", quote: null, source: "voice" },
        { question_key: "party", label: "Party", type: "number", status: "answered", value: 2, text: "2", quote: null, source: "voice" },
        { question_key: "follow_up", label: "Follow-up", type: "yes_no", status: "answered", value: true, text: "yes", quote: null, source: "voice" },
      ]);

      // The visitor said no, so the response names nobody, though its chat knows them.
      expect(typed).toMatchObject({ version: 2, channel: "web_chat", language: "fr", qr_link_id: null, call_id: null, conversation_id: chat, follow_up_consent: false, contact: null });
      expect(typed!.cohorts).toEqual([{ id: cohortId, name: "Detractors", reason: "recommend ≤ 6" }]);
      // The same key is another question in the second version.
      expect(typed!.answers.find((answer) => answer.question_key === "party")).toEqual({ question_key: "party", label: "Table", type: "rating", status: "answered", value: 4, text: "4", quote: null, source: "chat" });
      expect(typed!.answers.find((answer) => answer.question_key === "follow_up")).toMatchObject({ value: false, text: "no" });

      // Nobody was asked for a follow-up, and what isn't an answer has no value.
      expect(halfway).toMatchObject({ status: "partial", follow_up_consent: null, contact: null });
      expect(halfway!.answers).toEqual([
        { question_key: "recommend", label: "Recommend", type: "nps", status: "unclear", value: null, text: null, quote: "Pretty good I guess", source: "voice" },
        { question_key: "why", label: "Why", type: "text", status: "declined", value: null, text: null, quote: null, source: "voice" },
      ]);
    });
  });

  it("takes the results page's filters, and leaves out tests and repeats unless they are asked for", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, survey, door, cohortId, responses } = await scene(tx);
      const ids = async (filter: Parameters<typeof listSurveyResponsesForApi>[3] & object) => (await api(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId, filter))).data.map((row) => row.id);
      expect(await ids({ filter: { includeTests: true } })).toEqual([responses.test, responses.halfway, responses.typed, responses.phone]);
      expect(await ids({ filter: { includeRepeats: true } })).toEqual([responses.repeat, responses.halfway, responses.typed, responses.phone]);
      expect(await ids({ filter: { includeTests: true, includeRepeats: true } })).toEqual([responses.repeat, responses.test, responses.halfway, responses.typed, responses.phone]);
      expect(await ids({ filter: { channel: "web_chat" } })).toEqual([responses.typed]);
      expect(await ids({ filter: { signId: door } })).toEqual([responses.phone]);
      expect(await ids({ filter: { signId: "none" } })).toEqual([responses.halfway, responses.typed]);
      expect(await ids({ filter: { language: "fr" } })).toEqual([responses.typed]);
      expect(await ids({ filter: { cohortId } })).toEqual([responses.typed]);
      // A day runs from midnight to midnight in Regina: 17:00 UTC is 11:00 there.
      expect(await ids({ filter: { from: "2026-11-04", to: "2026-11-04" } })).toEqual([responses.typed]);
      expect(await ids({ filter: { from: "2026-11-05" } })).toEqual([responses.halfway]);
    });
  });

  it("reads the list a page at a time, with the next page asked by its cursor", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, survey, responses } = await scene(tx);
      const every = { includeTests: true, includeRepeats: true };
      const first = await api(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId, { limit: 2, filter: every }));
      expect(first.data.map((row) => row.id)).toEqual([responses.repeat, responses.test]);
      expect(first).toMatchObject({ has_more: true, next_cursor: expect.any(String) });
      const second = await api(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId, { limit: 2, cursor: first.next_cursor!, filter: every }));
      expect(second.data.map((row) => row.id)).toEqual([responses.halfway, responses.typed]);
      const third = await api(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId, { limit: 2, cursor: second.next_cursor!, filter: every }));
      expect(third.data.map((row) => row.id)).toEqual([responses.phone]);
      expect(third).toMatchObject({ has_more: false, next_cursor: null });

      expect(await refused(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId, { cursor: "not-a-cursor" }))).toEqual({ status: 400, code: "invalid_request", message: "cursor is invalid. Pass the next_cursor value from the previous page." });
      expect(await refused(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId, { limit: 101 }))).toEqual({ status: 400, code: "invalid_request", message: "limit must be an integer from 1 to 100." });
      expect(await refused(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId, { limit: 0 }))).toMatchObject({ status: 400, code: "invalid_request" });
    });
  });

  it("answers 404 for the responses of a survey the key's business doesn't have", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, survey, bakery, theirs } = await scene(tx);
      expect(await refused(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, theirs.surveyId))).toEqual({ status: 404, code: "not_found", message: "Survey not found." });
      expect(await refused(tx, (context) => listSurveyResponsesForApi(context, bakery.caller, survey.surveyId))).toMatchObject({ status: 404, code: "not_found" });
      expect(await refused(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, randomUUID()))).toMatchObject({ status: 404, code: "not_found" });
    });
  });

  it("gives one response whatever a list leaves out, and none of another survey or business", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, survey, responses, bakery, theirs, theirResponse } = await scene(tx);
      const test = await api(tx, (context) => getSurveyResponseForApi(context, cafe.caller, survey.surveyId, responses.test.toUpperCase()));
      expect(test).toMatchObject({ id: responses.test, survey_id: survey.surveyId, test: true, repeat_of: null });
      expect(apiSurveyResponseSchema.parse(test)).toEqual(test);
      const repeat = await api(tx, (context) => getSurveyResponseForApi(context, cafe.caller, survey.surveyId, responses.repeat));
      expect(repeat).toMatchObject({ id: responses.repeat, test: false, repeat_of: { id: responses.phone, started_at: "2026-11-03T17:00:00.000Z" } });
      // The same as the list gives it.
      const listed = (await api(tx, (context) => listSurveyResponsesForApi(context, cafe.caller, survey.surveyId))).data.find((row) => row.id === responses.phone);
      expect(await api(tx, (context) => getSurveyResponseForApi(context, cafe.caller, survey.surveyId, responses.phone))).toEqual(listed);

      const missing = { status: 404, code: "not_found", message: "Survey response not found." };
      // A response of another business's survey, asked for under this business's survey or its own.
      expect(await refused(tx, (context) => getSurveyResponseForApi(context, cafe.caller, survey.surveyId, theirResponse))).toEqual(missing);
      expect(await refused(tx, (context) => getSurveyResponseForApi(context, cafe.caller, theirs.surveyId, theirResponse))).toEqual(missing);
      expect(await refused(tx, (context) => getSurveyResponseForApi(context, bakery.caller, survey.surveyId, responses.phone))).toEqual(missing);
      expect(await refused(tx, (context) => getSurveyResponseForApi(context, bakery.caller, theirs.surveyId, responses.phone))).toEqual(missing);
      expect(await refused(tx, (context) => getSurveyResponseForApi(context, cafe.caller, survey.surveyId, randomUUID()))).toEqual(missing);
    });
  });
});
