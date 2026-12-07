import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  billingAccounts,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  outboxMessages,
  rlsContextStatement,
  surveyAnswers,
  surveyResponseCohorts,
  surveyResponses,
  users,
  webhookDeliveries,
  webhookEndpoints,
  webhookEvents,
  widgetVisitors,
  withBusinessTransaction,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { apiWebhookEventSchemas, PUBLIC_API_VERSION, SURVEY_DEFINITION_FORMAT, type ApiSurveyResponse, type ApiSurveyResponseCohortAssigned, type SurveyCohortRule, type SurveyDefinition, type WebhookEventType } from "@lobbystack/shared";

import { getSurveyResponseForApi } from "../publicApi/surveys";
import { emitWebhookEventInTransaction } from "../publicApi/webhooks";
import { encryptWebhookSecret, generateWebhookSecret } from "../publicApi/webhookTransport";
import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { finishChatSurveyResponse, openChatSurveyResponse, saveChatSurveyAnswers } from "./surveyAnswers";
import { createSurveyCohortInTransaction, readSurveyCohortSortJob, sortSurveyCohortsPage } from "./surveyCohorts";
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
    throw new Error("Survey webhook integration tests require a dedicated local test database.");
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

type Business = { context: { db: Database }; userId: string; businessId: string; visitsId: string };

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
 * route that answers the visitor. So an event is recorded here with exactly
 * what that login may read and write.
 */
async function asWorker<T>(tx: DatabaseTransaction, run: () => Promise<T>): Promise<T> {
  await tx.execute(sql`set local session authorization lobbystack_worker`);
  try {
    return await run();
  } finally {
    await tx.execute(sql`reset session authorization`);
  }
}

/** A Pro business with its owner and a receptionist for its visit survey. */
async function seedBusiness(tx: DatabaseTransaction, name = "Kitsilano Coffee"): Promise<Business> {
  const userId = randomUUID();
  const email = `${userId}@example.invalid`;
  await tx.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Riley Owner" });
  await tx.execute(sql`set local role lobbystack_app`);
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name, timezone: "America/Regina", businessType: "restaurant", deploymentMode: "cloud" });
  await tx.execute(sql`reset role`);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const visits = await owner(tx, { userId, businessId }, (actor) => createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: `visits-${userId.slice(0, 8)}` } }));
  return { context, userId, businessId, visitsId: visits.id };
}

/** A score, a question only a low score brings, and whether the team may get in touch. */
const definition: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 2,
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true },
    { key: "waited", label: "Waited long", ask: "Did you have to wait long?", type: "yes_no", required: false, onlyIf: { question: "recommend", operator: "at_most", value: 6 } },
    { key: "follow_up", label: "Follow-up", ask: "May the manager contact you about your answers?", type: "yes_no", required: false, role: "follow_up_consent" },
  ],
};

type Survey = { surveyId: string; versionId: string };

async function published(tx: DatabaseTransaction, business: Business): Promise<Survey> {
  const survey = await owner(tx, business, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback", draft: definition } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
  });
  return { surveyId: survey.id, versionId: survey.currentVersion!.id };
}

const detractors: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };
const promoters: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_least", value: 9 }] };
const keptWaiting: SurveyCohortRule = { match: "all", conditions: [{ question: "waited", operator: "equals", value: true }] };

async function addCohort(tx: DatabaseTransaction, business: Business, survey: Survey, cohort: { name: string; rule: SurveyCohortRule; alert?: "none" | "team" }) {
  return await owner(tx, business, (actor) => createSurveyCohortInTransaction(tx, { ...actor, surveyId: survey.surveyId, cohort: { description: "", alert: "none", ...cohort } }));
}

const BOTH = ["survey_response.completed", "survey_response.cohort_assigned"] as const satisfies readonly WebhookEventType[];

/** An endpoint of the business that takes these events. */
async function subscribe(tx: DatabaseTransaction, business: Business, events: readonly WebhookEventType[], status: "enabled" | "disabled" = "enabled"): Promise<string> {
  const [endpoint] = await tx.insert(webhookEndpoints).values({ businessId: business.businessId, url: `https://hooks.example.com/${randomUUID()}`, events: [...events], status, encryptedSecret: encryptWebhookSecret(generateWebhookSecret()) }).returning({ id: webhookEndpoints.id });
  return endpoint!.id;
}

