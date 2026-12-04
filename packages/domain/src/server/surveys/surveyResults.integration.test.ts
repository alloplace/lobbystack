import { randomUUID } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  billingAccounts,
  businesses,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  entryLinks,
  receptionistProfiles,
  rlsContextStatement,
  surveyAnswers,
  surveyCohorts,
  surveyResponses,
  surveyVersions,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { SURVEY_DEFINITION_FORMAT, type SurveyAnswerSource, type SurveyAnswerStatus, type SurveyAnswerValue, type SurveyCohortRule, type SurveyDefinition, type SurveyResponseChannel } from "@lobbystack/shared";

import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import type { SurveyResponseStatus } from "./surveyAnswers";
import { createSurveyCohortInTransaction, sortSurveyCohortsPageInTransaction } from "./surveyCohorts";
import { getSurveyResultsInTransaction, listSurveyResponsesInTransaction, SURVEY_RESULTS_LATEST_ANSWERS, type SurveyResponsePage, type SurveyResultsFilter } from "./surveyResults";
import { createSurveyInTransaction, publishSurveyInTransaction, updateSurveyInTransaction } from "./surveys";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey results integration tests require a dedicated local test database.");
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

/**
 * A Pro business with its owner, its default receptionist, and two more: one
 * for its visit survey and one for its events. It is in Regina, which is six
 * hours behind UTC all year and has been for decades, so these tests read the
 * same whatever time zone data the database was built with.
 */
async function seedBusiness(tx: DatabaseTransaction, name: string) {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const { businessId } = await createBusiness({ db: tx as unknown as Database }, { userId, name, timezone: "America/Regina", businessType: "restaurant", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const business = { userId, businessId };
  const visits = await owner(tx, business, (actor) => createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: `visits-${userId.slice(0, 8)}` } }));
  const events = await owner(tx, business, (actor) => createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Events", description: "Asks about our events", handle: `events-${userId.slice(0, 8)}` } }));
  return { ...business, visitsId: visits.id, eventsId: events.id };
}

type Business = { userId: string; businessId: string };

/** Runs a dashboard step as the business's owner, under its row level security, then hands the connection back to the migrator. */
async function owner<T>(tx: DatabaseTransaction, business: Business, run: (actor: { businessId: string; actorUserId: string }) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: business.userId, businessId: business.businessId, actorType: "operator" }));
  try {
    return await run({ businessId: business.businessId, actorUserId: business.userId });
  } finally {
    await as(tx, null);
  }
}

const base = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the café's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 2,
} satisfies Omit<SurveyDefinition, "questions">;

/** The survey as first published: a score, why, what they liked, how many came, and whether the manager may call. */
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

/** The survey as published again: a choice renamed, one dropped and one added, "party" now a rating, and a new question. */
function secondVersion(): SurveyDefinition {
  return {
    ...base,
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true },
      { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
      { key: "liked", label: "Liked", ask: "Which of these did you like: the coffee, the food, or the music?", type: "multiple_choice", required: false, choices: [{ key: "coffee", label: "Coffee", synonyms: [] }, { key: "food", label: "Food and pastries", synonyms: [] }, { key: "music", label: "Music", synonyms: [] }] },
      { key: "party", label: "Table", ask: "How would you rate your table, from 1 to 5?", type: "rating", required: false },
      { key: "follow_up", label: "Follow-up", ask: "May the manager contact you about your answers?", type: "yes_no", required: false, role: "follow_up_consent" },
      { key: "first_visit", label: "First visit", ask: "Was this your first visit?", type: "yes_no", required: false },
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

/** A survey published twice, with both versions' ids. */
async function publishedTwice(tx: DatabaseTransaction, business: Business, name = "Visit feedback") {
  const survey = await owner(tx, business, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name, draft: firstVersion() } });
    const first = await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
    const edited = await updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { draft: { definition: secondVersion(), revision: first.draftRevision } } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: edited.draftRevision });
  });
  const versions = await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.surveyId, survey.id)).orderBy(asc(surveyVersions.version));
  return { surveyId: survey.id, v1: versions[0]!.id, v2: versions[1]!.id };
}

/**
 * A café whose visit survey has six responses over four of its days, and a
 * bakery with one response of its own. The café's day starts at 06:00 UTC.
 */
