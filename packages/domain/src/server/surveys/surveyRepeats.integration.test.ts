import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  billingAccounts,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  operatorNotificationDeliveries,
  rlsContextStatement,
  surveyResponseCohorts,
  surveyResponses,
  surveys,
  users,
  widgetVisitors,
  withBusinessTransaction,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { SURVEY_DEFINITION_FORMAT, type SurveyDefinition } from "@lobbystack/shared";

import { registerWidgetVisitor } from "../conversations";
import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { finishChatSurveyResponse, openChatSurveyResponse, saveChatSurveyAnswers } from "./surveyAnswers";
import { createSurveyCohortInTransaction } from "./surveyCohorts";
import { saveCallSurveyFill, settleChatSurveyResponse } from "./surveyFill";
import { markSurveyRepeatInTransaction } from "./surveyRepeats";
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
    throw new Error("Survey repeat integration tests require a dedicated local test database.");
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

/** Runs a step that should fail in a savepoint, so the transaction goes on after it. */
async function failure(tx: DatabaseTransaction, run: (inner: DatabaseTransaction) => Promise<unknown>): Promise<unknown> {
  return await tx.transaction(async (inner) => { await run(inner); }).then(() => null, (error: unknown) => error);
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
 * Runs a step under the worker's own login, which is what starts and settles
 * a response in production, and the only login an alert finds the team under
 * (see the cohort alerts' own test).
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

/** A score and how many came. */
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
    { key: "party", label: "Party", ask: "How many people were in your group?", type: "number", required: false, min: 1, max: 30 },
  ],
};

type Survey = { surveyId: string; versionId: string };

/** A published survey, which counts a person once in 30 days until a test says otherwise. */
async function published(tx: DatabaseTransaction, business: Business, name = "Visit feedback"): Promise<Survey> {
  const survey = await owner(tx, business, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name, draft: definition } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
  });
  expect(survey.repeatDays).toBe(30);
  return { surveyId: survey.id, versionId: survey.currentVersion!.id };
}

const countsOnceIn = async (tx: DatabaseTransaction, survey: Survey, days: number) => { await tx.update(surveys).set({ repeatDays: days }).where(eq(surveys.id, survey.surveyId)); };

/** A caller the business knows by their number. */
async function caller(tx: DatabaseTransaction, business: Business): Promise<string> {
  const [contact] = await tx.insert(contacts).values({ businessId: business.businessId, phone: nextPhone() }).returning({ id: contacts.id });
  return contact!.id;
}

/** A browser the website chat knows. */
async function browser(tx: DatabaseTransaction, business: Business): Promise<string> {
  const visitorId = randomUUID();
  await tx.insert(widgetVisitors).values({ id: visitorId, businessId: business.businessId });
  return visitorId;
}

type From = { contactId?: string; visitorId?: string; test?: boolean };

/**
 * Starts the response of a call that runs the survey, as the worker does: a
 * phone call from a caller the business knows, or a call from a browser,
 * which has a contact of its own each time and names the browser's visitor
 * when its page has one.
 */
async function startCall(tx: DatabaseTransaction, business: Business, survey: Survey, from: From = {}): Promise<string> {
  const contactId = from.contactId ?? (await tx.insert(contacts).values({ businessId: business.businessId }).returning({ id: contacts.id }))[0]!.id;
  const transport = from.contactId ? "voice" : "web_voice";
  const [conversation] = await tx.insert(conversations).values({ businessId: business.businessId, contactId, channel: "voice", receptionistId: business.visitsId }).returning({ id: conversations.id });
  const [call] = await tx.insert(calls).values({ businessId: business.businessId, conversationId: conversation!.id, contactId, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport, startedAt: new Date(), receptionistId: business.visitsId }).returning({ id: calls.id });
  const responseId = await asWorker(tx, () => startSurveyResponse(business.context, {
    businessId: business.businessId,
    surveyId: survey.surveyId,
    surveyVersionId: survey.versionId,
    receptionistId: business.visitsId,
    callId: call!.id,
    channel: transport,
    ...(from.test ? { test: true } : {}),
    ...(from.visitorId ? { visitorId: from.visitorId } : {}),
  }));
  expect(responseId).not.toBeNull();
  return responseId!;
}

