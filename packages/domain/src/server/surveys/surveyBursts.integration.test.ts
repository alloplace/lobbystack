import { randomUUID } from "node:crypto";

import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  billingAccounts,
  businessMemberships,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  entryLinks,
  operatorNotificationDeliveries,
  operatorNotificationPreferences,
  outboxMessages,
  rlsContextStatement,
  surveyResponses,
  users,
  widgetVisitors,
  withBusinessTransaction,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { SURVEY_DEFINITION_FORMAT, surveyBurstAlertKey, type SurveyDefinition } from "@lobbystack/shared";

import { defaultOperatorNotificationEventPreferences, queueDailyOperatorSummaries } from "../notifications";
import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { openChatSurveyResponse, saveChatSurveyAnswers } from "./surveyAnswers";
import { alertSurveyBurstInTransaction, SURVEY_BURST, surveyBurstAlertText } from "./surveyBursts";
import { startSurveyResponse } from "./surveyResponses";
import { createSurveyInTransaction, publishSurveyInTransaction } from "./surveys";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey burst alert integration tests require a dedicated local test database.");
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
 * Runs a step under the worker's own login, which is what starts a response
 * in production: the routes that open a call and answer a chat. An alert
 * finds the team only under that login, since the database names an alert's
 * recipients to it alone (app.resolve_operator_notification_recipients).
 */
async function asWorker<T>(tx: DatabaseTransaction, run: () => Promise<T>): Promise<T> {
  await tx.execute(sql`set local session authorization lobbystack_worker`);
  try {
    return await run();
  } finally {
    await tx.execute(sql`reset session authorization`);
  }
}

/** A Pro business in Regina with its owner, who has never opened the notification settings, and a receptionist for its visit survey. */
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
  return { context, userId, email, businessId, visitsId: visits.id };
}

/** Someone else on the team, with what they chose for this alert if they chose. */
async function teammate(tx: DatabaseTransaction, business: Business, chose?: { email: boolean; sms: boolean }) {
  const userId = randomUUID();
  const email = `${userId}@example.invalid`;
  await tx.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Sam Viewer" });
  await tx.insert(businessMemberships).values({ businessId: business.businessId, userId, role: "viewer" });
  if (chose) await tx.insert(operatorNotificationPreferences).values({ businessId: business.businessId, userId, eventPreferences: { ...defaultOperatorNotificationEventPreferences(), surveyBurst: chose } });
  return { userId, email };
}

const definition: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the café's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 2,
  questions: [{ key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true }],
};

type Survey = { surveyId: string; versionId: string; name: string };

async function published(tx: DatabaseTransaction, business: Business, name = "Visit feedback"): Promise<Survey> {
  const survey = await owner(tx, business, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name, draft: definition } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
  });
  return { surveyId: survey.id, versionId: survey.currentVersion!.id, name };
}

type Sign = { id: string; label: string; code: string };

/** A QR link whose sign opens the page of the survey's receptionist. */
async function sign(tx: DatabaseTransaction, business: Business, label = "Front window"): Promise<Sign> {
  const code = `t${randomUUID().replace(/-/g, "").slice(0, 9)}`;
  const [link] = await tx.insert(entryLinks).values({ businessId: business.businessId, receptionistId: business.visitsId, code, label }).returning({ id: entryLinks.id });
  return { id: link!.id, label, code };
}

/** A browser the website chat knows. */
async function browser(tx: DatabaseTransaction, business: Business): Promise<string> {
  const visitorId = randomUUID();
  await tx.insert(widgetVisitors).values({ id: visitorId, businessId: business.businessId });
  return visitorId;
}

/**
 * A website chat that runs the survey, with its response started as the
 * route that answers a chat starts it. It comes from the page a sign opened
 * when the test names one, and from a browser of its own unless the test
 * names that too.
 */
async function chat(tx: DatabaseTransaction, business: Business, survey: Survey, from?: Sign, visitorId?: string): Promise<string> {
  const visitor = visitorId ?? await browser(tx, business);
  const [conversation] = await tx.insert(conversations).values({ businessId: business.businessId, widgetVisitorId: visitor, channel: "web_chat", status: "open", automationState: "ai_active", receptionistId: business.visitsId }).returning({ id: conversations.id });
  const opened = await asWorker(tx, () => openChatSurveyResponse(business.context, {
    businessId: business.businessId,
    conversationId: conversation!.id,
    survey: { id: survey.surveyId, versionId: survey.versionId, definition },
    receptionistId: business.visitsId,
    ...(from ? { entryLinkId: from.id } : {}),
  }));
  expect(opened).not.toBeNull();
  return opened!.responseId;
}

/**
 * A call that runs the survey, with its response started as the routes that
 * open a call start it: from a browser on the page a sign opened, or a phone
 * call, which names no sign.
 */
