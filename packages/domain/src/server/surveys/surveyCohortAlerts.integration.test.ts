import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  billingAccounts,
  businessMemberships,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  operatorNotificationDeliveries,
  operatorNotificationPreferences,
  outboxMessages,
  rlsContextStatement,
  surveyAnswers,
  surveyResponseCohorts,
  surveyResponses,
  users,
  widgetVisitors,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { SURVEY_DEFINITION_FORMAT, surveyCohortAlertKey, type SurveyCohortAlert, type SurveyCohortRule, type SurveyDefinition } from "@lobbystack/shared";

import { defaultOperatorNotificationEventPreferences, queueDailyOperatorSummaries } from "../notifications";
import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { finishChatSurveyResponse, openChatSurveyResponse, saveChatSurveyAnswers } from "./surveyAnswers";
import { surveyCohortAlertText } from "./surveyCohortAlerts";
import { createSurveyCohortInTransaction, readSurveyCohortSortJob, sortSurveyCohortsPage, updateSurveyCohortInTransaction } from "./surveyCohorts";
import { saveCallSurveyFill } from "./surveyFill";
import { startSurveyResponse } from "./surveyResponses";
import { createSurveyInTransaction, publishSurveyInTransaction } from "./surveys";

/** Each contact gets the next number: two random ones in one business could match, which `contacts_business_phone_unique` refuses. */
let phonesMade = 0;
const nextPhone = () => `+1604555${String(++phonesMade).padStart(4, "0")}`;

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey cohort alert integration tests require a dedicated local test database.");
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

type Business = { context: { db: Database }; userId: string; email: string; businessId: string; visitsId: string };

/** Runs a dashboard step as the business's owner, under its row level security, then hands the connection back to the migrator. */
async function owner<T>(tx: DatabaseTransaction, business: Pick<Business, "userId" | "businessId">, run: (actor: { businessId: string; actorUserId: string }) => Promise<T>): Promise<T> {
  await tx.execute(sql`set local role lobbystack_app`);
  await tx.execute(rlsContextStatement({ userId: business.userId, businessId: business.businessId, actorType: "operator" }));
  try {
    return await run({ businessId: business.businessId, actorUserId: business.userId });
  } finally {
    await tx.execute(sql`reset role`);
  }
}

/**
 * Runs a step under the worker's own login, which is what settles a response
 * in production: a call's reading in the worker, a chat's answers in the
 * route that answers the visitor. An alert finds the team only under that
 * login, since the database names an alert's recipients to it alone
 * (app.resolve_operator_notification_recipients). Taking the worker's role
 * within another login, as the other survey tests do, would queue nothing.
 */
async function asWorker<T>(tx: DatabaseTransaction, run: () => Promise<T>): Promise<T> {
  await tx.execute(sql`set local session authorization lobbystack_worker`);
  try {
    return await run();
  } finally {
    await tx.execute(sql`reset session authorization`);
  }
}

/** A Pro business with its owner, who has never opened the notification settings, and a receptionist for its visit survey. */
async function seedBusiness(tx: DatabaseTransaction): Promise<Business> {
  const userId = randomUUID();
  const email = `${userId}@example.invalid`;
  await tx.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Riley Owner" });
  await tx.execute(sql`set local role lobbystack_app`);
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name: "Kitsilano Coffee", timezone: "America/Regina", businessType: "restaurant", deploymentMode: "cloud" });
  await tx.execute(sql`reset role`);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const visits = await owner(tx, { userId, businessId }, (actor) => createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: `visits-${userId.slice(0, 8)}` } }));
  return { context, userId, email, businessId, visitsId: visits.id };
}