type Outcome = "completed" | "partial" | "declined";

/** Saves the reading of a call that is over, as the worker does. A score of 9 unless the test gives one, and nothing for a caller who said no. */
async function endCall(tx: DatabaseTransaction, business: Business, responseId: string, outcome: Outcome = "completed", score = 9): Promise<void> {
  const entries = outcome === "declined" ? [] : [{ key: "recommend", status: "answered" as const, value: score, quote: "", source: "voice" as const }];
  expect(await asWorker(tx, () => saveCallSurveyFill(business.context, { businessId: business.businessId, responseId, entries, status: outcome }))).toBe(true);
}

/** A call that ran the survey, from its start to the reading of its answers. */
async function called(tx: DatabaseTransaction, business: Business, survey: Survey, from: From = {}, outcome: Outcome = "completed", score = 9): Promise<string> {
  const responseId = await startCall(tx, business, survey, from);
  await endCall(tx, business, responseId, outcome, score);
  return responseId;
}

/** A website chat of a browser's visitor that runs the survey, with its response started. */
async function chatted(tx: DatabaseTransaction, business: Business, survey: Survey, visitorId: string, contactId?: string) {
  const [chat] = await tx.insert(conversations).values({ businessId: business.businessId, widgetVisitorId: visitorId, ...(contactId ? { contactId } : {}), channel: "web_chat", status: "open", automationState: "ai_active", receptionistId: business.visitsId }).returning({ id: conversations.id });
  const opened = await asWorker(tx, () => openChatSurveyResponse(business.context, { businessId: business.businessId, conversationId: chat!.id, survey: { id: survey.surveyId, versionId: survey.versionId, definition }, receptionistId: business.visitsId }));
  const of = { businessId: business.businessId, responseId: opened!.responseId, definition, context: { today: "2026-12-01" } };
  return {
    responseId: opened!.responseId,
    save: (answers: Parameters<typeof saveChatSurveyAnswers>[1]["answers"]) => asWorker(tx, () => saveChatSurveyAnswers(business.context, { ...of, answers })),
    finish: () => asWorker(tx, () => finishChatSurveyResponse(business.context, of)),
  };
}

/** A chat's visitor gives a caller's number in the chat's form, as the widget hands it over: their chats that had no contact are that caller's from then on. */
async function identifies(tx: DatabaseTransaction, business: Business, visitorId: string, contactId: string): Promise<void> {
  const [contact] = await tx.select({ phone: contacts.phone }).from(contacts).where(eq(contacts.id, contactId));
  const linked = await asWorker(tx, () => registerWidgetVisitor(business.context, { businessId: business.businessId, visitorId, phone: contact!.phone! }));
  expect(linked.contactId).toBe(contactId);
}

/**
 * Moves a response back in time, as if its conversation had been that long
 * ago. Every response of a test starts at the same moment, the start of the
 * test's transaction, until this moves it.
 */
async function ago(tx: DatabaseTransaction, responseId: string, time: { days?: number; hours?: number }): Promise<void> {
  const hours = (time.days ?? 0) * 24 + (time.hours ?? 0);
  await tx.execute(sql`update public.survey_responses set started_at = started_at - make_interval(hours => ${hours}), ended_at = ended_at - make_interval(hours => ${hours}) where id = ${responseId}::uuid`);
}

