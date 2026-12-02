import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { count, eq, sql } from "drizzle-orm";

import { auditLogs, businesses, calls, contacts, conversations, createDatabaseClient, transcripts } from "@lobbystack/db";

import callCopy from "../public/locales/en/calls.json" with { type: "json" };
import commonCopy from "../public/locales/en/common.json" with { type: "json" };
import contactCopy from "../public/locales/en/contacts.json" with { type: "json" };
import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

const password = "Call-Delete-Password-123!";
const prefix = "call-delete";
const copy = callCopy.detail.delete;
const actions = contactCopy.table.actions;

function migrator() {
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("The disposable E2E database is required.");
  return createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
}

// Removes only this test's user and business, so copies running in parallel keep theirs.
async function removeFixtures(database: ReturnType<typeof migrator>, email: string, businessId: string | undefined): Promise<void> {
  if (businessId) {
    await database.db.execute(sql`delete from public.outbox_messages where business_id = ${businessId}`);
    await database.db.execute(sql`delete from public.businesses where id = ${businessId}`);
  }
  await database.db.execute(sql`delete from public.outbox_messages where aggregate_id in (select id from public.users where email = ${email})`);
  await database.db.execute(sql`delete from public.verifications where identifier = ${`email-verification-otp-${email}`}`);
  await database.db.execute(sql`delete from public.users where email = ${email}`);
}

