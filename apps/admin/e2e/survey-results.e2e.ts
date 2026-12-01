import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";

import { billingAccounts, businesses, calls, contacts, conversations, createDatabaseClient, surveyAnswers, surveyResponses, users } from "@lobbystack/db";
import { createEntryLinkInTransaction, createReceptionistInTransaction, createSurveyInTransaction, publishSurveyInTransaction, updateSurveyInTransaction } from "@lobbystack/domain";
import { SURVEY_DEFINITION_FORMAT, surveyResultsPath, type SurveyAnswerValue, type SurveyDefinition, type SurveyResponseChannel } from "@lobbystack/shared";

import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };
import surveysCopy from "../public/locales/en/surveys.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

// A survey's results in the dashboard, end to end (docs/features/surveys.md):
// the Surveys page links a published survey to its results, the page counts
// the responses the database holds, the choices at its top narrow every
// figure and the list together, a response opens with its answers, and the
// responses in view are saved as a CSV file. A person's repeat within the
// survey's days is left out until the page is asked to count it, and the
// address in the email of an alert for many responses from one QR sign opens
// the page at that sign. The
// responses are written straight into the database as a settled conversation
// leaves them; how a call or a chat makes them is the other survey journeys'
// subject, and which response is a repeat is surveyRepeats.integration.test.ts's.

const password = "Survey-Results-Password-123!";
const copy = surveysCopy.results;
const fill = (text: string, values: Record<string, string | number>) => Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`{{${key}}}`, String(value)), text);

// Regina is six hours behind UTC all year, so a day there is the same 24 hours whenever this runs.
const ZONE = "America/Regina";
const DAY_MS = 86_400_000;

function migrator() {
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("The disposable E2E database is required.");
  return createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
}

type Database = ReturnType<typeof migrator>;

// Removes only this test's user and business, so copies running in parallel keep theirs. The business takes its surveys and their responses with it.
async function removeFixtures(database: Database, email: string, businessId: string | undefined): Promise<void> {
  if (businessId) {
    await database.db.execute(sql`delete from public.outbox_messages where business_id = ${businessId}`);
    await database.db.execute(sql`delete from public.businesses where id = ${businessId}`);
  }
  await database.db.execute(sql`delete from public.outbox_messages where aggregate_id in (select id from public.users where email = ${email})`);
  await database.db.execute(sql`delete from public.verifications where identifier = ${`email-verification-otp-${email}`}`);
  await database.db.execute(sql`delete from public.users where email = ${email}`);
}

/** Signs up, names the business, and skips the rest of onboarding, which has its own journeys. */
async function signUpWithBusiness(page: Page, testInfo: TestInfo, database: Database, email: string, name: string): Promise<string> {
  await page.addInitScript(() => localStorage.setItem("lobbystack.locale", "en"));
  await isolateAuthRateLimit(page, email, testInfo);
  await page.goto("/en/signup");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  const signedUp = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up/email") && response.request().method() === "POST");
  await page.locator('button[type="submit"]').click();
  expect((await signedUp).ok()).toBe(true);
  await completeSignupEmailVerification(page, email, password);
  await expect(page).toHaveURL(/\/onboarding\/business$/);
  await page.getByLabel(onboarding.businessName.label).fill(name);
  const created = page.waitForResponse((response) => response.url().endsWith("/api/businesses") && response.request().method() === "POST");
  await page.getByRole("button", { name: onboarding.businessName.continue }).click();
  const businessId = (await (await created).json() as { businessId: string }).businessId;
  await database.db.update(businesses).set({ onboardingStage: "complete", timezone: ZONE }).where(eq(businesses.id, businessId));
  // Pro has room for a receptionist besides the default one, which a survey needs.
  await database.db.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", billingInterval: "month" })
    .onConflictDoUpdate({ target: billingAccounts.businessId, set: { plan: "pro", subscriptionState: "active", billingInterval: "month" } });
  return businessId;
}

const visitSurvey: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "To hear how your visit went",
  opening: "Thanks for taking our short visit survey.",
  audience: "The clinic's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 3,
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true },
    { key: "what_went_wrong", label: "What went wrong", ask: "What could we have done better?", type: "text", required: false, onlyIf: { question: "recommend", operator: "at_most", value: 6 } },
    { key: "visit_type", label: "Visit type", ask: "Was your visit a check-up, a treatment or something else?", type: "single_choice", required: false, choices: [{ key: "check_up", label: "Check-up", synonyms: [] }, { key: "treatment", label: "Treatment", synonyms: [] }, { key: "something_else", label: "Something else", synonyms: [] }] },
    { key: "may_contact", label: "Follow-up", ask: "May the manager contact you about your answers?", type: "yes_no", required: false, role: "follow_up_consent" },
  ],
};