/** Someone else on the team, with what they chose for this alert if they chose. */
async function teammate(tx: DatabaseTransaction, business: Business, chose?: { email: boolean; sms: boolean }) {
  const userId = randomUUID();
  const email = `${userId}@example.invalid`;
  await tx.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Sam Viewer" });
  await tx.insert(businessMemberships).values({ businessId: business.businessId, userId, role: "viewer" });
  if (chose) await tx.insert(operatorNotificationPreferences).values({ businessId: business.businessId, userId, eventPreferences: { ...defaultOperatorNotificationEventPreferences(), surveyCohort: chose } });
  return { userId, email };
}

/** A score, a question only a low score brings, and how many came. */
const definition: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the café's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 2,
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true },
    { key: "waited", label: "Waited long", ask: "Did you have to wait long?", type: "yes_no", required: false, onlyIf: { question: "recommend", operator: "at_most", value: 6 } },
    { key: "party", label: "Party", ask: "How many people were in your group?", type: "number", required: false, min: 1, max: 30 },
  ],
};

type Survey = { surveyId: string; versionId: string };

/** The key of the alert for a response in a cohort of a survey. */
const keyOf = (survey: Survey, cohortId: string, responseId: string) => surveyCohortAlertKey({ surveyId: survey.surveyId, cohortId, responseId });

async function published(tx: DatabaseTransaction, business: Business): Promise<Survey> {
  const survey = await owner(tx, business, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback", draft: definition } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
  });
  return { surveyId: survey.id, versionId: survey.currentVersion!.id };
}

const detractors: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };
const promoters: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_least", value: 9 }] };

async function addCohort(tx: DatabaseTransaction, business: Business, survey: Survey, cohort: { name: string; rule: SurveyCohortRule; alert: SurveyCohortAlert; description?: string }) {
  return await owner(tx, business, (actor) => createSurveyCohortInTransaction(tx, { ...actor, surveyId: survey.surveyId, cohort: { description: "", ...cohort } }));
}

type Entries = Parameters<typeof saveCallSurveyFill>[1]["entries"];
/** A spoken answer as a reading of a call hands it over. */
const said = (key: string, value: number | boolean): Entries[number] => ({ key, status: "answered", value, quote: "", source: "voice" });

/**
 * A call that ran the survey, from its start to the reading of its answers,
 * each as the worker runs it. Returns the response's id.
 */
async function called(tx: DatabaseTransaction, business: Business, survey: Survey, entries: Entries, status: "completed" | "partial" | "declined", from: { channel: "voice" | "web_voice"; test?: boolean } = { channel: "voice" }): Promise<string> {
  const [contact] = await tx.insert(contacts).values({ businessId: business.businessId, phone: nextPhone() }).returning({ id: contacts.id });
  const [conversation] = await tx.insert(conversations).values({ businessId: business.businessId, contactId: contact!.id, channel: "voice", receptionistId: business.visitsId }).returning({ id: conversations.id });
  const [call] = await tx.insert(calls).values({ businessId: business.businessId, conversationId: conversation!.id, contactId: contact!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date(), receptionistId: business.visitsId }).returning({ id: calls.id });
  const responseId = await asWorker(tx, () => startSurveyResponse(business.context, { businessId: business.businessId, surveyId: survey.surveyId, surveyVersionId: survey.versionId, receptionistId: business.visitsId, callId: call!.id, ...from }));
  expect(responseId).not.toBeNull();
  expect(await asWorker(tx, () => saveCallSurveyFill(business.context, { businessId: business.businessId, responseId: responseId!, entries, status }))).toBe(true);
  return responseId!;
}

/** The alerts queued for a business's team, in the order of their keys and then of who they are for. */
async function alerts(tx: DatabaseTransaction, business: Business) {
  const rows = await tx.select({
    userId: operatorNotificationDeliveries.userId,
    eventKind: operatorNotificationDeliveries.eventKind,
    eventKey: operatorNotificationDeliveries.eventKey,
    channel: operatorNotificationDeliveries.channel,
    destination: operatorNotificationDeliveries.destination,
    subject: operatorNotificationDeliveries.subject,
    body: operatorNotificationDeliveries.body,
  }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, business.businessId));
  return rows.sort((a, b) => a.eventKey.localeCompare(b.eventKey) || a.userId.localeCompare(b.userId));
}