type Entries = Parameters<typeof saveCallSurveyFill>[1]["entries"];
/** A spoken answer as a reading of a call hands it over. */
const said = (key: string, value: number | boolean): Entries[number] => ({ key, status: "answered", value, quote: "", source: "voice" });

type Call = { responseId: string; callId: string; contactId: string };

/** A call that is running the survey, as the worker starts its response. `contactId` for a caller who has called before. */
async function calling(tx: DatabaseTransaction, business: Business, survey: Survey, from: { contactId?: string; test?: boolean } = {}): Promise<Call> {
  const contactId = from.contactId ?? (await tx.insert(contacts).values({ businessId: business.businessId, name: "Ada Caller", phone: nextPhone() }).returning({ id: contacts.id }))[0]!.id;
  const [conversation] = await tx.insert(conversations).values({ businessId: business.businessId, contactId, channel: "voice", receptionistId: business.visitsId }).returning({ id: conversations.id });
  const [call] = await tx.insert(calls).values({ businessId: business.businessId, conversationId: conversation!.id, contactId, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date(), receptionistId: business.visitsId }).returning({ id: calls.id });
  const responseId = await asWorker(tx, () => startSurveyResponse(business.context, { businessId: business.businessId, surveyId: survey.surveyId, surveyVersionId: survey.versionId, receptionistId: business.visitsId, callId: call!.id, channel: from.test ? "web_voice" : "voice", ...(from.test ? { test: true } : {}) }));
  expect(responseId).not.toBeNull();
  return { responseId: responseId!, callId: call!.id, contactId };
}

/** The reading of a call's answers, as the worker saves it. */
async function settle(tx: DatabaseTransaction, business: Business, call: Call, entries: Entries, status: "completed" | "partial" | "declined"): Promise<boolean> {
  return await asWorker(tx, () => saveCallSurveyFill(business.context, { businessId: business.businessId, responseId: call.responseId, entries, status }));
}

/** A call that ran the survey, from its start to the reading of its answers. */
async function called(tx: DatabaseTransaction, business: Business, survey: Survey, entries: Entries, status: "completed" | "partial" | "declined", from: { contactId?: string; test?: boolean } = {}): Promise<Call> {
  const call = await calling(tx, business, survey, from);
  expect(await settle(tx, business, call, entries, status)).toBe(true);
  return call;
}

type Sent = { id: string; type: string; data: ApiSurveyResponse & Partial<Pick<ApiSurveyResponseCohortAssigned, "cohort">> };

/**
 * The events recorded for a business. Each is checked against what the
 * contract publishes for its type: the envelope and its data, with no field
 * the schema doesn't name.
 */
async function sent(tx: DatabaseTransaction, business: Business): Promise<Sent[]> {
  const rows = await tx.select({ id: webhookEvents.id, type: webhookEvents.type, payload: webhookEvents.payload }).from(webhookEvents).where(eq(webhookEvents.businessId, business.businessId));
  return rows.map((row) => {
    const schema = apiWebhookEventSchemas[row.type as WebhookEventType];
    expect(schema, row.type).toBeDefined();
    // Parsing drops what a schema doesn't name, so an equal result means nothing was dropped.
    expect(schema.parse(row.payload)).toEqual(row.payload);
    expect(row.payload).toMatchObject({ id: row.id, type: row.type, api_version: PUBLIC_API_VERSION, business_id: business.businessId });
    return { id: row.id, type: row.type, data: row.payload.data as Sent["data"] };
  });
}

const ofType = (events: readonly Sent[], type: WebhookEventType) => events.filter((event) => event.type === type);
const types = (events: readonly Sent[]) => events.map((event) => event.type).sort();

/** The response as GET /surveys/{survey_id}/responses/{response_id} gives it to an API key of the business. */
async function read(tx: DatabaseTransaction, business: Business, survey: Survey, responseId: string): Promise<ApiSurveyResponse> {
  return await asWorker(tx, () => getSurveyResponseForApi(business.context, { businessId: business.businessId, apiKeyId: randomUUID() }, survey.surveyId, responseId));
}

