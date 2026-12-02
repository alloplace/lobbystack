import { createHash, randomUUID } from "node:crypto";
import { test, expect, type Browser, type BrowserContext } from "@playwright/test";
import { and, asc, eq } from "drizzle-orm";
import { billingAccounts, businesses, businessMemberships, businessPublicProfiles, conversations, createDatabaseClient, entryLinkDailyScans, messages, outboxMessages, surveyAnswers, surveyResponses, users, widgetKeys, type Database } from "@lobbystack/db";
import { createBusiness, createEntryLinkInTransaction, createReceptionistInTransaction, createSurveyInTransaction, publishSurveyInTransaction, refreshBusinessSnapshot, updateSurveyInTransaction } from "@lobbystack/domain";
import { SURVEY_DEFINITION_FORMAT, SURVEY_RESPONSE_RETENTION_MONTHS, type SurveyDefinition } from "@lobbystack/shared";
import { startWidgetProvider } from "./fixtures/widget-provider";
import english from "../public/locales/en/widget.json" with { type: "json" };

// A survey in a website chat, end to end (docs/features/surveys.md): the
// widget shows what the survey is and its opening, the chat's first message
// starts the response, each answer is checked and saved as the visitor gives
// it, and the closing comes from the saved answers. The model is the
// journeys' stand-in, which only does what the survey's note tells it to
// (fixtures/widget-provider.ts): what a real model makes of the note is not
// what this shows.
//
// The last journey starts at a QR sign: its scan opens the page of the
// receptionist that runs the survey, and the response that starts in the
// page's chat names the sign.

let provider: Awaited<ReturnType<typeof startWidgetProvider>> | undefined;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => { if (process.env.WIDGET_E2E === "1") provider = await startWidgetProvider(); });
test.afterAll(async () => { if (provider) await new Promise<void>((resolve, reject) => provider!.server.close(error => error ? reject(error) : resolve())); });

const survey: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the café's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "I'm sorry we fell short. The manager reads every answer." }],
  maxMinutes: 2,
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true },
    { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
  ],
};
const opening = "Thanks for taking our short visit survey. Shall we start?";

/** A café on Pro whose second receptionist runs the visit survey, with a widget that receptionist answers. */
async function seedCafe(database: Database, userId: string) {
  const email = `${userId}@example.invalid`;
  await database.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Sam Owner" });
  const { businessId } = await createBusiness({ db: database }, { userId, name: "Harbour Café", timezone: "UTC", businessType: "restaurant", deploymentMode: "cloud" });
  await database.update(businesses).set({ onboardingStage: "complete" }).where(eq(businesses.id, businessId));
  await database.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active" });
  const actor = { businessId, actorUserId: userId };
  const running = await database.transaction(async (tx) => {
    const receptionist = await createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: "visits" } });
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback", draft: survey } });
    await updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { receptionistIds: [receptionist.id] } });
    const published = await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
    return { receptionistId: receptionist.id, surveyId: published.id, versionId: published.currentVersion!.id };
  });
  const key = `survey-e2e-${randomUUID()}`;
  const [widget] = await database.insert(widgetKeys)
    .values({ businessId, receptionistId: running.receptionistId, keyHash: createHash("sha256").update(key).digest("hex"), keyValue: key, allowedOrigins: ["http://localhost:18090"], config: { title: "Harbour Café", localeOverride: "en" } })
    .returning({ id: widgetKeys.id });
  // The worker's snapshot.refresh job does this once the survey is published.
  await refreshBusinessSnapshot({ db: database }, { businessId });
  const [business] = await database.select({ slug: businesses.slug }).from(businesses).where(eq(businesses.id, businessId));
  return { businessId, slug: business!.slug, key, widgetKeyId: widget!.id, ...running };
}

/** Publishes the café's page with the widget as its chat, and makes a QR sign for the receptionist that runs the survey. */
async function printSign(database: Database, cafe: Cafe) {
  await database.insert(businessPublicProfiles).values({ businessId: cafe.businessId, published: true, publishedAt: new Date(), widgetKeyId: cafe.widgetKeyId });
  return await database.transaction(async (tx) => await createEntryLinkInTransaction(tx, { businessId: cafe.businessId, actorUserId: null, link: { receptionistId: cafe.receptionistId, label: "Table 4" } }));
}