/** The keys of the alerts queued for a business's team, sorted. */
async function alertKeys(tx: DatabaseTransaction, business: Business): Promise<string[]> {
  return (await alerts(tx, business)).map((alert) => alert.eventKey);
}

const cohortsOf = async (tx: DatabaseTransaction, responseId: string) => (await tx.select({ cohortId: surveyResponseCohorts.cohortId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.responseId, responseId))).map((row) => row.cohortId);

describe.skipIf(!testUrl)("the team's alert for a response that joins a cohort, against PostgreSQL under the worker's login", () => {
  it("tells the team of a call's response that joins a cohort which asks for it, and of no other", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const reader = await teammate(tx, cafe);
      // Someone who turned this alert off for themselves hears nothing.
      await teammate(tx, cafe, { email: false, sms: false });
      const survey = await published(tx, cafe);
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", description: "Call them back within a day", rule: detractors, alert: "team" });
      const high = await addCohort(tx, cafe, survey, { name: "Promoters", rule: promoters, alert: "none" });
      const waited = await addCohort(tx, cafe, survey, { name: "Kept waiting", rule: { match: "all", conditions: [{ question: "waited", operator: "equals", value: true }] }, alert: "team" });

      // A high score joins a cohort nobody asked to hear of, and one who answered nothing joins none.
      const happy = await called(tx, cafe, survey, [said("recommend", 10)], "completed");
      await called(tx, cafe, survey, [], "declined");
      expect(await cohortsOf(tx, happy)).toEqual([high.id]);
      expect(await alerts(tx, cafe)).toEqual([]);

      const unhappy = await called(tx, cafe, survey, [said("recommend", 3), said("waited", true)], "partial");
      expect((await cohortsOf(tx, unhappy)).sort()).toEqual([low.id, waited.id].sort());
      const queued = await alerts(tx, cafe);
      // One alert for each cohort it joined, to each person who takes it: by email, as an alert goes until someone says otherwise.
      const to = [cafe, reader].sort((a, b) => a.userId.localeCompare(b.userId));
      const expected = [
        { eventKey: keyOf(survey, low.id, unhappy), ...surveyCohortAlertText({ survey: "Visit feedback", cohort: "Detractors", description: "Call them back within a day", channel: "voice", test: false }) },
        { eventKey: keyOf(survey, waited.id, unhappy), ...surveyCohortAlertText({ survey: "Visit feedback", cohort: "Kept waiting", description: "", channel: "voice", test: false }) },
      ].sort((a, b) => a.eventKey.localeCompare(b.eventKey));
      expect(queued).toEqual(expected.flatMap((alert) => to.map((person) => ({ userId: person.userId, eventKind: "surveyCohort", channel: "email", destination: person.email, ...alert }))));
      // The words carry no answer: neither the score nor what the rule compared it with.
      expect(queued.map((alert) => `${alert.subject} ${alert.body}`).join(" ")).not.toMatch(/\d/);

      // Each is handed to the job that sends it.
      const deliveries = await tx.select({ id: operatorNotificationDeliveries.id }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, cafe.businessId));
      const sends = await tx.select({ aggregateId: outboxMessages.aggregateId }).from(outboxMessages).where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "notification.dispatch")));
      expect(sends.map((send) => send.aggregateId).sort()).toEqual(deliveries.map((delivery) => delivery.id).sort());
      expect(deliveries).toHaveLength(4);
    });
  });

  it("says of a test call's response that it is one", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors, alert: "team" });
      const tried = await called(tx, cafe, survey, [said("recommend", 2)], "partial", { channel: "web_voice", test: true });
      const [alert] = await alerts(tx, cafe);
      expect(alert).toMatchObject({ userId: cafe.userId, eventKey: keyOf(survey, low.id, tried), subject: "Test survey response in Detractors" });
      expect(alert?.body).toContain("A test response to the survey \"Visit feedback\" joined the cohort \"Detractors\".");
      expect(await alerts(tx, cafe)).toHaveLength(1);
    });
  });

  it("tells of a chat's response once for a cohort, however often it leaves and joins again", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors, alert: "team" });
      const high = await addCohort(tx, cafe, survey, { name: "Promoters", rule: promoters, alert: "team" });
      const visitorId = randomUUID();
      await tx.insert(widgetVisitors).values({ id: visitorId, businessId: cafe.businessId });
      const [chat] = await tx.insert(conversations).values({ businessId: cafe.businessId, widgetVisitorId: visitorId, channel: "web_chat", status: "open", automationState: "ai_active", receptionistId: cafe.visitsId }).returning({ id: conversations.id });
      const opened = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat!.id, survey: { id: survey.surveyId, versionId: survey.versionId, definition }, receptionistId: cafe.visitsId }));
      const responseId = opened!.responseId;
      const of = { businessId: cafe.businessId, responseId, definition, context: { today: "2026-12-01" } };
      const save = (answers: Parameters<typeof saveChatSurveyAnswers>[1]["answers"]) => asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...of, answers }));
      const forLow = keyOf(survey, low.id, responseId);
      const forHigh = keyOf(survey, high.id, responseId);

      // A low score with questions still to come: the response is under way, and nobody is told yet.
      expect((await save([{ key: "recommend", status: "answered", value: 4 }]))?.status).toBe("started");
      expect(await alertKeys(tx, cafe)).toEqual([]);
      // The visitor stops there, so the response is over as it stands.
      expect((await asWorker(tx, () => finishChatSurveyResponse(cafe.context, of)))?.status).toBe("partial");
      expect(await alertKeys(tx, cafe)).toEqual([forLow]);
      expect((await alerts(tx, cafe))[0]?.body).toContain("It came from a website chat.");
      // They go on after all and finish: out of the cohort and in it again, which is not news a second time.
      expect((await save([{ key: "waited", status: "answered", value: false }]))?.status).toBe("started");
      expect(await cohortsOf(tx, responseId)).toEqual([]);
      expect((await save([{ key: "party", status: "answered", value: 2 }]))?.status).toBe("completed");
      expect(await cohortsOf(tx, responseId)).toEqual([low.id]);
      expect(await alertKeys(tx, cafe)).toEqual([forLow]);
      // A corrected score moves the response to another cohort, which is told of it.
      expect((await save([{ key: "recommend", status: "answered", value: 9 }]))?.status).toBe("completed");
      expect(await cohortsOf(tx, responseId)).toEqual([high.id]);
      expect(await alertKeys(tx, cafe)).toEqual([forLow, forHigh].sort());
      // Corrected back, it joins the first cohort a third time, and the team has heard of it there.
      expect((await save([{ key: "recommend", status: "answered", value: 2 }]))?.status).toBe("started");
      expect((await save([{ key: "waited", status: "answered", value: true }]))?.status).toBe("completed");
      expect(await cohortsOf(tx, responseId)).toEqual([low.id]);
      expect(await alertKeys(tx, cafe)).toEqual([forLow, forHigh].sort());
    });
  });

  it("tells nobody of the earlier responses a rule's job sorts, or of those in a cohort when its alert is turned on", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      // Two responses from before the survey had a cohort: settled, and sorted by nothing.
      const earlier: string[] = [];
      for (const [index, recommend] of [1, 5].entries()) {
        const startedAt = new Date(Date.UTC(2026, 10, 3, 18, index));
        const [response] = await tx.insert(surveyResponses).values({ businessId: cafe.businessId, surveyId: survey.surveyId, surveyVersionId: survey.versionId, channel: "voice", status: "completed", startedAt, endedAt: new Date(startedAt.getTime() + 120_000) }).returning({ id: surveyResponses.id });
        await tx.insert(surveyAnswers).values({ businessId: cafe.businessId, responseId: response!.id, questionKey: "recommend", status: "answered", value: recommend, source: "voice" });
        earlier.push(response!.id);
      }
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors, alert: "team" });
      const high = await addCohort(tx, cafe, survey, { name: "Promoters", rule: promoters, alert: "none" });

      // The job puts both in the cohort, under the same login that would find the team, and queues no alert.
      const jobs = await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "survey.sortCohorts")));
      expect(jobs).toHaveLength(2);
      for (const { payload } of jobs) {
        const job = readSurveyCohortSortJob(payload as Record<string, unknown>);
        expect(job).toBeDefined();
        expect((await asWorker(tx, () => sortSurveyCohortsPage(cafe.context, { businessId: cafe.businessId, ...job! }))).done).toBe(true);
      }
      const inLow = await tx.select({ responseId: surveyResponseCohorts.responseId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.cohortId, low.id));
      expect(inLow.map((row) => row.responseId).sort()).toEqual([...earlier].sort());
      expect(await alerts(tx, cafe)).toEqual([]);

      // A response joins the cohort that tells nobody. Turning that cohort's alert on afterwards is no news of it.
      const before = await called(tx, cafe, survey, [said("recommend", 10)], "completed");
      expect(await cohortsOf(tx, before)).toEqual([high.id]);
      const changed = await owner(tx, cafe, (actor) => updateSurveyCohortInTransaction(tx, { ...actor, surveyId: survey.surveyId, cohortId: high.id, patch: { alert: "team" } }));
      expect(changed).toMatchObject({ alert: "team", sorting: false });
      expect(await alerts(tx, cafe)).toEqual([]);
      // The next one to join is told of.
      const after = await called(tx, cafe, survey, [said("recommend", 9)], "completed");
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, high.id, after)]);
      // Turned off again, the cohort goes quiet.
      await owner(tx, cafe, (actor) => updateSurveyCohortInTransaction(tx, { ...actor, surveyId: survey.surveyId, cohortId: high.id, patch: { alert: "none" } }));
      await called(tx, cafe, survey, [said("recommend", 10)], "completed");
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, high.id, after)]);
    });
  });

  it("counts each alert in the next day's summary, so a response that joined two cohorts counts twice", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      // The owner takes the daily summary, from the first minute of the day.
      await tx.insert(operatorNotificationPreferences).values({ businessId: cafe.businessId, userId: cafe.userId, eventPreferences: defaultOperatorNotificationEventPreferences(), dailySummaryEnabled: true, dailySummarySendTime: "00:00" });
      const survey = await published(tx, cafe);
      await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors, alert: "team" });
      await addCohort(tx, cafe, survey, { name: "Kept waiting", rule: { match: "all", conditions: [{ question: "waited", operator: "equals", value: true }] }, alert: "team" });
      await called(tx, cafe, survey, [said("recommend", 3), said("waited", true)], "partial");
      await called(tx, cafe, survey, [said("recommend", 10)], "completed");
      expect(await alerts(tx, cafe)).toHaveLength(2);

      // A day after the alerts were queued, by the clock that dated them. The café's time zone never changes its clocks.
      const clock = await tx.execute(sql`select now() as now`);
      const tomorrow = new Date(new Date((clock.rows[0] as { now: string | Date }).now).getTime() + 86_400_000);
      expect(await asWorker(tx, () => queueDailyOperatorSummaries(cafe.context, { businessId: cafe.businessId, now: tomorrow }))).toEqual({ eligible: 1, queued: 1 });
      const summaries = (await alerts(tx, cafe)).filter((alert) => alert.eventKind === "dailyDigest");
      expect(summaries).toHaveLength(1);
      expect(summaries[0]).toMatchObject({ userId: cafe.userId, channel: "email", subject: "Daily summary for Kitsilano Coffee" });
      expect(summaries[0]?.body).toMatch(/, Kitsilano Coffee had 2 alerts:\n\nSurvey cohort alerts: 2$/);
    });
  });
});