const cohortsOf = async (tx: DatabaseTransaction, responseId: string) => (await tx.select({ cohortId: surveyResponseCohorts.cohortId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.responseId, responseId))).map((row) => row.cohortId);

describe.skipIf(!testUrl)("the webhook events about a survey response, against PostgreSQL under the worker's login", () => {
  it("sends survey_response.completed once when a call's response is settled, as the API gives the response", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const endpointId = await subscribe(tx, cafe, BOTH);

      // A response under way is nobody's news.
      const call = await calling(tx, cafe, survey);
      expect(await sent(tx, cafe)).toEqual([]);

      expect(await settle(tx, cafe, call, [said("recommend", 10), said("follow_up", true)], "completed")).toBe(true);
      const events = await sent(tx, cafe);
      expect(types(events)).toEqual(["survey_response.completed"]);
      const [event] = events;
      // The event carries what a GET of the response answers with.
      expect(event!.data).toEqual(await read(tx, cafe, survey, call.responseId));
      expect(event!.data).toMatchObject({ id: call.responseId, survey_id: survey.surveyId, version_id: survey.versionId, status: "completed", channel: "voice", test: false, repeat_of: null, call_id: call.callId, receptionist_id: cafe.visitsId, follow_up_consent: true, cohorts: [] });
      expect(event!.data.ended_at).not.toBeNull();
      expect(event!.data.answers.map((answer) => [answer.question_key, answer.status, answer.value, answer.text])).toEqual([["recommend", "answered", 10, "10"], ["follow_up", "answered", true, "yes"]]);
      // The caller said the team may get in touch, so the event says who they are.
      expect(event!.data.contact).toMatchObject({ id: call.contactId, name: "Ada Caller" });

      // One delivery to the endpoint, handed to the job that sends it.
      const deliveries = await tx.select({ id: webhookDeliveries.id, endpointId: webhookDeliveries.endpointId, status: webhookDeliveries.status }).from(webhookDeliveries).where(eq(webhookDeliveries.eventId, event!.id));
      expect(deliveries).toEqual([{ id: expect.any(String), endpointId, status: "pending" }]);
      const jobs = await tx.select({ aggregateId: outboxMessages.aggregateId, payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "webhook.deliver")));
      expect(jobs).toEqual([{ aggregateId: deliveries[0]!.id, payload: { deliveryId: deliveries[0]!.id, attempt: 1 } }]);

      // The same reading delivered twice saves nothing and sends nothing.
      expect(await settle(tx, cafe, call, [said("recommend", 2)], "partial")).toBe(false);
      expect(await sent(tx, cafe)).toHaveLength(1);
    });
  });

  it("is sent for a response that ended early too, which says how far it got and names nobody without a yes", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      await subscribe(tx, cafe, BOTH);
      const stopped = await called(tx, cafe, survey, [said("recommend", 3), said("waited", true)], "partial");
      const refused = await called(tx, cafe, survey, [], "declined");
      const saidNo = await called(tx, cafe, survey, [said("recommend", 9), said("follow_up", false)], "completed");
      const events = await sent(tx, cafe);
      expect(types(events)).toEqual(["survey_response.completed", "survey_response.completed", "survey_response.completed"]);
      const of = (call: Call) => events.find((event) => event.data.id === call.responseId)!.data;
      expect(of(stopped)).toMatchObject({ status: "partial", follow_up_consent: null, contact: null });
      expect(of(stopped).answers.map((answer) => answer.question_key)).toEqual(["recommend", "waited"]);
      expect(of(refused)).toMatchObject({ status: "declined", follow_up_consent: null, contact: null, answers: [] });
      expect(of(saidNo)).toMatchObject({ status: "completed", follow_up_consent: false, contact: null });
      // No event names a caller who didn't say yes.
      expect(JSON.stringify(events)).not.toContain("Ada Caller");
    });
  });

  it("says of a test conversation and of a repeat that it is one", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      await subscribe(tx, cafe, BOTH);
      const first = await called(tx, cafe, survey, [said("recommend", 8)], "completed");
      // The same caller within the survey's days, and the team's own test call.
      const again = await called(tx, cafe, survey, [said("recommend", 7)], "completed", { contactId: first.contactId });
      const tried = await called(tx, cafe, survey, [said("recommend", 1)], "partial", { test: true });
      const events = await sent(tx, cafe);
      expect(types(events)).toEqual(["survey_response.completed", "survey_response.completed", "survey_response.completed"]);
      const of = (call: Call) => events.find((event) => event.data.id === call.responseId)!.data;
      expect(of(first)).toMatchObject({ test: false, repeat_of: null });
      expect(of(again)).toMatchObject({ test: false, repeat_of: { id: first.responseId } });
      expect(of(tried)).toMatchObject({ test: true, repeat_of: null, channel: "web_voice" });
    });
  });

  it("sends survey_response.cohort_assigned for each cohort a response joins, whether or not the cohort alerts the team", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      await subscribe(tx, cafe, BOTH);
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors });
      const waited = await addCohort(tx, cafe, survey, { name: "Kept waiting", rule: keptWaiting, alert: "team" });
      await addCohort(tx, cafe, survey, { name: "Promoters", rule: promoters });

      const unhappy = await called(tx, cafe, survey, [said("recommend", 3), said("waited", true), said("follow_up", true)], "completed");
      expect((await cohortsOf(tx, unhappy.responseId)).sort()).toEqual([low.id, waited.id].sort());
      const events = await sent(tx, cafe);
      expect(types(events)).toEqual(["survey_response.cohort_assigned", "survey_response.cohort_assigned", "survey_response.completed"]);

      // The response is sorted before anything is sent, so the completed event names its cohorts.
      const [completed] = ofType(events, "survey_response.completed");
      expect(completed!.data).toEqual(await read(tx, cafe, survey, unhappy.responseId));
      expect(completed!.data.cohorts.map((cohort) => cohort.id).sort()).toEqual([low.id, waited.id].sort());
      expect(completed!.data.cohort).toBeUndefined();

      // Each join is an event of its own: the same response, and the cohort it is about.
      const joined = ofType(events, "survey_response.cohort_assigned");
      for (const event of joined) {
        expect(event.data).toEqual({ ...completed!.data, cohort: event.data.cohort });
        expect(completed!.data.cohorts).toContainEqual(event.data.cohort);
      }
      const about = new Map(joined.map((event) => [event.data.cohort!.id, event.data.cohort!]));
      expect([...about.keys()].sort()).toEqual([low.id, waited.id].sort());
      expect(about.get(low.id)).toEqual({ id: low.id, name: "Detractors", reason: expect.stringContaining("recommend") });
      expect(about.get(waited.id)).toEqual({ id: waited.id, name: "Kept waiting", reason: expect.stringContaining("waited") });

      // A response that joins no cohort sends the one event.
      const middling = await called(tx, cafe, survey, [said("recommend", 8)], "completed");
      expect(types((await sent(tx, cafe)).filter((event) => event.data.id === middling.responseId))).toEqual(["survey_response.completed"]);
    });
  });

  it("sends each end and each join of a website chat's response, and nothing while it is under way", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      await subscribe(tx, cafe, BOTH);
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors });
      const high = await addCohort(tx, cafe, survey, { name: "Promoters", rule: promoters });
      const visitorId = randomUUID();
      await tx.insert(widgetVisitors).values({ id: visitorId, businessId: cafe.businessId });
      const [chat] = await tx.insert(conversations).values({ businessId: cafe.businessId, widgetVisitorId: visitorId, channel: "web_chat", status: "open", automationState: "ai_active", receptionistId: cafe.visitsId }).returning({ id: conversations.id });
      const opened = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat!.id, survey: { id: survey.surveyId, versionId: survey.versionId, definition }, receptionistId: cafe.visitsId }));
      const responseId = opened!.responseId;
      const of = { businessId: cafe.businessId, responseId, definition, context: { today: "2026-12-01" } };
      const save = (answers: Parameters<typeof saveChatSurveyAnswers>[1]["answers"]) => asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...of, answers }));
      /** What has been sent so far, as each event's type, the status it carries and the cohort it is about. */
      const told = async () => (await sent(tx, cafe)).map((event) => `${event.type} ${event.data.status}${event.data.cohort ? ` ${event.data.cohort.name}` : ""}`).sort();
      const firstEnd = ["survey_response.cohort_assigned partial Detractors", "survey_response.completed partial"];
      const secondEnd = ["survey_response.cohort_assigned completed Detractors", "survey_response.completed completed"];

      // A low score with questions still to come: the response is under way.
      expect((await save([{ key: "recommend", status: "answered", value: 4 }]))?.status).toBe("started");
      expect(await told()).toEqual([]);
      // The visitor stops there, so the response is over as it stands, and in a cohort.
      expect((await asWorker(tx, () => finishChatSurveyResponse(cafe.context, of)))?.status).toBe("partial");
      expect(await told()).toEqual(firstEnd);
      // Stopping again changes nothing, so nothing is sent.
      expect((await asWorker(tx, () => finishChatSurveyResponse(cafe.context, of)))?.status).toBe("partial");
      expect(await told()).toEqual(firstEnd);
      // They go on after all: under way again, out of its cohort, and still nobody's news.
      expect((await save([{ key: "waited", status: "answered", value: false }]))?.status).toBe("started");
      expect(await cohortsOf(tx, responseId)).toEqual([]);
      expect(await told()).toEqual(firstEnd);
      // The last answer ends it a second time, and puts it in its cohort a second time.
      expect((await save([{ key: "follow_up", status: "answered", value: false }]))?.status).toBe("completed");
      expect(await told()).toEqual([...firstEnd, ...secondEnd].sort());
      // A corrected score in a response that stays completed is no new end. It is a new cohort.
      expect((await save([{ key: "recommend", status: "answered", value: 9 }]))?.status).toBe("completed");
      expect(await cohortsOf(tx, responseId)).toEqual([high.id]);
      expect(await told()).toEqual([...firstEnd, ...secondEnd, "survey_response.cohort_assigned completed Promoters"].sort());
      // The event about the new cohort carries the answers as they now stand.
      const [moved] = (await sent(tx, cafe)).filter((event) => event.data.cohort?.id === high.id);
      expect(moved!.data.answers.find((answer) => answer.question_key === "recommend")).toMatchObject({ value: 9, source: "chat" });
      expect(moved!.data).toMatchObject({ channel: "web_chat", conversation_id: chat!.id, call_id: null, cohorts: [{ id: high.id, name: "Promoters" }] });
      // An answer the survey refuses saves nothing and sends nothing.
      expect((await save([{ key: "recommend", status: "answered", value: 99 }]))?.refused).toEqual([{ key: "recommend", reason: "does_not_fit" }]);
      expect(await told()).toHaveLength(5);
      expect(low.id).not.toBe(high.id);
    });
  });

  it("goes only to an endpoint that is on and takes the event, and is not recorded for a business with none", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors });

      // No endpoint: the response is settled and sorted, and nothing is recorded.
      const before = await called(tx, cafe, survey, [said("recommend", 2)], "completed");
      expect(await cohortsOf(tx, before.responseId)).toEqual([low.id]);
      expect(await sent(tx, cafe)).toEqual([]);

      // One endpoint takes only the cohort event, one takes both but is off, and one takes other events.
      const cohortOnly = await subscribe(tx, cafe, ["survey_response.cohort_assigned"]);
      await subscribe(tx, cafe, BOTH, "disabled");
      await subscribe(tx, cafe, ["call.completed", "contact.created"]);
      const unhappy = await called(tx, cafe, survey, [said("recommend", 1)], "completed");
      const events = await sent(tx, cafe);
      expect(types(events)).toEqual(["survey_response.cohort_assigned"]);
      expect(events[0]!.data).toMatchObject({ id: unhappy.responseId, cohort: { id: low.id } });
      expect(await tx.select({ endpointId: webhookDeliveries.endpointId }).from(webhookDeliveries).where(eq(webhookDeliveries.businessId, cafe.businessId))).toEqual([{ endpointId: cohortOnly }]);

      // Another business's endpoint hears nothing of this one's responses.
      const bakery = await seedBusiness(tx, "Fraser Bakery");
      await subscribe(tx, bakery, BOTH);
      await called(tx, cafe, survey, [said("recommend", 0)], "completed");
      expect(await sent(tx, bakery)).toEqual([]);
      expect(await sent(tx, cafe)).toHaveLength(2);
    });
  });

  it("sends nothing for the earlier responses a rule's job sorts", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      await subscribe(tx, cafe, BOTH);
      // Two responses from before the survey had a cohort: settled, and sorted by nothing.
      for (const [index, recommend] of [1, 5].entries()) {
        const startedAt = new Date(Date.UTC(2026, 10, 3, 18, index));
        const [response] = await tx.insert(surveyResponses).values({ businessId: cafe.businessId, surveyId: survey.surveyId, surveyVersionId: survey.versionId, channel: "voice", status: "completed", startedAt, endedAt: new Date(startedAt.getTime() + 120_000) }).returning({ id: surveyResponses.id });
        await tx.insert(surveyAnswers).values({ businessId: cafe.businessId, responseId: response!.id, questionKey: "recommend", status: "answered", value: recommend, source: "voice" });
      }
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors });
      const jobs = await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "survey.sortCohorts")));
      expect(jobs).toHaveLength(1);
      const job = readSurveyCohortSortJob(jobs[0]!.payload as Record<string, unknown>);
      expect((await asWorker(tx, () => sortSurveyCohortsPage(cafe.context, { businessId: cafe.businessId, ...job! }))).done).toBe(true);
      // Both are in the cohort now, and no endpoint was told: they are not news.
      expect(await tx.select({ id: surveyResponseCohorts.responseId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.cohortId, low.id))).toHaveLength(2);
      expect(await sent(tx, cafe)).toEqual([]);
    });
  });

  it("records no event that would say what isn't so", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      await subscribe(tx, cafe, BOTH);
      const low = await addCohort(tx, cafe, survey, { name: "Detractors", rule: detractors });
      const high = await addCohort(tx, cafe, survey, { name: "Promoters", rule: promoters });
      const happy = await called(tx, cafe, survey, [said("recommend", 10)], "completed");
      expect(await sent(tx, cafe)).toHaveLength(2);
      const emit = (input: { businessId?: string; type: WebhookEventType; resourceId: string; cohortId?: string }) => asWorker(tx, () => withBusinessTransaction(cafe.context.db, { businessId: input.businessId ?? cafe.businessId, actorType: "worker" }, async (inner) => await emitWebhookEventInTransaction(inner, { businessId: cafe.businessId, ...input })));

      // A cohort the response isn't in, no cohort at all, and a cohort that doesn't exist.
      expect(await emit({ type: "survey_response.cohort_assigned", resourceId: happy.responseId, cohortId: low.id })).toBeNull();
      expect(await emit({ type: "survey_response.cohort_assigned", resourceId: happy.responseId })).toBeNull();
      expect(await emit({ type: "survey_response.cohort_assigned", resourceId: happy.responseId, cohortId: randomUUID() })).toBeNull();
      // A response that doesn't exist, and an id that is none.
      expect(await emit({ type: "survey_response.completed", resourceId: randomUUID() })).toBeNull();
      expect(await emit({ type: "survey_response.completed", resourceId: "not-an-id" })).toBeNull();
      // Another business's response.
      const bakery = await seedBusiness(tx, "Fraser Bakery");
      await subscribe(tx, bakery, BOTH);
      expect(await emit({ businessId: bakery.businessId, type: "survey_response.completed", resourceId: happy.responseId })).toBeNull();
      expect(await sent(tx, cafe)).toHaveLength(2);
      expect(await sent(tx, bakery)).toEqual([]);

      // The cohort it is in is sent, with the id written either way.
      const eventId = await emit({ type: "survey_response.cohort_assigned", resourceId: happy.responseId.toUpperCase(), cohortId: high.id.toUpperCase() });
      expect(eventId).toEqual(expect.any(String));
      expect((await sent(tx, cafe)).find((event) => event.id === eventId)?.data).toMatchObject({ id: happy.responseId, cohort: { id: high.id, name: "Promoters" } });
    });
  });
});