/** Takes away what seedCafe made for this owner, however far it got. */
async function removeCafe(database: Database, userId: string) {
  const owned = await database.select({ businessId: businessMemberships.businessId }).from(businessMemberships).where(eq(businessMemberships.userId, userId));
  for (const { businessId } of owned) {
    await database.delete(outboxMessages).where(eq(outboxMessages.businessId, businessId));
    await database.delete(businesses).where(eq(businesses.id, businessId));
  }
  await database.delete(users).where(eq(users.id, userId));
}

async function openChat(context: BrowserContext, key: string) {
  const page = await context.newPage();
  const open = async () => {
    await page.goto(`http://localhost:18090/widget-host?key=${key}`);
    await page.getByRole("button", { name: "Open chat", exact: true }).click();
    await expect(composer).toBeEnabled();
  };
  const frame = page.frameLocator('iframe[title="Chat with us"]');
  const composer = frame.getByRole("textbox", { name: english.chat.composerPlaceholder, exact: true });
  await open();
  const send = async (text: string) => { await composer.fill(text); await composer.press("Enter"); };
  return { page, frame, send, reopen: open };
}

/** Opens an address that ends on a receptionist's page, and gives the chat in the page. */
async function openPageChat(context: BrowserContext, address: string) {
  const page = await context.newPage();
  await page.goto(address);
  const frame = page.frameLocator("#profile-chat iframe");
  const composer = frame.getByRole("textbox", { name: english.chat.composerPlaceholder, exact: true });
  await expect(composer).toBeEnabled();
  const send = async (text: string) => { await composer.fill(text); await composer.press("Enter"); };
  return { page, frame, send };
}

type Cafe = Awaited<ReturnType<typeof seedCafe>>;
type Chat = Awaited<ReturnType<typeof openChat>>;
type Viewport = { width: number; height: number };

/** Gives a journey a new café and a visitor's browser, then takes the café away, whatever happened. */
async function withCafe(browser: Browser, viewport: Viewport, journey: (cafe: Cafe, context: BrowserContext, database: Database) => Promise<void>) {
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("Disposable E2E database required.");
  const database = createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
  const userId = randomUUID();
  const context = await browser.newContext({ locale: "en", viewport });
  try {
    await journey(await seedCafe(database.db, userId), context, database.db);
  } finally {
    await context.close();
    await removeCafe(database.db, userId);
    await database.pool.end();
  }
}

/** Runs a journey in the chat of a new café's widget on a website. */
async function inCafe(browser: Browser, viewport: Viewport, journey: (cafe: Cafe, chat: Chat, database: Database) => Promise<void>) {
  await withCafe(browser, viewport, async (cafe, context, database) => await journey(cafe, await openChat(context, cafe.key), database));
}

const responses = async (database: Database, businessId: string) => await database.select({ id: surveyResponses.id, status: surveyResponses.status, channel: surveyResponses.channel, surveyVersionId: surveyResponses.surveyVersionId, receptionistId: surveyResponses.receptionistId, conversationId: surveyResponses.conversationId, entryLinkId: surveyResponses.entryLinkId, endedAt: surveyResponses.endedAt, isTest: surveyResponses.isTest })
  .from(surveyResponses).where(eq(surveyResponses.businessId, businessId));
const answers = async (database: Database, businessId: string) => await database.select({ key: surveyAnswers.questionKey, status: surveyAnswers.status, value: surveyAnswers.value, source: surveyAnswers.source })
  .from(surveyAnswers).where(eq(surveyAnswers.businessId, businessId)).orderBy(asc(surveyAnswers.createdAt));