type Seeded = { surveyId: string; contactId: string; callId: string; newestId: string; repeatId: string; signId: string };

/**
 * The clinic's visit survey, published for a receptionist of its own, with
 * ten days of responses, today included:
 * - 30 finished phone calls, three a day: 15 gave a 10, 9 an 8 and 6 a 4;
 * - 10 finished website chats from the waiting room's sign, one a day: 5 gave a 9, 1 a 7 and 4 a 2;
 * - 2 phone calls that declined, 1 browser call still under way, and 2 test calls from the dashboard that gave a 0;
 * - 1 repeat: the visitor of the oldest chat called today, within the survey's 30 days, and gave a 0.
 * The newest call is a caller the clinic knows, who agreed to a follow-up.
 * Only a call that was read has a language: a chat, a call under way and a
 * caller who said nothing have none.
 */
async function seedResults(database: Database, businessId: string, email: string): Promise<Seeded> {
  const [owner] = await database.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  const actor = { businessId, actorUserId: owner!.id };
  return await database.db.transaction(async (tx) => {
    const receptionist = await createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Survey line", description: "Asks our visit survey", handle: `visits-${randomUUID().slice(0, 8)}` } });
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit survey", draft: visitSurvey } });
    await updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { receptionistIds: [receptionist.id] } });
    const published = await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
    const sign = await createEntryLinkInTransaction(tx, { businessId, actorUserId: null, link: { receptionistId: receptionist.id, label: "Waiting room" } });
    const [contact] = await tx.insert(contacts).values({ businessId, name: "Ada Park", phone: "+13065550100", email: "ada@example.invalid" }).returning({ id: contacts.id });
    const [conversation] = await tx.insert(conversations).values({ businessId, contactId: contact!.id, channel: "voice", receptionistId: receptionist.id }).returning({ id: conversations.id });
    const now = Date.now();
    const [call] = await tx.insert(calls).values({ businessId, conversationId: conversation!.id, contactId: contact!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date(now), receptionistId: receptionist.id }).returning({ id: calls.id });

    // Each response starts a few milliseconds before this moment on its day, so none is in the future and the list has one order.
    let made = 0;
    type Seed = { daysAgo: number; channel: SurveyResponseChannel; status?: "completed" | "declined" | "started"; score?: number; visit?: string; mayContact?: boolean; wrong?: string; test?: boolean; caller?: "with_call" | "known"; language?: string; repeatOf?: string };
    // A reading names the language a caller spoke, so only a call with answers has one.
    const spokenIn = (seed: Seed): string | null => (seed.channel === "web_chat" || seed.score === undefined ? null : seed.language ?? "en");
    const respond = async (seed: Seed): Promise<string> => {
      made += 1;
      const startedAt = new Date(now - seed.daysAgo * DAY_MS - made);
      const status = seed.status ?? "completed";
      const typed = seed.channel === "web_chat";
      const [response] = await tx.insert(surveyResponses).values({
        businessId,
        surveyId: published.id,
        surveyVersionId: published.currentVersion!.id,
        receptionistId: receptionist.id,
        channel: seed.channel,
        status,
        isTest: seed.test === true,
        repeatOf: seed.repeatOf ?? null,
        language: spokenIn(seed),
        entryLinkId: typed ? sign.id : null,
        contactId: seed.caller ? contact!.id : null,
        callId: seed.caller === "with_call" ? call!.id : null,
        conversationId: seed.caller === "with_call" ? conversation!.id : null,
        startedAt,
        endedAt: status === "started" ? null : new Date(startedAt.getTime() + 90_000),
      }).returning({ id: surveyResponses.id });
      const source = typed ? "chat" as const : "voice" as const;
      const answered = (questionKey: string, value: SurveyAnswerValue, quote: string | null = null) => ({ businessId, responseId: response!.id, questionKey, status: "answered" as const, value, quote, source });
      const answers = seed.score === undefined ? [] : [
        answered("recommend", seed.score, typed ? null : `I'd say ${seed.score}`),
        ...(seed.wrong ? [answered("what_went_wrong", seed.wrong, seed.wrong)] : []),
        ...(seed.visit ? [answered("visit_type", seed.visit)] : []),
        ...(seed.mayContact === undefined ? [] : [answered("may_contact", seed.mayContact)]),
      ];
      if (answers.length) await tx.insert(surveyAnswers).values(answers);
      return response!.id;
    };

    // The newest response first: the caller the clinic knows.
    const newestId = await respond({ daysAgo: 0, channel: "voice", score: 10, visit: "check_up", mayContact: true, caller: "with_call" });
    await respond({ daysAgo: 0, channel: "web_voice", status: "started" });
    const phoneScores = [...Array.from({ length: 14 }, () => 10), ...Array.from({ length: 9 }, () => 8), ...Array.from({ length: 6 }, () => 4)];
    const phoneVisits = [...Array.from({ length: 17 }, () => "check_up"), ...Array.from({ length: 8 }, () => "treatment"), ...Array.from({ length: 4 }, () => "something_else")];
    for (const [index, score] of phoneScores.entries()) {
      // The 29 other phone calls fill the ten days three at a time, today's two after the newest one.
      const daysAgo = Math.floor((index + 1) / 3);
      // The first of them is the same caller on another call, who said no to a follow-up that time.
      await respond({ daysAgo, channel: "voice", score, visit: phoneVisits[index]!, mayContact: false, language: index % 6 === 0 ? "fr" : "en", ...(index === 0 ? { caller: "known" as const } : {}), ...(score <= 6 ? { wrong: `The wait was ${20 + index} minutes.` } : {}) });
    }
    const chatScores = [9, 9, 9, 9, 9, 7, 2, 2, 2, 2];
    const chatVisits = ["check_up", "check_up", "treatment", "treatment", "treatment", "treatment", "treatment", "treatment", "something_else", "something_else"];
    const chatIds: string[] = [];
    for (const [index, score] of chatScores.entries()) {
      chatIds.push(await respond({ daysAgo: index, channel: "web_chat", score, visit: chatVisits[index]!, mayContact: false, ...(score <= 6 ? { wrong: `Nobody told me the price (${index}).` } : {}) }));
    }
    await respond({ daysAgo: 1, channel: "voice", status: "declined" });
    await respond({ daysAgo: 3, channel: "voice", status: "declined" });
    // The team tries a survey from the dashboard, in the browser.
    await respond({ daysAgo: 2, channel: "web_voice", score: 0, test: true });
    await respond({ daysAgo: 2, channel: "web_voice", score: 0, test: true });
    // The visitor whose chat nine days ago gave a 2 called today and gave a 0. They count by the chat, and the call repeats it.
    const repeatId = await respond({ daysAgo: 0, channel: "voice", score: 0, visit: "treatment", mayContact: false, repeatOf: chatIds.at(-1)! });
    return { surveyId: published.id, contactId: contact!.id, callId: call!.id, newestId, repeatId, signId: sign.id };
  });
}