async function scene(tx: DatabaseTransaction) {
  const cafe = await seedBusiness(tx, "Kitsilano Coffee");
  const survey = await publishedTwice(tx, cafe);
  const of = { businessId: cafe.businessId, surveyId: survey.surveyId };
  const [door] = await tx.insert(entryLinks).values({ businessId: cafe.businessId, receptionistId: cafe.visitsId, code: `d${randomUUID().slice(0, 7)}`, label: "Door" }).returning({ id: entryLinks.id });
  const [windowSign] = await tx.insert(entryLinks).values({ businessId: cafe.businessId, receptionistId: cafe.eventsId, code: `w${randomUUID().slice(0, 7)}`, label: "Front window" }).returning({ id: entryLinks.id });
  const [ada] = await tx.insert(contacts).values({ businessId: cafe.businessId, name: "Ada Caller", phone: "+16045550101" }).returning({ id: contacts.id });
  const [ben] = await tx.insert(contacts).values({ businessId: cafe.businessId, name: "Ben Visitor", email: "ben@example.invalid" }).returning({ id: contacts.id });
  const [conversation] = await tx.insert(conversations).values({ businessId: cafe.businessId, contactId: ada!.id, channel: "voice", receptionistId: cafe.visitsId }).returning({ id: conversations.id });
  const [call] = await tx.insert(calls).values({ businessId: cafe.businessId, conversationId: conversation!.id, contactId: ada!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date("2026-11-03T05:30:00Z"), receptionistId: cafe.visitsId }).returning({ id: calls.id });

  // Half past eleven on the evening of the 2nd in Regina, though the 3rd in UTC.
  const phone = await respond(tx, {
    ...of, versionId: survey.v1, at: "2026-11-03T05:30:00Z", receptionistId: cafe.visitsId, signId: door!.id, language: "en", contactId: ada!.id, callId: call!.id, conversationId: conversation!.id,
    answers: [["follow_up", "answered", true], ["party", "answered", 2], ["liked", "answered", ["coffee", "staff"]], ["why", "answered", "Great coffee", "Great coffee"], ["recommend", "answered", 10, "[pressed 1] [pressed 0]", "keypad"]],
  });
  // Ten past midnight on the 3rd in Regina.
  const chat = await respond(tx, {
    ...of, versionId: survey.v1, at: "2026-11-03T06:10:00Z", channel: "web_chat", receptionistId: cafe.visitsId, contactId: ben!.id,
    answers: [["recommend", "answered", 6], ["why", "answered", "Too slow"], ["liked", "answered", ["food"]], ["party", "answered", 4], ["follow_up", "answered", false]],
  });
  const browser = await respond(tx, {
    ...of, versionId: survey.v2, at: "2026-11-03T18:00:00Z", channel: "web_voice", status: "partial", receptionistId: cafe.eventsId, signId: windowSign!.id, language: "fr",
    answers: [["recommend", "answered", 9], ["why", "declined"], ["liked", "answered", ["music", "food"]], ["party", "answered", 5], ["first_visit", "answered", true], ["follow_up", "not_asked"]],
  });
  const declined = await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-04T18:00:00Z", status: "declined", receptionistId: cafe.visitsId });
  const started = await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-05T18:00:00Z", status: "started", receptionistId: cafe.visitsId, answers: [["recommend", "unclear", undefined, "maybe"]] });
  const test = await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-05T19:00:00Z", test: true, receptionistId: cafe.visitsId, answers: [["recommend", "answered", 0], ["why", "answered", "Only a test"]] });

  const bakery = await seedBusiness(tx, "Fraser Bakery");
  const theirs = await publishedTwice(tx, bakery, "Bakery feedback");
  await respond(tx, { businessId: bakery.businessId, surveyId: theirs.surveyId, versionId: theirs.v2, at: "2026-11-03T20:00:00Z", answers: [["recommend", "answered", 3], ["why", "answered", "Stale bread"]] });

  const results = (filter?: SurveyResultsFilter) => owner(tx, cafe, ({ businessId }) => getSurveyResultsInTransaction(tx, { businessId, surveyId: survey.surveyId, filter }));
  const list = (input: { filter?: SurveyResultsFilter; cursor?: string | null; limit?: number; only?: string } = {}) => owner(tx, cafe, ({ businessId }) => listSurveyResponsesInTransaction(tx, { businessId, surveyId: survey.surveyId, ...input }));
  return { cafe, bakery, survey, theirs, of, door: door!.id, windowSign: windowSign!.id, ada: ada!.id, ben: ben!.id, callId: call!.id, conversationId: conversation!.id, ids: { phone, chat, browser, declined, started, test }, results, list };
}

const promoters: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_least", value: 9 }] };
const likedFood: SurveyCohortRule = { match: "all", conditions: [{ question: "liked", operator: "includes", value: "food" }] };
const detractors: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };

/**
 * Adds a cohort as the business's owner. One transaction stamps every row it
 * writes with the same time, so the moment the cohort was added is set by hand.
 */
async function addCohort(tx: DatabaseTransaction, business: Business, surveyId: string, name: string, rule: SurveyCohortRule, addedAt: string): Promise<string> {
  const cohort = await owner(tx, business, (actor) => createSurveyCohortInTransaction(tx, { ...actor, surveyId, cohort: { name, description: "", rule, alert: "none" } }));
  await tx.update(surveyCohorts).set({ createdAt: new Date(addedAt) }).where(eq(surveyCohorts.id, cohort.id));
  return cohort.id;
}

/** Sorts a survey's responses by its new cohorts as the worker, which is what the job a new cohort queues does. */
async function sortEarlier(tx: DatabaseTransaction, business: Business, surveyId: string) {
  await as(tx, "lobbystack_worker");
  await tx.execute(rlsContextStatement({ businessId: business.businessId, actorType: "worker" }));
  try {
    expect(await sortSurveyCohortsPageInTransaction(tx, { businessId: business.businessId, surveyId, chain: "survey-cohort:results:sort:1" })).toMatchObject({ done: true });
  } finally {
    await as(tx, null);
  }
}

/**
 * The scene with cohorts: three on the café's survey, added a day apart, and
 * one on the bakery's. The caller who gave a 10 and the browser caller who
 * gave a 9 are promoters, the browser caller and the chat's visitor liked the
 * food, and the visitor, with a 6, is a detractor, as is the team's own test.
 */
async function cohortScene(tx: DatabaseTransaction) {
  const made = await scene(tx);
  const { cafe, bakery, survey, theirs } = made;
  const cohorts = {
    promoters: await addCohort(tx, cafe, survey.surveyId, "Promoters", promoters, "2026-11-10T18:00:00Z"),
    food: await addCohort(tx, cafe, survey.surveyId, "Liked the food", likedFood, "2026-11-11T18:00:00Z"),
    detractors: await addCohort(tx, cafe, survey.surveyId, "Detractors", detractors, "2026-11-12T18:00:00Z"),
    theirs: await addCohort(tx, bakery, theirs.surveyId, "Unhappy", detractors, "2026-11-10T18:00:00Z"),
  };
  await sortEarlier(tx, cafe, survey.surveyId);
  await sortEarlier(tx, bakery, theirs.surveyId);
  return { ...made, cohorts };
}