test("a website chat takes a visitor through its receptionist's survey and saves each answer", async ({ browser }) => {
  test.skip(process.env.WIDGET_E2E !== "1", "Requires the isolated local AI endpoint; never run against live provider keys.");
  await inCafe(browser, { width: 390, height: 844 }, async (cafe, chat, database) => {
    const { frame } = chat;
    // Before the first message: what the survey is, and its opening as the chat's first message.
    const card = frame.getByRole("region", { name: english.survey.label, exact: true });
    await expect(card).toBeVisible();
    await expect(card).toContainText(survey.purpose);
    await expect(card).toContainText(english.survey.minutes_other.replace("{{count}}", "2"));
    await expect(card).toContainText(english.survey.audience.replace("{{audience}}", survey.audience));
    await expect(card).toContainText(english.survey.notice);
    // The journeys' server deletes old responses, as a deployment does unless it is told not to, so the card says after how long.
    await expect(card).toContainText(english.survey.kept_other.replace("{{count}}", String(SURVEY_RESPONSE_RETENTION_MONTHS)));
    await expect(frame.getByText(opening, { exact: true })).toBeVisible();
    await expect(frame.getByText(english.chat.welcome, { exact: true })).toHaveCount(0);
    // The settings never carry a question, and looking at the survey starts nothing.
    await expect(frame.getByText(survey.questions[0]!.ask)).toHaveCount(0);
    expect(await responses(database, cafe.businessId)).toEqual([]);
    expect(await database.select().from(conversations).where(eq(conversations.businessId, cafe.businessId))).toEqual([]);
    await chat.page.screenshot({ path: test.info().outputPath("survey-chat-start.png") });

    // The visitor agrees: the chat's response starts with the version that runs, and the first question is asked.
    await chat.send("Yes, go ahead");
    await expect(frame.getByText(survey.questions[0]!.ask, { exact: true })).toBeVisible({ timeout: 20_000 });
    const [started] = await responses(database, cafe.businessId);
    const [conversation] = await database.select({ id: conversations.id, channel: conversations.channel }).from(conversations).where(eq(conversations.businessId, cafe.businessId));
    expect(conversation?.channel).toBe("web_chat");
    // A chat on a website came from no QR sign.
    expect(started).toMatchObject({ status: "started", channel: "web_chat", surveyVersionId: cafe.versionId, receptionistId: cafe.receptionistId, conversationId: conversation!.id, entryLinkId: null, endedAt: null, isTest: false });
    expect(await answers(database, cafe.businessId)).toEqual([]);
    // The card goes with the first message, and the opening stays above it.
    await expect(card).toHaveCount(0);
    await expect(frame.getByText(opening, { exact: true })).toBeVisible();

    // An answer the question doesn't take is refused by the code, not saved, and the question is asked again.
    await chat.send("eleven");
    await expect(frame.getByText(`Sorry, that isn't an answer I can take. ${survey.questions[0]!.ask}`, { exact: true })).toBeVisible({ timeout: 20_000 });
    expect(await answers(database, cafe.businessId)).toEqual([]);

    // A score is saved as a number, and the next question comes from the saved answers.
    await chat.send("4");
    await expect(frame.getByText(`Thanks. ${survey.questions[1]!.ask}`, { exact: true })).toBeVisible({ timeout: 20_000 });
    expect(await answers(database, cafe.businessId)).toEqual([{ key: "recommend", status: "answered", value: 4, source: "chat" }]);
    expect((await responses(database, cafe.businessId))[0]).toMatchObject({ status: "started", endedAt: null });

    // The last answer completes the response, and the closing is the one a low score brings.
    await chat.send("The coffee was cold");
    await expect(frame.getByText(survey.closings[0]!.say, { exact: true })).toBeVisible({ timeout: 20_000 });
    expect(await answers(database, cafe.businessId)).toEqual([
      { key: "recommend", status: "answered", value: 4, source: "chat" },
      { key: "why", status: "answered", value: "The coffee was cold", source: "chat" },
    ]);
    const [completed] = await responses(database, cafe.businessId);
    expect(completed).toMatchObject({ id: started!.id, status: "completed" });
    expect(completed!.endedAt).not.toBeNull();
    await chat.page.screenshot({ path: test.info().outputPath("survey-chat-completed.png") });

    // On a new visit the chat comes back as it was saved: no card, and no opening, which was never a saved message.
    await chat.reopen();
    await expect(frame.getByText(survey.closings[0]!.say, { exact: true })).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(frame.getByText(opening, { exact: true })).toHaveCount(0);

    // A finished survey isn't asked again. An answer the visitor changes is saved over the old one, and the closing isn't said twice.
    await chat.send("Please change my recommend answer to 9");
    await expect(frame.getByText("Your answer is changed.", { exact: true })).toBeVisible({ timeout: 20_000 });
    expect((await answers(database, cafe.businessId)).find((answer) => answer.key === "recommend")).toEqual({ key: "recommend", status: "answered", value: 9, source: "chat" });
    await expect(frame.getByText(survey.closings[0]!.say, { exact: true })).toHaveCount(1);
    await expect(frame.getByText(survey.closing, { exact: true })).toHaveCount(0);
    // One response for the chat, whatever came after, and every reply the receptionist's own.
    expect(await responses(database, cafe.businessId)).toHaveLength(1);
    expect((await responses(database, cafe.businessId))[0]).toMatchObject({ id: started!.id, status: "completed" });
    expect(await database.select({ id: messages.id }).from(messages).where(and(eq(messages.businessId, cafe.businessId), eq(messages.aiGenerated, true)))).toHaveLength(5);
  });
});