test("an owner reads a survey's results, narrows them, opens a response and saves the responses as a file", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const database = migrator();
  const email = `survey-results-${randomUUID()}@example.invalid`;
  let businessId: string | undefined;
  try {
    businessId = await signUpWithBusiness(page, testInfo, database, email, `Kitsilano Dental ${randomUUID().slice(0, 8)}`);
    const seeded = await seedResults(database, businessId, email);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date());

    /** A tile of the summary: its number and the line under it. */
    const tile = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) }).first();
    const card = (key: string) => page.locator(`[data-slot="card"][data-question="${key}"]`);
    const figures = page.locator("[aria-busy]");
    const settled = () => expect(figures).toHaveAttribute("aria-busy", "false");

    // The Surveys page links a published survey to its results.
    await page.goto("/agent/surveys");
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "Visit survey", exact: true }) });
    await row.getByRole("link", { name: fill(copy.heading, { name: "Visit survey" }), exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/agent/surveys/${seeded.surveyId}/results$`));
    await expect(page.getByRole("heading", { level: 2, name: fill(copy.heading, { name: "Visit survey" }), exact: true })).toBeVisible();

    // Every response but the team's two test calls and the repeat: 40 finished, 2 declined, 1 still under way.
    await expect(tile(copy.summary.responses)).toContainText("43");
    await expect(tile(copy.summary.responses)).toContainText(fill(copy.summary.responsesDetail, { spoken: 33, typed: 10 }));
    await expect(tile(copy.summary.tookPart)).toContainText("40");
    await expect(tile(copy.summary.tookPart)).toContainText(fill(copy.summary.tookPartShare, { share: 95 }));
    await expect(tile(copy.summary.finished)).toContainText(fill(copy.summary.finishedShare, { share: 100 }));
    await expect(tile(copy.summary.declined)).toContainText("2");
    await expect(page.getByText(fill(copy.summary.started_one, { count: 1 }), { exact: true })).toBeVisible();

    // Ten days of responses, a bar a day, spoken under typed, and the same numbers as a table.
    const trend = page.locator('[data-slot="card"]').filter({ hasText: copy.trend.title });
    await expect(trend.getByText(fill(copy.trend.day, { zone: ZONE }), { exact: true })).toBeVisible();
    await expect(trend.locator(".recharts-bar-rectangle path")).toHaveCount(20);
    await expect(trend.locator(".recharts-legend-wrapper")).toContainText(copy.spoken);
    await expect(trend.locator(".recharts-legend-wrapper")).toContainText(copy.typed);
    const days = trend.getByRole("table", { name: copy.trend.title, exact: true }).locator("tbody tr");
    await expect(days).toHaveCount(10);
    expect(await days.evaluateAll((rows) => rows.map((entry) => [...entry.querySelectorAll("td")].map((cell) => cell.textContent)))).toEqual([...Array.from({ length: 6 }, () => ["3", "1"]), ["4", "1"], ["3", "1"], ["4", "1"], ["4", "1"]]);

    // Where the responses came from: the chats came by the sign, a few calls were in French.
    const sources = page.locator('[data-slot="card"]').filter({ hasText: copy.sources.title });
    await expect(sources).toContainText("Phone call");
    await expect(sources).toContainText("Waiting room");
    await expect(sources).toContainText(copy.filters.noSign);
    await expect(sources).toContainText("French");
    // The ten chats, the call under way and the two callers who declined have no language.
    await expect(sources).toContainText(`${copy.filters.unknownLanguage}13`);

    // The score: 20 promoters, 10 passives and 10 detractors of 40. Aloud it is 30 answers; in writing, too few for a score.
    await expect(card("recommend")).toContainText(copy.score.title);
    await expect(card("recommend").getByText("+25", { exact: true })).toBeVisible();
    await expect(card("recommend")).toContainText(`${copy.score.promoters}20 · 50%`);
    await expect(card("recommend")).toContainText(`${copy.score.detractors}10 · 25%`);
    await expect(card("recommend").getByText("+30", { exact: true })).toBeVisible();
    await expect(card("recommend")).toContainText(fill(copy.byMode.answers_other, { count: 30 }));
    await expect(card("recommend")).toContainText(fill(copy.byMode.tooFew_other, { count: 10 }));
    await expect(card("visit_type")).toContainText("Check-up20 · 50%");
    await expect(card("visit_type")).toContainText("Treatment14 · 35%");
    await expect(card("visit_type")).toContainText("Something else6 · 15%");
    await expect(card("may_contact")).toContainText(`${copy.yes}1 · 3%`);
    // An open question shows its latest answers, kept out of session replays.
    await expect(card("what_went_wrong").locator("li")).toHaveCount(5);
    await expect(card("what_went_wrong").locator("li p.ph-mask")).toHaveCount(5);
    await expect(page.getByText(fill(copy.question.small, { limit: 30 }), { exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("survey-results.png"), fullPage: true });

    // The last seven days hold 28 scores, too few for a score: the card shows counts and says why.
    const viewed = (part: "results" | "responses") => page.waitForResponse((response) => new URL(response.url()).pathname === `/api/surveys/${seeded.surveyId}/${part}` && response.request().method() === "GET");
    let read = viewed("results");
    await page.getByLabel(copy.filters.period, { exact: true }).selectOption("last7");
    const narrowed = new URL((await read).url()).searchParams;
    expect([narrowed.get("from"), narrowed.get("to")]).toEqual([new Date(Date.parse(`${today}T00:00:00Z`) - 6 * DAY_MS).toISOString().slice(0, 10), today]);
    await settled();
    await expect(tile(copy.summary.responses)).toContainText("31");
    await expect(days).toHaveCount(7);
    await expect(card("recommend")).not.toContainText(copy.score.title);
    await expect(card("recommend").getByText(fill(copy.question.small, { limit: 30 }), { exact: true })).toBeVisible();
    await expect(card("recommend")).not.toContainText("%");

    // Clearing brings everything back; a channel narrows the figures and the list together.
    await page.getByRole("button", { name: copy.filters.clear, exact: true }).click();
    await settled();
    await expect(tile(copy.summary.responses)).toContainText("43");
    read = viewed("responses");
    await page.getByLabel(copy.filters.channel, { exact: true }).selectOption("web_chat");
    expect(new URL((await read).url()).searchParams.get("channel")).toBe("web_chat");
    await settled();
    await expect(tile(copy.summary.responses)).toContainText(fill(copy.summary.responsesDetail, { spoken: 0, typed: 10 }));
    const list = page.getByRole("table", { name: copy.responses.title, exact: true });
    await expect(list.locator("tbody tr")).toHaveCount(10);
    await expect(list.locator("tbody")).not.toContainText("Phone call");
    await page.getByRole("button", { name: copy.filters.clear, exact: true }).click();
    await settled();

    // The team's own test calls count only when asked: their two zeros would pull the score down.
    await page.getByRole("switch", { name: fill(copy.filters.tests_other, { count: 2 }), exact: true }).click();
    await settled();
    await expect(tile(copy.summary.responses)).toContainText("45");
    await expect(card("recommend").getByText("+19", { exact: true })).toBeVisible();
    await page.getByRole("switch", { name: fill(copy.filters.tests_other, { count: 2 }), exact: true }).click();
    await settled();
    await expect(card("recommend").getByText("+25", { exact: true })).toBeVisible();

    // A person counts once within the survey's days. The repeat counts only when asked: its zero is an 11th detractor of 41.
    const repeats = page.getByRole("switch", { name: fill(copy.filters.repeats_one, { count: 1 }), exact: true });
    await expect(repeats).toHaveAttribute("aria-checked", "false");
    await expect(list.locator("tbody tr")).toHaveCount(43);
    await expect(list.locator(`tbody tr[data-response="${seeded.repeatId}"]`)).toHaveCount(0);
    read = viewed("results");
    await repeats.click();
    expect(new URL((await read).url()).searchParams.get("repeats")).toBe("1");
    await settled();
    await expect(tile(copy.summary.responses)).toContainText("44");
    await expect(card("recommend").getByText("+22", { exact: true })).toBeVisible();
    // The list marks it, and its panel says that the same person's other response is the one that counts.
    await expect(list.locator("tbody tr")).toHaveCount(44);
    const repeat = list.locator(`tbody tr[data-response="${seeded.repeatId}"]`);
    await expect(repeat.getByText(copy.responses.repeat, { exact: true })).toBeVisible();
    await expect(list.locator("tbody").getByText(copy.responses.repeat, { exact: true })).toHaveCount(1);
    await repeat.getByRole("button").click();
    const repeatPanel = page.getByRole("dialog", { name: copy.response.title, exact: true });
    await expect(repeatPanel.getByText(copy.responses.repeat, { exact: true })).toBeVisible();
    const [before, after] = copy.response.repeatOf.split("{{when}}");
    await expect(repeatPanel).toContainText(before!);
    await expect(repeatPanel).toContainText(after!);
    await expect(repeatPanel.locator('[data-question="recommend"]')).toContainText("0");
    await page.screenshot({ path: testInfo.outputPath("survey-response-repeat.png") });
    await page.keyboard.press("Escape");
    await expect(repeatPanel).toHaveCount(0);
    await repeats.click();
    await settled();
    await expect(tile(copy.summary.responses)).toContainText("43");
    await expect(card("recommend").getByText("+25", { exact: true })).toBeVisible();

    // The newest response opens beside the list: its answers, the caller who agreed to a follow-up, and its call.
    await expect(list.locator("tbody tr")).toHaveCount(43);
    await expect(list.locator("tbody tr").first()).toHaveAttribute("data-response", seeded.newestId);
    await list.locator("tbody tr").first().getByRole("button").click();
    const panel = page.getByRole("dialog", { name: copy.response.title, exact: true });
    await expect(panel.getByRole("heading", { name: copy.response.followUpYes, exact: true })).toBeVisible();
    await expect(panel.locator(".ph-no-capture")).toContainText("Ada Park");
    await expect(panel.locator(".ph-no-capture")).toContainText("ada@example.invalid");
    await expect(panel.getByRole("link", { name: copy.response.openContact, exact: true })).toHaveAttribute("href", `/contacts/${seeded.contactId}`);
    await expect(panel.getByRole("link", { name: copy.response.openCall, exact: true })).toHaveAttribute("href", `/calls/${seeded.callId}`);
    await expect(panel.locator('[data-question="recommend"]')).toContainText("10");
    await expect(panel.locator('[data-question="recommend"]')).toContainText(fill(copy.response.quote, { quote: "I'd say 10" }));
    await expect(panel.locator('[data-question="what_went_wrong"]')).toContainText(copy.response.states.notAsked);
    await expect(panel.locator('[data-question="visit_type"]')).toContainText("Check-up");
    await expect(panel.locator('[data-question="may_contact"]')).toContainText(copy.yes);
    await page.screenshot({ path: testInfo.outputPath("survey-response.png") });
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    // The same caller's other call, where they didn't agree: no name and no number, though the clinic knows them.
    await list.locator("tbody tr").nth(2).getByRole("button").click();
    await expect(panel.getByText(copy.response.followUpNo, { exact: true })).toBeVisible();
    await expect(panel.locator(".ph-no-capture")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // The export holds the responses in view, one to a row, named for the survey and the day at the clinic.
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: copy.export.button, exact: true }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`visit-survey-responses-${today}.csv`);
    const bytes = await readFile(await file.path());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = bytes.subarray(3).toString("utf8").split("\r\n");
    expect(lines.at(-1)).toBe("");
    expect(lines).toHaveLength(45);
    // The survey has no cohorts, so the file has no column for them (survey-cohorts.e2e.ts).
    const { cohorts: _cohorts, ...columns } = copy.export.columns;
    expect(lines[0]).toBe([...Object.values(columns).map((heading) => fill(heading, { zone: ZONE })), "Recommend", "What went wrong", "Visit type", "Follow-up"].join(","));
    const newest = lines.find((line) => line.startsWith(`${seeded.newestId},`))!;
    // The caller's number carries an apostrophe, so a spreadsheet doesn't take its plus sign for a formula.
    expect(newest).toContain(",Yes,Ada Park,'+13065550100,ada@example.invalid,10,,Check-up,Yes");
    expect(lines.filter((line) => line.includes("Ada Park"))).toHaveLength(1);
    expect(lines.slice(1, -1).filter((line) => line.includes(",Website chat,"))).toHaveLength(10);
    // The repeat isn't in view, so it isn't in the file, and no response in the file is marked as one.
    expect(lines.some((line) => line.startsWith(`${seeded.repeatId},`))).toBe(false);
    const repeatColumn = lines[0]!.split(",").indexOf(copy.export.columns.repeat);
    expect(repeatColumn).toBe(10);
    // A response's time is written with commas, in quotes: it is read here as one cell, like the others.
    expect(new Set(lines.slice(1, -1).map((line) => line.replace(/"[^"]*"/g, "quoted").split(",")[repeatColumn]))).toEqual(new Set([copy.no]));

    // The same page in the dark theme, for the chart's colours.
    await page.evaluate(() => localStorage.setItem("theme", "dark"));
    await page.reload();
    await expect.poll(() => page.locator("html").evaluate((element) => element.classList.contains("dark"))).toBe(true);
    await expect(trend.locator(".recharts-bar-rectangle path")).toHaveCount(20);
    await expect(list.locator("tbody tr")).toHaveCount(43);
    await page.waitForTimeout(1_000);
    await page.screenshot({ path: testInfo.outputPath("survey-results-dark.png"), fullPage: true });

    // The button in the email of an alert for many responses from one sign opens the page at that sign: its ten chats, over all the days.
    read = viewed("results");
    await page.goto(surveyResultsPath(seeded.surveyId, { signId: seeded.signId }));
    expect(new URL((await read).url()).searchParams.get("sign")).toBe(seeded.signId);
    await settled();
    await expect(page.getByLabel(copy.filters.sign, { exact: true })).toHaveValue(seeded.signId);
    await expect(page.getByLabel(copy.filters.sign, { exact: true }).locator("option:checked")).toHaveText("Waiting room");
    await expect(page.getByLabel(copy.filters.period, { exact: true })).toHaveValue("all");
    await expect(tile(copy.summary.responses)).toContainText("10");
    await expect(tile(copy.summary.responses)).toContainText(fill(copy.summary.responsesDetail, { spoken: 0, typed: 10 }));
    await expect(list.locator("tbody tr")).toHaveCount(10);
    await page.screenshot({ path: testInfo.outputPath("survey-results-sign.png"), fullPage: true });
    // It is a choice like any other on the row, and clearing it shows every response again.
    await page.getByRole("button", { name: copy.filters.clear, exact: true }).click();
    await settled();
    await expect(tile(copy.summary.responses)).toContainText("43");
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});