async function call(tx: DatabaseTransaction, business: Business, survey: Survey, from?: Sign, more: { test?: boolean; visitorId?: string } = {}): Promise<string> {
  const [contact] = await tx.insert(contacts).values({ businessId: business.businessId }).returning({ id: contacts.id });
  const transport = from ? "web_voice" : "voice";
  const [conversation] = await tx.insert(conversations).values({ businessId: business.businessId, contactId: contact!.id, channel: "voice", receptionistId: business.visitsId }).returning({ id: conversations.id });
  const [started] = await tx.insert(calls).values({ businessId: business.businessId, conversationId: conversation!.id, contactId: contact!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport, startedAt: new Date(), receptionistId: business.visitsId }).returning({ id: calls.id });
  const responseId = await asWorker(tx, () => startSurveyResponse(business.context, {
    businessId: business.businessId,
    surveyId: survey.surveyId,
    surveyVersionId: survey.versionId,
    receptionistId: business.visitsId,
    callId: started!.id,
    channel: transport,
    ...(from ? { entryLinkId: from.id } : {}),
    ...(more.test ? { test: true } : {}),
    ...(more.visitorId ? { visitorId: more.visitorId } : {}),
  }));
  expect(responseId).not.toBeNull();
  return responseId!;
}

/** As many chats from a sign's page as the test asks for, each from a browser of its own. */
async function chats(tx: DatabaseTransaction, business: Business, survey: Survey, from: Sign | undefined, count: number): Promise<string[]> {
  const started: string[] = [];
  for (let index = 0; index < count; index += 1) started.push(await chat(tx, business, survey, from));
  return started;
}

/**
 * Sets when responses started. Every response of a test starts at the same
 * moment, the start of the test's transaction, until this moves it.
 */
