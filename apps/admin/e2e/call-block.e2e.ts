import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";

import { auditLogs, businesses, calls, contacts, conversations, createDatabaseClient, transcripts } from "@lobbystack/db";

import callCopy from "../public/locales/en/calls.json" with { type: "json" };
import contactCopy from "../public/locales/en/contacts.json" with { type: "json" };
import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

const password = "Call-Block-Password-123!";
const prefix = "call-block";
const copy = callCopy.detail.blocking;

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

test("an owner blocks a caller's number from the call's page only after confirming, finds it under Blocked, and unblocks it", async ({ page }, testInfo) => {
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
    await page.getByLabel(onboarding.businessName.label).fill(`Call Block ${randomUUID().slice(0, 8)}`);
    const created = page.waitForResponse((response) => response.url().endsWith("/api/businesses") && response.request().method() === "POST");
    await page.getByRole("button", { name: onboarding.businessName.continue }).click();
    businessId = (await (await created).json() as { businessId: string }).businessId;
    // The rest of onboarding has its own journeys; the dashboard opens once it's complete.
    await database.db.update(businesses).set({ onboardingStage: "complete" }).where(eq(businesses.id, businessId));

    // A phone call from a caller the owner wants to stop hearing from.
    const contactId = randomUUID(), callId = randomUUID(), conversationId = randomUUID();
    await database.db.insert(contacts).values({ id: contactId, businessId, name: "Persistent Caller", phone: "+14165550177" });
    await database.db.insert(conversations).values({ id: conversationId, businessId, contactId, channel: "voice" });
    await database.db.insert(calls).values({ id: callId, businessId, conversationId, contactId, provider: "openai_live", providerCallId: `rtc_${callId}`, transport: "voice", status: "completed", startedAt: new Date(Date.now() - 30 * 60_000), endedAt: new Date(Date.now() - 29 * 60_000), providerDurationSeconds: 60 });
    const greeting = "Thank you for calling. How can I help you?";
    await database.db.insert(transcripts).values({ businessId, callId, sequence: 1, speaker: "assistant", text: greeting });
    const blockedAt = async () => (await database.db.select({ blockedAt: contacts.operatorBlockedAt }).from(contacts).where(eq(contacts.id, contactId)))[0]?.blockedAt ?? null;

    await page.goto(`/calls/${callId}`);
    await expect(page.getByText(greeting)).toBeVisible();

    // Cancelling the dialog blocks nothing.
    const blockButton = page.getByRole("button", { name: copy.blockAction, exact: true });
    const unblockButton = page.getByRole("button", { name: copy.unblockAction, exact: true });
    const dialog = page.getByRole("alertdialog");
    await blockButton.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(copy.blockTitle, { exact: true })).toBeVisible();
    await expect(dialog.getByText(/416/)).toBeVisible();
    await dialog.getByRole("button", { name: copy.cancel, exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await blockedAt()).toBeNull();

    // Confirming blocks the number, and the page says so.
    await blockButton.click();
    const blocked = page.waitForResponse((response) => response.url().includes(`/api/calls/${callId}?`) && response.request().method() === "PATCH");
    await dialog.getByRole("button", { name: copy.blockConfirm, exact: true }).click();
    expect((await blocked).ok()).toBe(true);
    await expect(page.getByText(copy.blockSuccess, { exact: true })).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(copy.badge, { exact: true })).toBeVisible();
    await expect(unblockButton).toBeVisible();
    expect(await blockedAt()).toBeInstanceOf(Date);
    expect(await database.db.select({ eventType: auditLogs.eventType, payload: auditLogs.payload }).from(auditLogs).where(eq(auditLogs.entityId, contactId))).toEqual([{ eventType: "contact.blocked", payload: { source: "call_page", callId } }]);

    // Contacts lists it under Blocked.
    await page.goto("/contacts");
    const callerRow = page.getByRole("row").filter({ hasText: "Persistent Caller" });
    await expect(callerRow).toHaveCount(1);
    await page.getByRole("combobox", { name: contactCopy.page.filterLabel }).selectOption("blocked");
    await expect(callerRow).toHaveCount(1);

    // Unblocking from the call's page lets its calls through again.
    await page.goto(`/calls/${callId}`);
    await unblockButton.click();
    await expect(dialog.getByText(copy.unblockTitle, { exact: true })).toBeVisible();
    const unblocked = page.waitForResponse((response) => response.url().includes(`/api/calls/${callId}?`) && response.request().method() === "PATCH");
    await dialog.getByRole("button", { name: copy.unblockConfirm, exact: true }).click();
    expect((await unblocked).ok()).toBe(true);
    await expect(page.getByText(copy.unblockSuccess, { exact: true })).toBeVisible();
    await expect(blockButton).toBeVisible();
    await expect(page.getByText(copy.badge, { exact: true })).toHaveCount(0);
    expect(await blockedAt()).toBeNull();
    expect((await database.db.select({ eventType: auditLogs.eventType }).from(auditLogs).where(eq(auditLogs.entityId, contactId)).orderBy(asc(auditLogs.createdAt))).map((row) => row.eventType)).toEqual(["contact.blocked", "contact.unblocked"]);

    await page.goto("/contacts");
    await page.getByRole("combobox", { name: contactCopy.page.filterLabel }).selectOption("blocked");
    await expect(page.getByText(contactCopy.page.emptyBlocked, { exact: true })).toBeVisible();
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});
