import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";

import { billingAccounts, businesses, createDatabaseClient, infoPackageItems, infoPackages, storageObjects, users, withBusinessTransaction } from "@lobbystack/db";
import { createInfoPackageInTransaction, saveInfoPackageSettingsInTransaction, setInfoPackageStatusInTransaction, updateInfoPackageInTransaction } from "@lobbystack/domain";

import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };
import copy from "../public/locales/en/packages.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

// An info package's editor (docs/features/info-packages.md) saving a package
// that already has a file and a link. The editor sends each one back by its
// id alone, and the server keeps it as it is, so turning off "Share a
// download link in website chats" saves without uploading anything again.

const password = "Package-Editor-Password-123!";

function migrator() {
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("The disposable E2E database is required.");
  return createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
}

type Database = ReturnType<typeof migrator>;

// Removes only this test's user and business, so copies running in parallel keep theirs. The business takes its packages with it.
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
async function signUpWithBusiness(page: Page, testInfo: TestInfo, database: Database, email: string, name: string): Promise<{ userId: string; businessId: string }> {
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
  await database.db.update(businesses).set({ onboardingStage: "complete" }).where(eq(businesses.id, businessId));
  // Pro has packages, as Polar's webhook would set it.
  await database.db.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", billingInterval: "month" })
    .onConflictDoUpdate({ target: billingAccounts.businessId, set: { plan: "pro", subscriptionState: "active", billingInterval: "month" } });
  const [owner] = await database.db.select({ id: users.id }).from(users).where(eq(users.normalizedEmail, email)).limit(1);
  return { userId: owner!.id, businessId };
}

/** A package that is on, with an uploaded file and a link, and the business's sending settings saved. */
async function seedPackage(database: Database, owner: { userId: string; businessId: string }): Promise<string> {
  const { userId, businessId } = owner;
  const fileId = randomUUID();
  await database.db.insert(storageObjects).values({ id: fileId, businessId, objectKey: `${businessId}/package/${fileId}/customer-guide.pdf`, purpose: "package", fileName: "customer-guide.pdf", contentType: "application/pdf", contentLength: 623_000, status: "ready" });
  return await withBusinessTransaction(database.db, { businessId, userId, actorType: "operator" }, async (tx) => {
    const actor = { businessId, actorUserId: userId };
    await saveInfoPackageSettingsInTransaction(tx, { ...actor, settings: { senderName: "Harbour View Strata", replyTo: "office@example.invalid", mailingAddress: "100 Main St, Vancouver, BC V6B 1A1", contactLine: "604-555-0100", privacyUrl: null } });
    const created = await createInfoPackageInTransaction(tx, { ...actor, package: { name: "Customer guide", offerWhen: "when someone asks for the customer guide" } });
    await updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: {
      revision: created.revision,
      emailSubject: "Your {{package_name}} from {{business_name}}",
      emailBody: "Here is what you asked for.",
      items: [{ storageObjectId: fileId, displayName: "Customer guide" }, { url: "https://example.invalid/move-in", displayName: "Move-in checklist" }],
    } });
    return (await setInfoPackageStatusInTransaction(tx, { ...actor, packageId: created.id, action: "activate" })).id;
  });
}

test("an owner turns off a package's link in website chats and saves it, keeping the file and link it already has", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const database = migrator();
  const email = `package-editor-${randomUUID()}@example.invalid`;
  let businessId: string | undefined;
  try {
    const owner = await signUpWithBusiness(page, testInfo, database, email, `Harbour View Strata ${randomUUID().slice(0, 8)}`);
    businessId = owner.businessId;
    const packageId = await seedPackage(database, owner);
    const stored = async () => (await database.db.select({ chatLink: infoPackages.chatLink, revision: infoPackages.revision }).from(infoPackages).where(eq(infoPackages.id, packageId)))[0]!;
    const items = async () => await database.db.select({ id: infoPackageItems.id, displayName: infoPackageItems.displayName, storageObjectId: infoPackageItems.storageObjectId, url: infoPackageItems.url })
      .from(infoPackageItems).where(eq(infoPackageItems.packageId, packageId)).orderBy(asc(infoPackageItems.position));
    const before = await items();
    expect(before.map((item) => item.displayName)).toEqual(["Customer guide", "Move-in checklist"]);

    await page.goto(`/agent/packages/${packageId}`);
    const chatLink = page.getByRole("checkbox", { name: copy.editor.chatLink, exact: true });
    await expect(chatLink).toBeChecked();
    const itemName = (position: number) => page.getByRole("textbox", { name: copy.editor.itemName.replace("{{position}}", String(position)), exact: true });
    await expect(itemName(1)).toHaveValue("Customer guide");
    await expect(itemName(2)).toHaveValue("Move-in checklist");
    await chatLink.click();
    await expect(chatLink).not.toBeChecked();
    await expect(page.getByText(copy.editor.unsaved).first()).toBeVisible();

    const saved = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/packages/${packageId}` && response.request().method() === "PATCH");
    await page.getByRole("button", { name: copy.actions.save, exact: true }).first().click();
    const response = await saved;
    expect(response.status(), await response.text()).toBe(200);
    await expect(page.getByText(copy.toast.saved.replace("{{name}}", "Customer guide"))).toBeVisible();
    await expect(page.getByText(copy.errors.items)).toHaveCount(0);
    await expect(page.getByText(copy.editor.unsaved)).toHaveCount(0);

    // The same file and link, under the same ids, and the chat's link off.
    expect(await stored()).toMatchObject({ chatLink: false });
    expect(await items()).toEqual(before);

    await page.reload();
    await expect(chatLink).not.toBeChecked();
    await expect(itemName(1)).toHaveValue("Customer guide");
    await expect(itemName(2)).toHaveValue("Move-in checklist");
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});