async function startedAt(tx: DatabaseTransaction, responseIds: readonly string[], when: SQL): Promise<void> {
  await tx.update(surveyResponses).set({ startedAt: when }).where(inArray(surveyResponses.id, [...responseIds]));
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

/** Today at the café, as the database's own clock and time zones have it: the test's transaction started on that day. */
async function todayInRegina(tx: DatabaseTransaction): Promise<string> {
  const { rows } = await tx.execute<{ day: string }>(sql`select to_char((now() at time zone 'America/Regina')::date, 'YYYY-MM-DD') as day`);
  return rows[0]!.day;
}

/** The key of the alert for a sign's burst of responses to a survey on a day. */
const keyOf = (survey: Survey, from: Sign, day: string) => surveyBurstAlertKey({ surveyId: survey.surveyId, signId: from.id, day });
/** What the alert says of a sign's burst. */
const textOf = (survey: Survey, from: Sign) => surveyBurstAlertText({ survey: survey.name, sign: from.label, code: from.code, ...SURVEY_BURST });
/** One more look at a response for a burst, as the worker and under the business's name. */
const look = (tx: DatabaseTransaction, business: Business, responseId: string) => asWorker(tx, () => withBusinessTransaction(business.context.db, { businessId: business.businessId, actorType: "worker" }, (inner) => alertSurveyBurstInTransaction(inner, { businessId: business.businessId, responseId })));

describe.skipIf(!testUrl)("the team's alert for many responses from one QR sign, against PostgreSQL under the worker's login", () => {
  it("tells the team when a sign brings its tenth response within an hour, and of the ones that follow no more", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const reader = await teammate(tx, cafe);
      // Someone who turned this alert off for themselves hears nothing.
      await teammate(tx, cafe, { email: false, sms: false });
      const survey = await published(tx, cafe);
      const window = await sign(tx, cafe);

      // Nine conversations from one sign are a busy hour, and nobody is told.
      await chats(tx, cafe, survey, window, 8);
      await call(tx, cafe, survey, window);
      expect(await alerts(tx, cafe)).toEqual([]);

      // The tenth is told of, chats and calls from the sign's page counted together.
      await call(tx, cafe, survey, window);
      const to = [cafe, reader].sort((a, b) => a.userId.localeCompare(b.userId));
      const alert = { eventKind: "surveyBurst", eventKey: keyOf(survey, window, await todayInRegina(tx)), channel: "email", ...textOf(survey, window) };
      expect(await alerts(tx, cafe)).toEqual(to.map((person) => ({ userId: person.userId, destination: person.email, ...alert })));
      expect(alert.subject).toBe('Many survey responses from the QR sign "Front window"');
      expect(alert.body).toContain('The QR sign "Front window" brought 10 responses to the survey "Visit feedback" within an hour');

      // The burst goes on, and its sign has been told of today.
      await chats(tx, cafe, survey, window, 3);
      await call(tx, cafe, survey, window);
      expect(await alerts(tx, cafe)).toHaveLength(2);

      // Each alert is handed to the job that sends it.
      const deliveries = await tx.select({ id: operatorNotificationDeliveries.id }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, cafe.businessId));
      const sends = await tx.select({ aggregateId: outboxMessages.aggregateId }).from(outboxMessages).where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "notification.dispatch")));
      expect(sends.map((send) => send.aggregateId).sort()).toEqual(deliveries.map((delivery) => delivery.id).sort());
      expect(deliveries).toHaveLength(2);
    });
  });

  it("counts a sign's responses to one survey, apart from every other sign's, another survey's and those no sign brought", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const other = await published(tx, cafe, "Menu feedback");
      const window = await sign(tx, cafe);
      // A sign nobody gave a label.
      const counter = await sign(tx, cafe, "");
      const day = await todayInRegina(tx);

      // Thirty-eight conversations in the hour, and no sign has brought ten responses to one survey.
      await chats(tx, cafe, survey, window, 9);
      await chats(tx, cafe, survey, counter, 9);
      await chats(tx, cafe, other, window, 9);
      // The business's own website and its phone line name no sign, however busy they are.
      await chats(tx, cafe, survey, undefined, 6);
      for (let index = 0; index < 5; index += 1) await call(tx, cafe, survey);
      expect(await alerts(tx, cafe)).toEqual([]);

      // Each sign and survey has a count and an alert of its own.
      await chat(tx, cafe, survey, window);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, day)]);
      await chat(tx, cafe, other, window);
      await chat(tx, cafe, survey, counter);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, day), keyOf(other, window, day), keyOf(survey, counter, day)].sort());

      const said = new Map((await alerts(tx, cafe)).map((alert) => [alert.eventKey, alert]));
      expect(said.get(keyOf(other, window, day))).toMatchObject(textOf(other, window));
      // A sign without a label is named by its code, and its alert's subject names no sign.
      expect(said.get(keyOf(survey, counter, day))).toMatchObject({
        subject: "Many survey responses from one QR sign",
        body: expect.stringContaining(`The QR sign with the code ${counter.code} brought 10 responses to the survey "Visit feedback" within an hour`),
      });
    });
  });

  it("counts neither the team's tests nor a person's repeats, and looks at neither for a burst", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const window = await sign(tx, cafe);
      const day = await todayInRegina(tx);

      // Eight people, the first of whom answers, so that they count.
      const regular = await browser(tx, cafe);
      const first = await chat(tx, cafe, survey, window, regular);
      expect((await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId: first, definition, context: { today: day }, answers: [{ key: "recommend", status: "answered", value: 9 }] })))?.status).toBe("completed");
      await chats(tx, cafe, survey, window, 7);

      // The team tries the sign's page itself, and the regular calls from it three times more.
      await call(tx, cafe, survey, window, { test: true });
      const again = [await call(tx, cafe, survey, window, { visitorId: regular }), await call(tx, cafe, survey, window, { visitorId: regular }), await call(tx, cafe, survey, window, { visitorId: regular })];
      expect((await tx.select({ repeatOf: surveyResponses.repeatOf }).from(surveyResponses).where(inArray(surveyResponses.id, again))).map((row) => row.repeatOf)).toEqual([first, first, first]);
      expect(await alerts(tx, cafe)).toEqual([]);

      // A ninth person is the thirteenth conversation from the sign within the hour, and only the ninth response that counts.
      await chat(tx, cafe, survey, window);
      expect(await alerts(tx, cafe)).toEqual([]);
      // A tenth makes the burst.
      await chat(tx, cafe, survey, window);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, day)]);

      // Where nothing has told of a burst yet, a test and a repeat that start in it still tell nobody.
      const counter = await sign(tx, cafe, "Counter");
      const quiet = await tx.insert(surveyResponses).values(Array.from({ length: 12 }, () => ({ businessId: cafe.businessId, surveyId: survey.surveyId, surveyVersionId: survey.versionId, receptionistId: cafe.visitsId, channel: "web_chat" as const, entryLinkId: counter.id }))).returning({ id: surveyResponses.id });
      expect(quiet).toHaveLength(12);
      await call(tx, cafe, survey, counter, { test: true });
      const repeat = await call(tx, cafe, survey, counter, { visitorId: regular });
      expect((await tx.select({ repeatOf: surveyResponses.repeatOf }).from(surveyResponses).where(eq(surveyResponses.id, repeat)))[0]?.repeatOf).toBe(first);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, day)]);
      // The next person from that sign does.
      await chat(tx, cafe, survey, counter);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, day), keyOf(survey, counter, day)].sort());
    });
  });

  it("looks back an hour from the newest response, and no further", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const window = await sign(tx, cafe);

      // Nine responses a little over an hour ago, and one now: a steady day.
      const earlier = await chats(tx, cafe, survey, window, 9);
      await startedAt(tx, earlier, sql`now() - interval '61 minutes'`);
      await chat(tx, cafe, survey, window);
      expect(await alerts(tx, cafe)).toEqual([]);

      // The same nine within the hour, and the next response is the newest of eleven.
      await startedAt(tx, earlier, sql`now() - interval '59 minutes'`);
      await chat(tx, cafe, survey, window);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, await todayInRegina(tx))]);
    });
  });

  it("tells of a sign once a day, by the day at the business", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const window = await sign(tx, cafe);
      const today = await todayInRegina(tx);

      const burst = await chats(tx, cafe, survey, window, 10);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, today)]);
      // Looked at again on the same day, the burst is not news.
      expect(await look(tx, cafe, burst[9]!)).toBe(false);
      expect(await alerts(tx, cafe)).toHaveLength(1);

      // The same ten late one evening in Regina, which is six hours behind UTC all year: the day is the café's, not UTC's.
      await startedAt(tx, burst, sql`'2020-03-10T05:30:00Z'::timestamptz`);
      expect(await look(tx, cafe, burst[9]!)).toBe(true);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, "2020-03-09"), keyOf(survey, window, today)].sort());

      // And forty minutes on, after midnight there: another day, and the sign is told of again.
      await startedAt(tx, burst, sql`'2020-03-10T06:10:00Z'::timestamptz`);
      expect(await look(tx, cafe, burst[9]!)).toBe(true);
      expect(await alertKeys(tx, cafe)).toEqual([keyOf(survey, window, "2020-03-09"), keyOf(survey, window, "2020-03-10"), keyOf(survey, window, today)].sort());
    });
  });

  it("tells nobody when nobody on the team takes the alert", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      await tx.insert(operatorNotificationPreferences).values({ businessId: cafe.businessId, userId: cafe.userId, eventPreferences: { ...defaultOperatorNotificationEventPreferences(), surveyBurst: { email: false, sms: false } } });
      const survey = await published(tx, cafe);
      const window = await sign(tx, cafe);
      const burst = await chats(tx, cafe, survey, window, 12);
      expect(await look(tx, cafe, burst[11]!)).toBe(false);
      expect(await alerts(tx, cafe)).toEqual([]);
    });
  });

  it("looks at nothing but a response of the business it is asked for", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const bakery = await seedBusiness(tx, "Fairview Bakery");
      const survey = await published(tx, cafe);
      const window = await sign(tx, cafe);
      const burst = await tx.insert(surveyResponses).values(Array.from({ length: 10 }, () => ({ businessId: cafe.businessId, surveyId: survey.surveyId, surveyVersionId: survey.versionId, receptionistId: cafe.visitsId, channel: "web_chat" as const, entryLinkId: window.id }))).returning({ id: surveyResponses.id });

      // Under another business's name the response isn't there, and neither is something that is no id.
      expect(await look(tx, bakery, burst[0]!.id)).toBe(false);
      expect(await look(tx, cafe, "front-window")).toBe(false);
      expect(await look(tx, cafe, randomUUID())).toBe(false);
      expect([...(await alerts(tx, cafe)), ...(await alerts(tx, bakery))]).toEqual([]);
      // Under its own it is the newest of ten.
      expect(await look(tx, cafe, burst[0]!.id)).toBe(true);
      expect(await alerts(tx, bakery)).toEqual([]);
      expect(await alerts(tx, cafe)).toHaveLength(1);
    });
  });

  it("counts a sign's burst once in the next day's summary", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      // The owner takes the daily summary, from the first minute of the day.
      await tx.insert(operatorNotificationPreferences).values({ businessId: cafe.businessId, userId: cafe.userId, eventPreferences: defaultOperatorNotificationEventPreferences(), dailySummaryEnabled: true, dailySummarySendTime: "00:00" });
      const survey = await published(tx, cafe);
      const window = await sign(tx, cafe);
      await chats(tx, cafe, survey, window, 14);
      expect(await alerts(tx, cafe)).toHaveLength(1);

      // A day after the alert was queued, by the clock that dated it. The café's time zone never changes its clocks.
      const clock = await tx.execute(sql`select now() as now`);
      const tomorrow = new Date(new Date((clock.rows[0] as { now: string | Date }).now).getTime() + 86_400_000);
      expect(await asWorker(tx, () => queueDailyOperatorSummaries(cafe.context, { businessId: cafe.businessId, now: tomorrow }))).toEqual({ eligible: 1, queued: 1 });
      const summaries = (await alerts(tx, cafe)).filter((alert) => alert.eventKind === "dailyDigest");
      expect(summaries).toHaveLength(1);
      expect(summaries[0]?.body).toMatch(/, Kitsilano Coffee had 1 alert:\n\nQR signs with many survey responses: 1$/);
    });
  });
});