test("an owner deletes a test call from its page and a web caller's contact with its call, while a customer's contact stays", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const database = migrator();
  const email = `${prefix}-${randomUUID()}@example.invalid`;
  let businessId: string | undefined;
  try {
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
    await page.getByLabel(onboarding.businessName.label).fill(`Call Delete ${randomUUID().slice(0, 8)}`);
    const created = page.waitForResponse((response) => response.url().endsWith("/api/businesses") && response.request().method() === "POST");
    await page.getByRole("button", { name: onboarding.businessName.continue }).click();
    businessId = (await (await created).json() as { businessId: string }).businessId;
    // The rest of onboarding has its own journeys; the dashboard opens once it's complete.
    await database.db.update(businesses).set({ onboardingStage: "complete" }).where(eq(businesses.id, businessId));

    // Two browser calls, each with the contact of its own that a call without a number gets
    // (the second blocked, as in the report), and a phone call from a customer.
    const testCaller = randomUUID(), webCaller = randomUUID(), customer = randomUUID();
    const testCall = randomUUID(), webCall = randomUUID(), customerCall = randomUUID();
    const testConversation = randomUUID(), webConversation = randomUUID(), customerConversation = randomUUID();
    await database.db.insert(contacts).values([
      { id: testCaller, businessId },
      { id: webCaller, businessId, operatorBlockedAt: new Date() },
      { id: customer, businessId, name: "Marie Tremblay", phone: "+14165550199" },
    ]);
    await database.db.insert(conversations).values([
      { id: testConversation, businessId, contactId: testCaller, channel: "voice" },
      { id: webConversation, businessId, contactId: webCaller, channel: "voice" },
      { id: customerConversation, businessId, contactId: customer, channel: "voice" },
    ]);
    const ended = (minutesAgo: number) => ({ startedAt: new Date(Date.now() - minutesAgo * 60_000), endedAt: new Date(Date.now() - minutesAgo * 60_000 + 15_000), providerDurationSeconds: 15, status: "completed", provider: "openai_live" });
    await database.db.insert(calls).values([
      { id: testCall, businessId, conversationId: testConversation, contactId: testCaller, providerCallId: `rtc_${testCall}`, transport: "web_voice", ...ended(10) },
      { id: webCall, businessId, conversationId: webConversation, contactId: webCaller, providerCallId: `rtc_${webCall}`, transport: "web_voice", ...ended(30) },
      { id: customerCall, businessId, conversationId: customerConversation, contactId: customer, providerCallId: `rtc_${customerCall}`, transport: "voice", ...ended(60) },
    ]);
    const greeting = "Thank you for calling. I'm your AI assistant. How can I help you?";
    await database.db.insert(transcripts).values([
      { businessId, callId: testCall, sequence: 1, speaker: "assistant", text: greeting },
      { businessId, callId: testCall, sequence: 2, speaker: "caller", text: "Just testing." },
    ]);
    const callRows = async (callId: string) => (await database.db.select({ rows: count() }).from(calls).where(eq(calls.id, callId)))[0]?.rows;
    const contactRows = async (contactId: string) => (await database.db.select({ rows: count() }).from(contacts).where(eq(contacts.id, contactId)))[0]?.rows;
    const webRows = page.getByRole("row").filter({ hasText: commonCopy.channels.webCall });
    const dialog = page.getByRole("alertdialog");

    // Delete the test call from its page: Cancel keeps it, Delete call deletes it.
    await page.goto(`/calls/${testCall}`);
    await expect(page.getByText(greeting)).toBeVisible();
    const deleteCall = page.getByRole("button", { name: copy.action, exact: true });
    await deleteCall.click();
    await expect(dialog.getByText(copy.title, { exact: true })).toBeVisible();
    await expect(dialog.getByText(copy.descriptionCallerOnly, { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: copy.cancel, exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await callRows(testCall)).toBe(1);

    await deleteCall.click();
    const callDeleted = page.waitForResponse((response) => response.url().includes(`/api/calls/${testCall}?`) && response.request().method() === "DELETE");
    await dialog.getByRole("button", { name: copy.confirm, exact: true }).click();
    expect((await callDeleted).ok()).toBe(true);
    await expect(page).toHaveURL(/\/calls$/);
    await expect(page.getByText(copy.done, { exact: true })).toBeVisible();
    await expect(webRows).toHaveCount(1);
    await expect(page.getByRole("row").filter({ hasText: "Marie Tremblay" })).toHaveCount(1);
    // Gone with its transcript, and its caller's contact with it, since it was their only call.
    expect(await callRows(testCall)).toBe(0);
    expect((await database.db.select({ lines: count() }).from(transcripts).where(eq(transcripts.callId, testCall)))[0]?.lines).toBe(0);
    expect(await contactRows(testCaller)).toBe(0);
    expect((await database.db.select({ eventType: auditLogs.eventType }).from(auditLogs).where(eq(auditLogs.entityId, testCall))).map((row) => row.eventType)).toEqual(["call.deleted"]);
    await page.goto(`/calls/${testCall}`);
    await expect(page.getByText(callCopy.detail.notFound, { exact: true })).toBeVisible();

    // The web caller from the report: Delete contact on its page takes its call too.
    await page.goto(`/contacts/${webCaller}`);
    await page.getByRole("button", { name: actions.moreOptions }).click();
    await page.getByRole("menuitem", { name: actions.deleteContact }).click();
    await expect(dialog.getByText(actions.deleteWithCallsDescription_one, { exact: true })).toBeVisible();
    const contactDeleted = page.waitForResponse((response) => response.url().includes(`/api/contacts/${webCaller}?`) && response.request().method() === "DELETE");
    await dialog.getByRole("button", { name: actions.deleteConfirm, exact: true }).click();
    expect((await contactDeleted).ok()).toBe(true);
    await expect(page).toHaveURL(/\/contacts$/);
    await expect(page.getByText(actions.deleteSuccess, { exact: true })).toBeVisible();
    expect(await contactRows(webCaller)).toBe(0);
    expect(await callRows(webCall)).toBe(0);

    // A customer with a number keeps their contact while it has a call, and the dialog says why.
    await page.goto(`/contacts/${customer}`);
    await page.getByRole("button", { name: actions.moreOptions }).click();
    await page.getByRole("menuitem", { name: actions.deleteContact }).click();
    await expect(dialog.getByText(actions.deleteRefusedTitle, { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: actions.deleteConfirm, exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: actions.deleteClose, exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await contactRows(customer)).toBe(1);
    expect(await callRows(customerCall)).toBe(1);
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});