const read = async (tx: DatabaseTransaction, responseId: string) => (await tx.select({ repeatOf: surveyResponses.repeatOf, visitorId: surveyResponses.widgetVisitorId, contactId: surveyResponses.contactId, status: surveyResponses.status, businessId: surveyResponses.businessId }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0];
/** The response a response repeats, or null for one that counts. */
const repeats = async (tx: DatabaseTransaction, responseId: string) => (await read(tx, responseId))?.repeatOf ?? null;
/** One more look at a response for the one it repeats, as the worker and under a business's name. */
const look = (tx: DatabaseTransaction, business: Business, responseId: string) => asWorker(tx, () => withBusinessTransaction(business.context.db, { businessId: business.businessId, actorType: "worker" }, (inner) => markSurveyRepeatInTransaction(inner, { businessId: business.businessId, responseId })));

describe.skipIf(!testUrl)("a survey's repeat responses, against PostgreSQL under the worker's login", () => {
  it("starts a caller's next response as a repeat of the one that counts, and every one after it in the survey's days", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);

      const first = await called(tx, cafe, survey, { contactId: regular });
      await ago(tx, first, { days: 10 });
      expect(await repeats(tx, first)).toBeNull();

      // The same number calls ten days later: a repeat from the moment the call starts, whatever comes of it.
      const second = await startCall(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, second)).toBe(first);
      await endCall(tx, cafe, second);
      expect(await repeats(tx, second)).toBe(first);
      await ago(tx, second, { days: 3 });

      // A third names the response that counts, not the repeat before it, and a caller who says no this time is a repeat too.
      const third = await called(tx, cafe, survey, { contactId: regular }, "declined");
      expect(await repeats(tx, third)).toBe(first);
      expect(await repeats(tx, first)).toBeNull();

      // Anyone else counts.
      const someoneElse = await called(tx, cafe, survey, { contactId: await caller(tx, cafe) });
      expect(await repeats(tx, someoneElse)).toBeNull();
    });
  });

  it("counts a person again once the survey's days have passed, and from then for as many days again", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);

      // An hour short of thirty days is within them.
      const early = await caller(tx, cafe);
      const within = await called(tx, cafe, survey, { contactId: early });
      await ago(tx, within, { days: 29, hours: 23 });
      expect(await repeats(tx, await called(tx, cafe, survey, { contactId: early }))).toBe(within);

      // Thirty days to the hour is not.
      const regular = await caller(tx, cafe);
      const first = await called(tx, cafe, survey, { contactId: regular });
      await ago(tx, first, { days: 30 });
      const next = await called(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, next)).toBeNull();

      // The days now run from the response that counted last.
      await ago(tx, next, { days: 12 });
      await ago(tx, first, { days: 12 });
      const soon = await called(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, soon)).toBe(next);

      // A survey that counts a person once a week takes a response eight days on.
      await countsOnceIn(tx, survey, 7);
      await ago(tx, soon, { days: 8 });
      await ago(tx, next, { days: 8 });
      expect(await repeats(tx, await called(tx, cafe, survey, { contactId: regular }))).toBeNull();
    });
  });

  it("leaves a person who only said no to count when they answer", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);

      const saidNo = await called(tx, cafe, survey, { contactId: regular }, "declined");
      await ago(tx, saidNo, { days: 2 });
      // Saying no again is one more response: nobody has counted for this number yet.
      const saidNoAgain = await called(tx, cafe, survey, { contactId: regular }, "declined");
      await ago(tx, saidNoAgain, { days: 1 });
      expect(await repeats(tx, saidNoAgain)).toBeNull();

      // One answer is enough to count, and from then on the number is a repeat.
      const answered = await called(tx, cafe, survey, { contactId: regular }, "partial");
      expect(await repeats(tx, answered)).toBeNull();
      expect(await repeats(tx, await called(tx, cafe, survey, { contactId: regular }))).toBe(answered);
      expect(await repeats(tx, saidNo)).toBeNull();
    });
  });

  it("leaves a person who skipped every question to count when they answer", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);

      // A caller who heard both questions and answered neither: the response is complete, and has no answer in it.
      const skipped = await startCall(tx, cafe, survey, { contactId: regular });
      const nothing = [{ key: "recommend", status: "declined" as const, quote: "", source: "voice" as const }, { key: "party", status: "unclear" as const, quote: "", source: "voice" as const }];
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId: skipped, entries: nothing, status: "completed" }))).toBe(true);
      expect(await read(tx, skipped)).toMatchObject({ status: "completed", repeatOf: null });
      await ago(tx, skipped, { days: 2 });

      // Their next call gives a score. It is the first in which they answered, so it counts and is nobody's repeat.
      const answered = await called(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, answered)).toBeNull();
      expect(await repeats(tx, skipped)).toBeNull();
      // From then on the number is a repeat, of the call with the answer.
      await ago(tx, answered, { days: 1 });
      expect(await repeats(tx, await called(tx, cafe, survey, { contactId: regular }))).toBe(answered);
    });
  });

  it("looks again when a response is over, for a conversation of the same person that ended meanwhile", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);

      // Two calls from one number at once: neither has an answer when the other starts.
      const first = await startCall(tx, cafe, survey, { contactId: regular });
      const second = await startCall(tx, cafe, survey, { contactId: regular });
      expect([await repeats(tx, first), await repeats(tx, second)]).toEqual([null, null]);
      // The one that is over first counts, and the other repeats it.
      await endCall(tx, cafe, first);
      expect(await repeats(tx, first)).toBeNull();
      await endCall(tx, cafe, second);
      expect(await repeats(tx, second)).toBe(first);
    });
  });

  it("knows a browser by the visitor the website chat keeps for it, across a chat and a call", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const visitorId = await browser(tx, cafe);

      // A visitor answers in the chat. Their response names the browser, and no contact: they never said who they are.
      const chat = await chatted(tx, cafe, survey, visitorId);
      expect(await read(tx, chat.responseId)).toMatchObject({ visitorId, contactId: null, repeatOf: null });
      expect((await chat.save([{ key: "recommend", status: "answered", value: 8 }, { key: "party", status: "answered", value: 2 }]))?.status).toBe("completed");
      expect(await repeats(tx, chat.responseId)).toBeNull();
      await ago(tx, chat.responseId, { days: 5 });

      // The same browser calls from the page five days later.
      const call = await startCall(tx, cafe, survey, { visitorId });
      expect(await read(tx, call)).toMatchObject({ visitorId, repeatOf: chat.responseId });
      // And chats again: a repeat as soon as the chat starts.
      const again = await chatted(tx, cafe, survey, visitorId);
      expect(await repeats(tx, again.responseId)).toBe(chat.responseId);

      // A browser the chat doesn't know is nobody: an id it never registered, one of another business, or no id at all.
      const elsewhere = await seedBusiness(tx, "Fraser Bakery");
      for (const unknown of [randomUUID(), await browser(tx, elsewhere), "not-an-id"]) {
        const stranger = await called(tx, cafe, survey, { visitorId: unknown });
        expect(await read(tx, stranger)).toMatchObject({ visitorId: null, repeatOf: null });
      }
    });
  });

  it("takes the response that was over first when a visitor left a chat open and called instead", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const visitorId = await browser(tx, cafe);

      // One answer typed, with a question still to come: the chat's response is under way.
      const chat = await chatted(tx, cafe, survey, visitorId);
      expect((await chat.save([{ key: "recommend", status: "answered", value: 6 }]))?.status).toBe("started");
      await ago(tx, chat.responseId, { hours: 1 });

      // They call from the same page and answer everything. Nothing of theirs counts yet, so the call does.
      const call = await called(tx, cafe, survey, { visitorId });
      expect(await repeats(tx, call)).toBeNull();

      // The chat is settled once it has gone quiet: it started first, and repeats the call that counted first.
      expect((await chat.finish())?.status).toBe("partial");
      expect(await repeats(tx, chat.responseId)).toBe(call);
      expect(await repeats(tx, call)).toBeNull();

      // A visitor who goes on in that chat keeps the mark, and takes none from the call.
      expect((await chat.save([{ key: "party", status: "answered", value: 4 }]))?.status).toBe("completed");
      expect(await repeats(tx, chat.responseId)).toBe(call);
      expect(await repeats(tx, call)).toBeNull();
    });
  });

  it("knows a chat's visitor who said who they are as the caller with that number", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);
      const byPhone = await called(tx, cafe, survey, { contactId: regular });
      await ago(tx, byPhone, { days: 1 });

      // The chat knows its visitor as that contact, so its response is theirs.
      const chat = await chatted(tx, cafe, survey, await browser(tx, cafe), regular);
      expect(await read(tx, chat.responseId)).toMatchObject({ contactId: regular, repeatOf: byPhone });
    });
  });

  it("knows a chat's visitor who says who they are in the middle of the chat, with their next answer or once the chat is over", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const everything = [{ key: "recommend", status: "answered" as const, value: 8 }, { key: "party", status: "answered" as const, value: 2 }];
      const regular = await caller(tx, cafe);
      const byPhone = await called(tx, cafe, survey, { contactId: regular });
      await ago(tx, byPhone, { days: 1 });

      // A browser nobody knows starts the survey in a chat: its response is nobody's repeat.
      const visitorId = await browser(tx, cafe);
      const chat = await chatted(tx, cafe, survey, visitorId);
      expect(await read(tx, chat.responseId)).toMatchObject({ contactId: null, repeatOf: null });
      // The visitor gives the caller's number, and answers. The response is that caller's with the answer, and repeats their call.
      await identifies(tx, cafe, visitorId, regular);
      expect((await chat.save(everything))?.status).toBe("completed");
      expect(await read(tx, chat.responseId)).toMatchObject({ contactId: regular, repeatOf: byPhone });

      // Another visitor answers everything first and says who they are afterwards: their response counts until the chat is over.
      const other = await caller(tx, cafe);
      const theirCall = await called(tx, cafe, survey, { contactId: other });
      await ago(tx, theirCall, { days: 1 });
      const lateVisitor = await browser(tx, cafe);
      const late = await chatted(tx, cafe, survey, lateVisitor);
      expect((await late.save(everything))?.status).toBe("completed");
      await identifies(tx, cafe, lateVisitor, other);
      expect(await read(tx, late.responseId)).toMatchObject({ contactId: null, repeatOf: null });
      // The look that finds the chat over gives the response its person, and looks once more for the response it repeats.
      const dayLater = new Date(Date.now() + 26 * 3_600_000);
      expect(await asWorker(tx, () => settleChatSurveyResponse(cafe.context, { businessId: cafe.businessId, responseId: late.responseId, now: dayLater }))).toEqual({ outcome: "settled", status: "completed", changed: false });
      expect(await read(tx, late.responseId)).toMatchObject({ contactId: other, repeatOf: theirCall });
      // The same look made again changes nothing.
      expect(await asWorker(tx, () => settleChatSurveyResponse(cafe.context, { businessId: cafe.businessId, responseId: late.responseId, now: dayLater }))).toEqual({ outcome: "settled", status: "completed", changed: false });
      expect(await read(tx, late.responseId)).toMatchObject({ contactId: other, repeatOf: theirCall });
    });
  });

  it("keeps the team's own tests out of it: a test repeats nothing, and nothing repeats a test", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);

      const tried = await called(tx, cafe, survey, { contactId: regular, test: true });
      const real = await called(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, real)).toBeNull();
      const triedAgain = await called(tx, cafe, survey, { contactId: regular, test: true });
      expect([await repeats(tx, tried), await repeats(tx, triedAgain)]).toEqual([null, null]);

      // The database holds to it, and to a response never repeating itself.
      expect(await failure(tx, (inner) => inner.update(surveyResponses).set({ repeatOf: real }).where(eq(surveyResponses.id, tried)))).toMatchObject({ cause: { constraint: "survey_responses_repeat_not_test" } });
      expect(await failure(tx, (inner) => inner.update(surveyResponses).set({ repeatOf: real }).where(eq(surveyResponses.id, real)))).toMatchObject({ cause: { constraint: "survey_responses_repeat_not_itself" } });
    });
  });

  it("marks nothing for a survey that counts every response, and keeps the marks made before", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);
      const first = await called(tx, cafe, survey, { contactId: regular });
      const second = await called(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, second)).toBe(first);

      await countsOnceIn(tx, survey, 0);
      const third = await called(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, third)).toBeNull();
      // The earlier mark stays, and a look at a marked response changes nothing.
      expect(await look(tx, cafe, second)).toBeNull();
      expect(await repeats(tx, second)).toBe(first);

      // Counting people once again leaves two responses that count, and the next one names the latest.
      await countsOnceIn(tx, survey, 30);
      await ago(tx, first, { days: 2 });
      await ago(tx, second, { days: 2 });
      await ago(tx, third, { days: 1 });
      expect(await repeats(tx, await called(tx, cafe, survey, { contactId: regular }))).toBe(third);
    });
  });

  it("tells one survey's responses from another's, and one business's from another's", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const visits = await published(tx, cafe);
      const events = await published(tx, cafe, "Event feedback");
      const regular = await caller(tx, cafe);
      const first = await called(tx, cafe, visits, { contactId: regular });
      // The same caller's first response to the other survey counts there.
      const other = await called(tx, cafe, events, { contactId: regular });
      expect([await repeats(tx, first), await repeats(tx, other)]).toEqual([null, null]);

      // A look under another business's name finds nothing to mark.
      const bakery = await seedBusiness(tx, "Fraser Bakery");
      const second = await called(tx, cafe, visits, { contactId: regular });
      expect(await repeats(tx, second)).toBe(first);
      await tx.update(surveyResponses).set({ repeatOf: null }).where(eq(surveyResponses.id, second));
      expect(await look(tx, bakery, second)).toBeNull();
      expect(await look(tx, cafe, "not-an-id")).toBeNull();
      expect(await repeats(tx, second)).toBeNull();
      // Under its own, the same look marks it and says which response it repeats.
      expect(await look(tx, cafe, second)).toBe(first);
      expect(await repeats(tx, second)).toBe(first);
    });
  });

  it("counts a repeat once the response it names is removed", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);
      const first = await called(tx, cafe, survey, { contactId: regular });
      const second = await called(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, second)).toBe(first);

      // The repeat names nothing now, stays the business's own, and counts: the caller's next response repeats it.
      await tx.delete(surveyResponses).where(eq(surveyResponses.id, first));
      expect(await read(tx, second)).toMatchObject({ repeatOf: null, businessId: cafe.businessId, contactId: regular });
      const third = await called(tx, cafe, survey, { contactId: regular });
      expect(await repeats(tx, third)).toBe(second);

      // A response and its repeat go together when both are removed at once, as with their contact.
      await tx.delete(surveyResponses).where(eq(surveyResponses.contactId, regular));
      expect([await read(tx, second), await read(tx, third)]).toEqual([undefined, undefined]);
    });
  });

  it("sorts a repeat into its cohorts, and says in the team's alert that it is one", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const low = await owner(tx, cafe, (actor) => createSurveyCohortInTransaction(tx, { ...actor, surveyId: survey.surveyId, cohort: { name: "Detractors", description: "", rule: { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] }, alert: "team" } }));
      const regular = await caller(tx, cafe);

      // A happy caller a week ago, who is in no cohort and whom nobody was told of.
      const happy = await called(tx, cafe, survey, { contactId: regular }, "completed", 9);
      await ago(tx, happy, { days: 7 });
      // The same caller, unhappy this time: a repeat, in the cohort, and the team hears of it as one.
      const unhappy = await called(tx, cafe, survey, { contactId: regular }, "completed", 3);
      expect(await repeats(tx, unhappy)).toBe(happy);
      expect((await tx.select({ cohortId: surveyResponseCohorts.cohortId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.responseId, unhappy))).map((row) => row.cohortId)).toEqual([low.id]);
      const alerts = await tx.select({ subject: operatorNotificationDeliveries.subject, body: operatorNotificationDeliveries.body }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, cafe.businessId));
      expect(alerts).toHaveLength(1);
      expect(alerts[0]?.subject).toBe("Repeat survey response in Detractors");
      expect(alerts[0]?.body).toBe('A repeat response to the survey "Visit feedback" joined the cohort "Detractors". It came from a phone call, from a person who had already answered this survey.\n\nTo read it, open the survey\'s results in Surveys and turn on the switch that counts repeat responses.');
    });
  });
});