test("a visitor who says no is thanked and asked nothing, and the response says they declined", async ({ browser }) => {
  test.skip(process.env.WIDGET_E2E !== "1", "Requires the isolated local AI endpoint; never run against live provider keys.");
  await inCafe(browser, { width: 1440, height: 1000 }, async (cafe, chat, database) => {
    await expect(chat.frame.getByText(opening, { exact: true })).toBeVisible();
    await chat.send("No thanks");
    await expect(chat.frame.getByText("Thank you for your time.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(chat.frame.getByText(survey.questions[0]!.ask)).toHaveCount(0);
    const [declined] = await responses(database, cafe.businessId);
    expect(declined).toMatchObject({ status: "declined", channel: "web_chat", surveyVersionId: cafe.versionId });
    expect(declined!.endedAt).not.toBeNull();
    expect(await answers(database, cafe.businessId)).toEqual([]);
  });
});

test("a response names the QR sign whose scan brought its visitor to the receptionist's page", async ({ browser }) => {
  test.skip(process.env.WIDGET_E2E !== "1", "Requires the isolated local AI endpoint; never run against live provider keys.");
  const viewport = { width: 390, height: 844 };
  await withCafe(browser, viewport, async (cafe, context, database) => {
    const sign = await printSign(database, cafe);
    const scans = async () => await database.select({ scans: entryLinkDailyScans.scans }).from(entryLinkDailyScans).where(eq(entryLinkDailyScans.entryLinkId, sign.id));

    // A scan opens the page of the receptionist that runs the survey, with the sign's code in the address.
    const scanned = await openPageChat(context, `/q/${sign.code}`);
    await expect(scanned.page).toHaveURL(`/profile/${cafe.slug}/visits?via=${sign.code}`);
    await expect(scanned.frame.getByRole("region", { name: english.survey.label, exact: true })).toBeVisible();
    await expect(scanned.frame.getByText(opening, { exact: true })).toBeVisible();
    // A change of the page's language keeps the code.
    const languages = await scanned.page.locator('a[href^="?lng="]').evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    expect(languages.length).toBeGreaterThan(0);
    for (const href of languages) expect(href).toMatch(new RegExp(`^\\?lng=[a-z]{2}&via=${sign.code}$`));
    // The scan is counted once: the page's own look at the code counts nothing, and neither does looking at the survey.
    expect(await scans()).toEqual([{ scans: 1 }]);
    expect(await responses(database, cafe.businessId)).toEqual([]);

    // The response that starts in the page's chat names the sign.
    await scanned.send("Yes, go ahead");
    await expect(scanned.frame.getByText(survey.questions[0]!.ask, { exact: true })).toBeVisible({ timeout: 20_000 });
    expect(await responses(database, cafe.businessId)).toMatchObject([{ status: "started", channel: "web_chat", surveyVersionId: cafe.versionId, receptionistId: cafe.receptionistId, entryLinkId: sign.id }]);
    await scanned.page.screenshot({ path: test.info().outputPath("survey-sign-page.png"), fullPage: true });

    // A visitor who opens the same page without a scan answers the same survey, and their response names no sign.
    const direct = await browser.newContext({ locale: "en", viewport });
    try {
      const typed = await openPageChat(direct, `/profile/${cafe.slug}/visits`);
      await expect(typed.page.locator('a[href^="?lng="]').first()).toHaveAttribute("href", /^\?lng=[a-z]{2}$/);
      await typed.send("Yes, go ahead");
      await expect(typed.frame.getByText(survey.questions[0]!.ask, { exact: true })).toBeVisible({ timeout: 20_000 });
    } finally {
      await direct.close();
    }
    const signs = (await responses(database, cafe.businessId)).map((response) => response.entryLinkId);
    expect(signs).toHaveLength(2);
    expect(signs.filter((entryLinkId) => entryLinkId !== null)).toEqual([sign.id]);
    expect(await scans()).toEqual([{ scans: 1 }]);
  });
});