describe.skipIf(!testUrl)("a survey's results, against PostgreSQL under RLS", () => {
  it("counts the responses in view by how far they got, how they were given, and the day where the business is", async () => {
    await rollbackTest(async (tx) => {
      const { survey, results } = await scene(tx);
      const found = (await results())!;
      expect(found.survey).toEqual({ id: survey.surveyId, name: "Visit feedback", kind: "survey", status: "active", currentVersionId: survey.v2 });
      expect(found.timezone).toBe("America/Regina");
      expect(found.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // Five people, too few for a share; the team's own test isn't one of them.
      expect(found.responses).toEqual({ completed: 2, partial: 1, declined: 1, started: 1, total: 5, tookPart: 3, tookPartShare: null, completedShare: null, spoken: 4, typed: 1 });
      expect(found.tests).toBe(1);
      // The first call was on the evening of the 2nd in Regina.
      expect(found.days).toEqual([
        { day: "2026-11-02", spoken: 1, typed: 0 },
        { day: "2026-11-03", spoken: 1, typed: 1 },
        { day: "2026-11-04", spoken: 1, typed: 0 },
        { day: "2026-11-05", spoken: 1, typed: 0 },
      ]);
      expect(found.versions).toEqual([{ id: survey.v2, version: 2, responses: 3 }, { id: survey.v1, version: 1, responses: 2 }]);
    });
  });

  it("tells the responses apart by channel, receptionist, sign and language", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, door, windowSign, results } = await scene(tx);
      const found = (await results())!;
      expect(found.channels).toEqual([{ channel: "voice", responses: 3 }, { channel: "web_voice", responses: 1 }, { channel: "web_chat", responses: 1 }]);
      expect(found.receptionists).toEqual([{ id: cafe.eventsId, name: "Events", responses: 1 }, { id: cafe.visitsId, name: "Visit survey", responses: 4 }]);
      expect(found.signs).toEqual([
        { id: door, label: "Door", code: expect.stringMatching(/^d/), responses: 1 },
        { id: windowSign, label: "Front window", code: expect.stringMatching(/^w/), responses: 1 },
        { id: null, label: "", code: null, responses: 3 },
      ]);
      expect(found.languages).toEqual([{ language: "en", responses: 1 }, { language: "fr", responses: 1 }, { language: null, responses: 3 }]);
    });
  });

  it("works out each question's figures from the answers of every version that asked it the same way", async () => {
    await rollbackTest(async (tx) => {
      const { ids, results } = await scene(tx);
      const { questions } = (await results())!;
      expect(questions.map((question) => [question.key, question.type, question.current])).toEqual([
        ["recommend", "nps", true], ["why", "text", true], ["liked", "multiple_choice", true], ["party", "rating", true], ["follow_up", "yes_no", true], ["first_visit", "yes_no", true],
      ]);
      const [recommend, why, liked, party, followUp, firstVisit] = questions;

      // A 10 pressed on a phone, a 9 said on a browser call and a 6 typed; "maybe" was no score.
      expect(recommend).toMatchObject({ answered: 3, unclear: 1, declined: 0, otherType: 0, small: true });
      expect(recommend!.figures).toMatchObject({
        kind: "nps",
        distribution: [0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1],
        score: { promoters: 2, passives: 0, detractors: 1, responses: 3, score: null },
        byMode: { spoken: { promoters: 2, detractors: 0, responses: 2 }, typed: { promoters: 0, detractors: 1, responses: 1 } },
      });

      // Open answers are read, newest first, and never counted by what they say.
      expect(why).toMatchObject({ answered: 2, unclear: 0, declined: 1, figures: { kind: "text" } });
      expect(why!.latest).toEqual([
        { responseId: ids.chat, text: "Too slow", startedAt: new Date("2026-11-03T06:10:00Z") },
        { responseId: ids.phone, text: "Great coffee", startedAt: new Date("2026-11-03T05:30:00Z") },
      ]);

      // Each choice picked counts once; a choice the survey no longer offers keeps its answers and its name.
      expect(liked).toMatchObject({ answered: 3, figures: { kind: "choices", several: true } });
      expect(liked!.figures).toMatchObject({
        choices: [
          { key: "coffee", label: "Coffee", count: 1, offered: true },
          { key: "food", label: "Food and pastries", count: 2, offered: true },
          { key: "music", label: "Music", count: 1, offered: true },
          { key: "staff", label: "Staff", count: 1, offered: false },
        ],
      });

      // "party" was a number of people in version 1 and is a rating now: the two aren't mixed.
      expect(party).toMatchObject({ label: "Table", answered: 1, otherType: 2, figures: { kind: "rating", distribution: [0, 0, 0, 0, 1] } });
      expect(followUp).toMatchObject({ answered: 2, figures: { kind: "yes_no", yes: 1, no: 1, yesShare: null } });
      expect(firstVisit).toMatchObject({ answered: 1, figures: { kind: "yes_no", yes: 1, no: 0 } });
      for (const question of [recommend, liked, party, followUp, firstVisit]) expect(question!.latest).toEqual([]);
    });
  });

  it("keeps a day to the business's own midnights, on both sides of a clock change", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, of, survey, ids, results, list } = await scene(tx);
      // The 3rd in Regina: the chat at ten past midnight and the browser call at noon, not the call of the evening before.
      const third = (await results({ from: "2026-11-03", to: "2026-11-03" }))!;
      expect(third.responses).toMatchObject({ total: 2, completed: 1, partial: 1, spoken: 1, typed: 1 });
      expect(third.days).toEqual([{ day: "2026-11-03", spoken: 1, typed: 1 }]);
      expect((await list({ filter: { from: "2026-11-03", to: "2026-11-03" } }))!.responses.map((response) => response.id)).toEqual([ids.browser, ids.chat]);
      expect((await results({ to: "2026-11-02" }))!.responses.total).toBe(1);
      expect((await results({ from: "2026-11-04" }))!.responses.total).toBe(2);
      // The team's test is of the 5th, and is counted as left out only while the 5th is in view.
      expect((await results({ from: "2026-11-05" }))!.tests).toBe(1);
      expect(third.tests).toBe(0);

      // A business in Toronto, which left daylight time on the 2nd of November 2025: that day started at 04:00 UTC, four hours
      // behind, and the next one at 05:00 UTC, five hours behind.
      await tx.update(businesses).set({ timezone: "America/Toronto" }).where(eq(businesses.id, cafe.businessId));
      const lastOfFirst = await respond(tx, { ...of, versionId: survey.v2, at: "2025-11-02T03:59:59Z" });
      const firstOfSecond = await respond(tx, { ...of, versionId: survey.v2, at: "2025-11-02T04:00:00Z" });
      const lastOfSecond = await respond(tx, { ...of, versionId: survey.v2, at: "2025-11-03T04:59:59Z" });
      const firstOfThird = await respond(tx, { ...of, versionId: survey.v2, at: "2025-11-03T05:00:00Z" });
      const shown = async (filter: SurveyResultsFilter) => (await list({ filter }))!.responses.map((response) => response.id);
      expect(await shown({ to: "2025-11-01" })).toEqual([lastOfFirst]);
      expect(await shown({ from: "2025-11-02", to: "2025-11-02" })).toEqual([lastOfSecond, firstOfSecond]);
      expect(await shown({ from: "2025-11-03", to: "2025-11-03" })).toEqual([firstOfThird]);
      const autumn = (await results({ to: "2025-11-03" }))!;
      expect(autumn.timezone).toBe("America/Toronto");
      expect(autumn.days).toEqual([{ day: "2025-11-01", spoken: 1, typed: 0 }, { day: "2025-11-02", spoken: 2, typed: 0 }, { day: "2025-11-03", spoken: 1, typed: 0 }]);
    });
  });

  it("narrows to a channel, a receptionist, a sign or a language, and still lists what the period has", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, door, windowSign, ids, results, list } = await scene(tx);
      const shown = async (filter: SurveyResultsFilter) => (await list({ filter }))!.responses.map((response) => response.id);

      const calls = (await results({ channel: "voice" }))!;
      expect(calls.responses).toMatchObject({ total: 3, spoken: 3, typed: 0 });
      // Everything the period has stays on offer; what the choice leaves out counts nothing.
      expect(calls.channels).toEqual([{ channel: "voice", responses: 3 }, { channel: "web_voice", responses: 0 }, { channel: "web_chat", responses: 0 }]);
      expect(calls.receptionists).toEqual([{ id: cafe.eventsId, name: "Events", responses: 0 }, { id: cafe.visitsId, name: "Visit survey", responses: 3 }]);
      expect(calls.signs.map((sign) => [sign.label, sign.responses])).toEqual([["Door", 1], ["Front window", 0], ["", 2]]);
      expect(calls.questions[0]).toMatchObject({ key: "recommend", answered: 1, unclear: 1 });
      expect(await shown({ channel: "voice" })).toEqual([ids.started, ids.declined, ids.phone]);

      expect(await shown({ receptionistId: cafe.eventsId })).toEqual([ids.browser]);
      expect(await shown({ signId: door })).toEqual([ids.phone]);
      expect(await shown({ signId: windowSign })).toEqual([ids.browser]);
      expect(await shown({ signId: "none" })).toEqual([ids.started, ids.declined, ids.chat]);
      expect(await shown({ language: "fr" })).toEqual([ids.browser]);
      expect(await shown({ language: "none" })).toEqual([ids.started, ids.declined, ids.chat]);
      expect((await results({ language: "fr" }))!.questions[0]).toMatchObject({ answered: 1, figures: { distribution: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0] } });
      // Choices add up: French calls from the door's sign are none.
      expect(await shown({ language: "fr", signId: door })).toEqual([]);
      expect((await results({ language: "fr", signId: door }))!.responses.total).toBe(0);
    });
  });

  it("leaves the team's own test conversations out unless they are asked for", async () => {
    await rollbackTest(async (tx) => {
      const { ids, results, list } = await scene(tx);
      const without = (await results())!;
      expect(without.questions[0]).toMatchObject({ key: "recommend", answered: 3 });
      expect(without.questions[1]!.latest.map((answer) => answer.text)).toEqual(["Too slow", "Great coffee"]);
      expect((await list())!.responses.map((response) => response.id)).not.toContain(ids.test);

      const withTests = (await results({ includeTests: true }))!;
      expect(withTests.responses).toMatchObject({ total: 6, completed: 3 });
      expect(withTests.tests).toBe(1);
      expect(withTests.days.at(-1)).toEqual({ day: "2026-11-05", spoken: 2, typed: 0 });
      expect(withTests.questions[0]).toMatchObject({ answered: 4, figures: { score: { promoters: 2, detractors: 2 } } });
      expect(withTests.questions[1]!.latest[0]).toMatchObject({ responseId: ids.test, text: "Only a test" });
      const listed = (await list({ filter: { includeTests: true } }))!.responses;
      expect(listed[0]).toMatchObject({ id: ids.test, test: true });
    });
  });

  it("leaves a person's repeats out unless they are asked for, and names the response each stands behind", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, of, survey, ada, ids, results, list } = await scene(tx);
      // Ada calls again two evenings after the response that counts for her, and thinks otherwise.
      const again = await respond(tx, {
        ...of, versionId: survey.v2, at: "2026-11-05T05:30:00Z", receptionistId: cafe.visitsId, contactId: ada, repeatOf: ids.phone,
        answers: [["recommend", "answered", 2], ["why", "answered", "Second thoughts"]],
      });
      const without = (await results())!;
      expect(without.responses).toMatchObject({ total: 5, completed: 2 });
      expect([without.repeats, without.tests]).toEqual([1, 1]);
      expect(without.questions[0]).toMatchObject({ key: "recommend", answered: 3 });
      expect(without.questions[1]!.latest.map((answer) => answer.text)).toEqual(["Too slow", "Great coffee"]);
      expect((await list())!.responses.map((response) => response.id)).not.toContain(again);

      const withRepeats = (await results({ includeRepeats: true }))!;
      expect(withRepeats.responses).toMatchObject({ total: 6, completed: 3 });
      expect([withRepeats.repeats, withRepeats.tests]).toEqual([1, 1]);
      expect(withRepeats.questions[0]).toMatchObject({ answered: 4, figures: { score: { promoters: 2, detractors: 2 } } });
      expect(withRepeats.questions[1]!.latest[0]).toMatchObject({ responseId: again, text: "Second thoughts" });
      const listed = (await list({ filter: { includeRepeats: true } }))!.responses;
      expect(listed.find((response) => response.id === again)).toMatchObject({ test: false, repeatOf: { id: ids.phone, startedAt: new Date("2026-11-03T05:30:00Z") } });
      expect(listed.filter((response) => response.repeatOf).map((response) => response.id)).toEqual([again]);

      // Tests and repeats are asked for apart, and together they are everything the survey has.
      expect((await results({ includeTests: true }))!.responses.total).toBe(6);
      expect((await results({ includeTests: true, includeRepeats: true }))!.responses.total).toBe(7);
      // The count is of the period, whatever else the view chose: that evening was the 4th where the café is.
      expect((await results({ channel: "web_chat" }))!.repeats).toBe(1);
      expect((await results({ to: "2026-11-03" }))!.repeats).toBe(0);
      expect((await results({ from: "2026-11-04", to: "2026-11-04", includeRepeats: true }))!.responses.total).toBe(2);
      // A link to a repeat opens it, whatever the view leaves out.
      expect((await list({ only: again }))!.responses.map((response) => response.id)).toEqual([again]);
    });
  });

  it("gives an open question's latest answers only, newest first", async () => {
    await rollbackTest(async (tx) => {
      const { of, survey, results } = await scene(tx);
      for (let minute = 1; minute <= SURVEY_RESULTS_LATEST_ANSWERS + 2; minute += 1) {
        await respond(tx, { ...of, versionId: survey.v2, at: `2026-11-06T20:0${minute}:00Z`, answers: [["why", "answered", `Reason ${minute}`]] });
      }
      const why = (await results())!.questions[1]!;
      expect(why.answered).toBe(SURVEY_RESULTS_LATEST_ANSWERS + 4);
      expect(why.latest.map((answer) => answer.text)).toEqual(["Reason 7", "Reason 6", "Reason 5", "Reason 4", "Reason 3"]);
    });
  });

  it("lists the responses newest first, each with its answers in the order its version asks them", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, survey, door, windowSign, ada, callId, conversationId, ids, list } = await scene(tx);
      const page = (await list())!;
      expect(page.nextCursor).toBeNull();
      expect(page.responses.map((response) => response.id)).toEqual([ids.started, ids.declined, ids.browser, ids.chat, ids.phone]);
      expect(page.versions.map((version) => [version.id, version.version, version.definition.questions.length])).toEqual([[survey.v2, 2, 6], [survey.v1, 1, 5]]);

      const [started, declined, browser, chat, phone] = page.responses;
      expect(phone).toEqual({
        id: ids.phone, versionId: survey.v1, version: 1, channel: "voice", status: "completed", test: false, repeatOf: null, language: "en",
        startedAt: new Date("2026-11-03T05:30:00Z"), endedAt: new Date("2026-11-03T05:32:00Z"),
        receptionist: { id: cafe.visitsId, name: "Visit survey" }, sign: { id: door, label: "Door", code: expect.stringMatching(/^d/) },
        callId, conversationId,
        // Ada said the manager may call, so her response is tied to her.
        followUp: true, contact: { id: ada, name: "Ada Caller", phone: "+16045550101", email: null },
        // Saved in another order, given in the survey's.
        answers: [
          { questionKey: "recommend", status: "answered", value: 10, quote: "[pressed 1] [pressed 0]", source: "keypad" },
          { questionKey: "why", status: "answered", value: "Great coffee", quote: "Great coffee", source: "voice" },
          { questionKey: "liked", status: "answered", value: ["coffee", "staff"], quote: null, source: "voice" },
          { questionKey: "party", status: "answered", value: 2, quote: null, source: "voice" },
          { questionKey: "follow_up", status: "answered", value: true, quote: null, source: "voice" },
        ],
        // The survey has no cohorts.
        cohorts: [],
      });
      // Ben said no: his answers count, and nothing here says they are his.
      expect(chat).toMatchObject({ id: ids.chat, channel: "web_chat", status: "completed", followUp: false, contact: null, callId: null, conversationId: null, receptionist: { name: "Visit survey" }, sign: null, language: null });
      expect(chat!.answers.map((answer) => answer.source)).toEqual(["chat", "chat", "chat", "chat", "chat"]);
      // Nobody asked the browser caller, whose conversation knows no one anyway.
      expect(browser).toMatchObject({ id: ids.browser, version: 2, channel: "web_voice", status: "partial", followUp: null, contact: null, language: "fr", receptionist: { id: cafe.eventsId, name: "Events" }, sign: { id: windowSign, label: "Front window" } });
      expect(browser!.answers.map((answer) => [answer.questionKey, answer.status, answer.value])).toEqual([
        ["recommend", "answered", 9], ["why", "declined", null], ["liked", "answered", ["music", "food"]], ["party", "answered", 5], ["follow_up", "not_asked", null], ["first_visit", "answered", true],
      ]);
      expect(declined).toMatchObject({ id: ids.declined, status: "declined", answers: [], endedAt: new Date("2026-11-04T18:02:00Z") });
      expect(started).toMatchObject({ id: ids.started, status: "started", endedAt: null, answers: [{ questionKey: "recommend", status: "unclear", value: null, quote: "maybe", source: "voice" }] });
    });
  });

  it("names a respondent who agreed only while their conversation knows who they are", async () => {
    await rollbackTest(async (tx) => {
      const { of, survey, ben, list } = await scene(tx);
      const agreedUnknown = await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-07T20:00:00Z", channel: "web_chat", answers: [["follow_up", "answered", true]] });
      const unclear = await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-07T21:00:00Z", contactId: ben, answers: [["follow_up", "unclear", undefined, "we'll see"]] });
      const [second, first] = (await list({ limit: 2 }))!.responses;
      expect(first).toMatchObject({ id: agreedUnknown, followUp: true, contact: null });
      expect(second).toMatchObject({ id: unclear, followUp: null, contact: null });
    });
  });

  it("pages through the list by the last response given, to the microsecond", async () => {
    await rollbackTest(async (tx) => {
      const { of, survey, ids, list } = await scene(tx);
      // Three responses within one millisecond, as a burst from one sign makes them.
      const burst: string[] = [];
      for (const microsecond of ["000001", "000002", "000003"]) {
        const id = await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-06T20:00:00Z", status: "started" });
        await tx.execute(sql`update public.survey_responses set started_at = ${`2026-11-06 20:00:00.${microsecond}+00`}::timestamptz where id = ${id}::uuid`);
        burst.push(id);
      }
      // And two that started at the very same moment, which only their ids tell apart.
      const twins = [await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-06T19:00:00Z" }), await respond(tx, { ...of, versionId: survey.v2, at: "2026-11-06T19:00:00Z" })].sort().reverse();
      const expected = [burst[2], burst[1], burst[0], ...twins, ids.started, ids.declined, ids.browser, ids.chat, ids.phone];

      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: SurveyResponsePage = (await list({ cursor, limit: 2 }))!;
        expect(page.responses.length).toBeLessThanOrEqual(2);
        seen.push(...page.responses.map((response) => response.id));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor && pages < 20);
      expect(seen).toEqual(expected);
      expect(pages).toBe(5);

      // A page keeps the filter it was started with.
      const first = (await list({ filter: { channel: "voice" }, limit: 4 }))!;
      const rest = (await list({ filter: { channel: "voice" }, limit: 4, cursor: first.nextCursor }))!;
      expect([...first.responses, ...rest.responses].map((response) => response.id)).toEqual([burst[2], burst[1], burst[0], ...twins, ids.started, ids.declined, ids.phone]);
      expect(rest.nextCursor).toBeNull();
    });
  });

  it("gives one response by its id, whatever the view leaves out, and none that another survey has", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, bakery, theirs, ids, list } = await scene(tx);
      const one = (await list({ only: ids.chat }))!;
      expect(one.responses.map((response) => response.id)).toEqual([ids.chat]);
      expect(one.responses[0]!.answers.map((answer) => answer.questionKey)).toContain("recommend");
      expect(one.versions.map((version) => version.version)).toEqual([1]);
      expect(one.nextCursor).toBeNull();
      // The team's own test, which the list leaves out, is given to a link that names it.
      expect((await list({ only: ids.test }))!.responses).toMatchObject([{ id: ids.test, test: true }]);
      // So is a response the rest of the query would leave out: another day's, from another channel.
      expect((await list({ only: ids.phone, filter: { from: "2026-11-05", to: "2026-11-05", channel: "web_chat" }, limit: 1 }))!.responses.map((response) => response.id)).toEqual([ids.phone]);
      // An id the survey doesn't have gives none, though the survey is there.
      expect(await list({ only: randomUUID() })).toEqual({ responses: [], versions: [], nextCursor: null });
      // Another business's response is none of this survey's, and this business's is none of theirs.
      const [stale] = await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.surveyId, theirs.surveyId));
      expect((await list({ only: stale!.id }))!.responses).toEqual([]);
      expect(await owner(tx, cafe, () => listSurveyResponsesInTransaction(tx, { businessId: bakery.businessId, surveyId: theirs.surveyId, only: stale!.id }))).toBeNull();
      expect((await owner(tx, bakery, ({ businessId }) => listSurveyResponsesInTransaction(tx, { businessId, surveyId: theirs.surveyId, only: ids.chat })))!.responses).toEqual([]);
      expect((await owner(tx, bakery, ({ businessId }) => listSurveyResponsesInTransaction(tx, { businessId, surveyId: theirs.surveyId, only: stale!.id })))!.responses.map((response) => response.id)).toEqual([stale!.id]);
    });
  });

  it("refuses a cursor that isn't one of its own", async () => {
    await rollbackTest(async (tx) => {
      const { list } = await scene(tx);
      for (const cursor of ["nonsense", Buffer.from(JSON.stringify({ t: "2026-11-06T20:00:00Z", i: randomUUID() })).toString("base64url"), Buffer.from(JSON.stringify({ t: "2026-11-06T20:00:00.000001Z", i: "1; drop table surveys" })).toString("base64url")]) {
        await expect(list({ cursor })).rejects.toMatchObject({ status: 400, code: "invalid_cursor" });
      }
    });
  });

  it("gives zeros for a survey nobody has answered, and for one never published", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const quiet = await publishedTwice(tx, cafe);
      const results = (await owner(tx, cafe, ({ businessId }) => getSurveyResultsInTransaction(tx, { businessId, surveyId: quiet.surveyId })))!;
      expect(results.responses).toEqual({ completed: 0, partial: 0, declined: 0, started: 0, total: 0, tookPart: 0, tookPartShare: null, completedShare: null, spoken: 0, typed: 0 });
      expect(results).toMatchObject({ tests: 0, days: [], channels: [], receptionists: [], signs: [], languages: [], versions: [], cohorts: [] });
      // The questions it asks now are listed all the same, each with nothing yet.
      expect(results.questions.map((question) => [question.key, question.answered, question.small])).toEqual([["recommend", 0, true], ["why", 0, true], ["liked", 0, true], ["party", 0, true], ["follow_up", 0, true], ["first_visit", 0, true]]);
      expect(await owner(tx, cafe, ({ businessId }) => listSurveyResponsesInTransaction(tx, { businessId, surveyId: quiet.surveyId }))).toEqual({ responses: [], versions: [], nextCursor: null });

      const draft = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Not yet" } }));
      const unpublished = (await owner(tx, cafe, ({ businessId }) => getSurveyResultsInTransaction(tx, { businessId, surveyId: draft.id })))!;
      expect(unpublished).toMatchObject({ survey: { id: draft.id, status: "draft", currentVersionId: null }, responses: { total: 0 }, questions: [] });
    });
  });

  it("counts each cohort among the responses in view, in the order the cohorts were added", async () => {
    await rollbackTest(async (tx) => {
      const { cohorts, results } = await cohortScene(tx);
      const named = (found: Awaited<ReturnType<typeof results>>) => found!.cohorts.map((cohort) => [cohort.name, cohort.responses]);
      const found = (await results())!;
      // Added in this order, which is neither the names' nor the ids'.
      expect(found.cohorts).toEqual([
        { id: cohorts.promoters, name: "Promoters", responses: 2 },
        { id: cohorts.food, name: "Liked the food", responses: 2 },
        { id: cohorts.detractors, name: "Detractors", responses: 1 },
      ]);
      // The cohorts take nothing from the other numbers: a response in two of them is still one response.
      expect(found.responses).toMatchObject({ total: 5, completed: 2, partial: 1, declined: 1, started: 1 });
      // The team's own test gave a 0, and is a detractor only when tests are counted.
      expect(named(await results({ includeTests: true }))).toEqual([["Promoters", 2], ["Liked the food", 2], ["Detractors", 2]]);
      // The 3rd in Regina has the chat and the browser call, not the phone call of the evening before.
      expect(named(await results({ from: "2026-11-03", to: "2026-11-03" }))).toEqual([["Promoters", 1], ["Liked the food", 2], ["Detractors", 1]]);
      // A cohort stays listed when the choice leaves none of its responses in view.
      expect(named(await results({ channel: "voice" }))).toEqual([["Promoters", 1], ["Liked the food", 0], ["Detractors", 0]]);
      expect(named(await results({ from: "2026-11-04" }))).toEqual([["Promoters", 0], ["Liked the food", 0], ["Detractors", 0]]);
    });
  });

  it("narrows to a cohort, and then shows how far the others overlap it", async () => {
    await rollbackTest(async (tx) => {
      const { cohorts, ids, results, list } = await cohortScene(tx);
      const shown = async (filter: SurveyResultsFilter) => (await list({ filter }))!.responses.map((response) => response.id);

      const happy = (await results({ cohortId: cohorts.promoters }))!;
      expect(happy.responses).toMatchObject({ total: 2, completed: 1, partial: 1, declined: 0, started: 0, spoken: 2, typed: 0 });
      expect(happy.days).toEqual([{ day: "2026-11-02", spoken: 1, typed: 0 }, { day: "2026-11-03", spoken: 1, typed: 0 }]);
      expect(happy.questions[0]).toMatchObject({ key: "recommend", answered: 2, unclear: 0, figures: { distribution: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1] } });
      // What the period has stays on offer, as with every other choice.
      expect(happy.channels).toEqual([{ channel: "voice", responses: 1 }, { channel: "web_voice", responses: 1 }, { channel: "web_chat", responses: 0 }]);
      // One of the two promoters liked the food, and neither is a detractor.
      expect(happy.cohorts.map((cohort) => [cohort.name, cohort.responses])).toEqual([["Promoters", 2], ["Liked the food", 1], ["Detractors", 0]]);
      expect(await shown({ cohortId: cohorts.promoters })).toEqual([ids.browser, ids.phone]);

      expect(await shown({ cohortId: cohorts.food })).toEqual([ids.browser, ids.chat]);
      expect(await shown({ cohortId: cohorts.detractors })).toEqual([ids.chat]);
      expect(await shown({ cohortId: cohorts.detractors, includeTests: true })).toEqual([ids.test, ids.chat]);
      // Choices add up: the promoters who came in by the window's sign, and no promoter wrote in a chat.
      expect(await shown({ cohortId: cohorts.promoters, language: "fr" })).toEqual([ids.browser]);
      expect(await shown({ cohortId: cohorts.promoters, channel: "web_chat" })).toEqual([]);
      const typedFood = (await results({ cohortId: cohorts.food, channel: "web_chat" }))!;
      expect(typedFood.responses.total).toBe(1);
      expect(typedFood.cohorts.map((cohort) => [cohort.name, cohort.responses])).toEqual([["Promoters", 0], ["Liked the food", 1], ["Detractors", 1]]);

      // A page keeps the cohort it was started with.
      const first = (await list({ filter: { cohortId: cohorts.food }, limit: 1 }))!;
      expect(first.responses.map((response) => response.id)).toEqual([ids.browser]);
      const rest = (await list({ filter: { cohortId: cohorts.food }, limit: 1, cursor: first.nextCursor }))!;
      expect(rest.responses.map((response) => response.id)).toEqual([ids.chat]);
    });
  });

  it("says which cohorts each listed response is in, and the comparison that put it there", async () => {
    await rollbackTest(async (tx) => {
      const { cohorts, ids, list } = await cohortScene(tx);
      const page = (await list({ filter: { includeTests: true } }))!;
      expect(page.responses.map((response) => [response.id, response.cohorts])).toEqual([
        [ids.test, [{ id: cohorts.detractors, name: "Detractors", reason: "recommend ≤ 6" }]],
        // A conversation still going on is in no cohort, and one that was declined answered nothing.
        [ids.started, []],
        [ids.declined, []],
        // In the order the cohorts were added.
        [ids.browser, [{ id: cohorts.promoters, name: "Promoters", reason: "recommend ≥ 9" }, { id: cohorts.food, name: "Liked the food", reason: "liked includes food" }]],
        [ids.chat, [{ id: cohorts.food, name: "Liked the food", reason: "liked includes food" }, { id: cohorts.detractors, name: "Detractors", reason: "recommend ≤ 6" }]],
        [ids.phone, [{ id: cohorts.promoters, name: "Promoters", reason: "recommend ≥ 9" }]],
      ]);
      // Narrowed to one cohort, a response still says every cohort it is in.
      const [chat] = (await list({ filter: { cohortId: cohorts.detractors } }))!.responses;
      expect(chat!.cohorts.map((cohort) => cohort.name)).toEqual(["Liked the food", "Detractors"]);
    });
  });

  it("finds nothing in a cohort the survey doesn't have, another business's among them", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, bakery, theirs, cohorts, results, list } = await cohortScene(tx);
      for (const cohortId of [randomUUID(), cohorts.theirs]) {
        const found = (await results({ cohortId }))!;
        expect(found.responses).toMatchObject({ total: 0, completed: 0, started: 0 });
        expect(found).toMatchObject({ days: [], versions: [] });
        // The survey's own cohorts are still there to choose from, and the bakery's isn't one of them.
        expect(found.cohorts).toEqual([
          { id: cohorts.promoters, name: "Promoters", responses: 0 },
          { id: cohorts.food, name: "Liked the food", responses: 0 },
          { id: cohorts.detractors, name: "Detractors", responses: 0 },
        ]);
        expect((await list({ filter: { cohortId } }))!.responses).toEqual([]);
      }
      // The bakery's one response, a 3, is in the bakery's cohort, which only its own team reads.
      const own = (await owner(tx, bakery, ({ businessId }) => getSurveyResultsInTransaction(tx, { businessId, surveyId: theirs.surveyId, filter: { cohortId: cohorts.theirs } })))!;
      expect(own.responses.total).toBe(1);
      expect(own.cohorts).toEqual([{ id: cohorts.theirs, name: "Unhappy", responses: 1 }]);
      // And one of the café's cohorts is none of the bakery's, whoever asks.
      expect(await owner(tx, cafe, () => getSurveyResultsInTransaction(tx, { businessId: bakery.businessId, surveyId: theirs.surveyId, filter: { cohortId: cohorts.theirs } }))).toBeNull();
      const crossed = (await owner(tx, bakery, ({ businessId }) => getSurveyResultsInTransaction(tx, { businessId, surveyId: theirs.surveyId, filter: { cohortId: cohorts.promoters } })))!;
      expect(crossed.responses.total).toBe(0);
    });
  });

  it("never reads another business's survey or its responses", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, bakery, theirs, results } = await scene(tx);
      // The bakery's one response, a 3, is in none of the café's numbers.
      expect((await results())!.questions[0]).toMatchObject({ answered: 3, figures: { distribution: [0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1] } });
      // The café's owner asking for the bakery's survey finds none, under either business's name.
      expect(await owner(tx, cafe, ({ businessId }) => getSurveyResultsInTransaction(tx, { businessId, surveyId: theirs.surveyId }))).toBeNull();
      expect(await owner(tx, cafe, () => getSurveyResultsInTransaction(tx, { businessId: bakery.businessId, surveyId: theirs.surveyId }))).toBeNull();
      expect(await owner(tx, cafe, ({ businessId }) => listSurveyResponsesInTransaction(tx, { businessId, surveyId: theirs.surveyId }))).toBeNull();
      expect(await owner(tx, cafe, () => listSurveyResponsesInTransaction(tx, { businessId: bakery.businessId, surveyId: theirs.surveyId }))).toBeNull();
      expect(await owner(tx, cafe, ({ businessId }) => getSurveyResultsInTransaction(tx, { businessId, surveyId: "not-a-survey" }))).toBeNull();
      // Its own owner reads it.
      const own = (await owner(tx, bakery, ({ businessId }) => getSurveyResultsInTransaction(tx, { businessId, surveyId: theirs.surveyId })))!;
      expect(own.responses.total).toBe(1);
      expect(own.questions[1]!.latest.map((answer) => answer.text)).toEqual(["Stale bread"]);
    });
  });

  it("counts days in UTC for a business whose time zone the database doesn't know", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, ids, results, list } = await scene(tx);
      await tx.update(businesses).set({ timezone: "Mars/Olympus_Mons" }).where(eq(businesses.id, cafe.businessId));
      const found = (await results())!;
      expect(found.timezone).toBe("UTC");
      // The first call, at 05:30 UTC on the 3rd, is of the 3rd now.
      expect(found.days[0]).toEqual({ day: "2026-11-03", spoken: 2, typed: 1 });
      expect((await list({ filter: { to: "2026-11-03" } }))!.responses.map((response) => response.id)).toEqual([ids.browser, ids.chat, ids.phone]);
      // A zone written in another case is still the business's.
      await tx.update(businesses).set({ timezone: "america/regina" }).where(eq(businesses.id, cafe.businessId));
      expect((await results())!.timezone).toBe("America/Regina");
    });
  });

  it("keeps the name of an archived receptionist and a paused sign on the responses they brought", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, windowSign, results } = await scene(tx);
      await tx.update(receptionistProfiles).set({ archivedAt: new Date(), status: "paused" }).where(and(eq(receptionistProfiles.businessId, cafe.businessId), eq(receptionistProfiles.id, cafe.eventsId)));
      await tx.update(entryLinks).set({ status: "paused" }).where(eq(entryLinks.id, windowSign));
      const found = (await results())!;
      expect(found.receptionists.map((receptionist) => receptionist.name)).toEqual(["Events", "Visit survey"]);
      expect(found.signs.map((sign) => sign.label)).toEqual(["Door", "Front window", ""]);
    });
  });
});
