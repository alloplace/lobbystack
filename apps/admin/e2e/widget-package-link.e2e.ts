import { createHash, randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { billingAccounts, businesses, createDatabaseClient, infoPackageDeliveries, outboxMessages, users, widgetKeys, withBusinessTransaction, type Database } from "@lobbystack/db";
import { createBusiness, createInfoPackageInTransaction, refreshBusinessSnapshot, saveInfoPackageSettingsInTransaction, setInfoPackageStatusInTransaction, updateInfoPackageInTransaction } from "@lobbystack/domain";
import { startWidgetProvider } from "./fixtures/widget-provider";
import english from "../public/locales/en/widget.json" with { type: "json" };

// A package's download link in the website chat
// (docs/features/info-packages.md#share-a-link-in-a-chat), end to end: the
// stand-in model calls shareInfoPackageLink for a visitor who asks for the
// package, the chat route puts the link under the reply, and the widget shows
// it as a card that opens the download page. Asked again, the chat shows the
// same link, and a reload brings both cards back from the chat's history.
// Like the other chat journeys, it shows the chain from the widget to the
// database, never a model's judgment.

let provider: Awaited<ReturnType<typeof startWidgetProvider>> | undefined;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => { if (process.env.WIDGET_E2E === "1") provider = await startWidgetProvider(); });
test.afterAll(async () => { if (provider) await new Promise<void>((resolve, reject) => provider!.server.close(error => error ? reject(error) : resolve())); });

async function seedBusiness(database: Database) {
  const userId = randomUUID();
  const email = `${userId}@example.invalid`;
  await database.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Sam Owner" });
  const { businessId } = await createBusiness({ db: database }, { userId, name: "Harbour View Strata", timezone: "UTC", businessType: "property_management", deploymentMode: "self_hosted_standard" });
  await database.update(businesses).set({ onboardingStage: "complete" }).where(eq(businesses.id, businessId));
  await database.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "self_hosted_standard", subscriptionState: "active" });
  // The sending settings and one package that is on, with a link and the chat's link left on.
  const packageId = await withBusinessTransaction(database, { businessId, userId, actorType: "operator" }, async (tx) => {
    const actor = { businessId, actorUserId: userId };
    await saveInfoPackageSettingsInTransaction(tx, { ...actor, settings: { senderName: "Harbour View Strata", replyTo: "office@example.invalid", mailingAddress: "100 Main St, Vancouver, BC V6B 1A1", contactLine: "604-555-0100", privacyUrl: null } });
    const created = await createInfoPackageInTransaction(tx, { ...actor, package: { name: "Move-in package", offerWhen: "when someone asks about moving in" } });
    await updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: {
      revision: created.revision,
      emailSubject: "Your {{package_name}} from {{business_name}}",
      emailBody: "Here is what you asked for.",
      items: [{ url: "https://example.invalid/move-in-guide", displayName: "Move-in guide" }],
    } });
    return (await setInfoPackageStatusInTransaction(tx, { ...actor, packageId: created.id, action: "activate" })).id;
  });
  const key = `package-link-e2e-${randomUUID()}`;
  await database.insert(widgetKeys).values({ businessId, keyHash: createHash("sha256").update(key).digest("hex"), allowedOrigins: ["http://localhost:18090"], config: { title: "Harbour View Strata", localeOverride: "en" } });
  // The snapshot holds packages only where PACKAGES_ENABLED is on, as it is
  // on the server these journeys run against (playwright.config.ts).
  const packagesEnabled = process.env.PACKAGES_ENABLED;
  process.env.PACKAGES_ENABLED = "true";
  try {
    await refreshBusinessSnapshot({ db: database }, { businessId });
  } finally {
    if (packagesEnabled === undefined) delete process.env.PACKAGES_ENABLED;
    else process.env.PACKAGES_ENABLED = packagesEnabled;
  }
  return { userId, businessId, packageId, key };
}

test("a visitor who asks for a package gets its download link in the chat, as a card that opens the download page", async ({ browser, baseURL }) => {
  test.skip(process.env.WIDGET_E2E !== "1", "Requires the isolated local AI endpoint; never run against live provider keys.");
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("Disposable E2E database required.");
  const database = createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
  const { userId, businessId, packageId, key } = await seedBusiness(database.db);
  const context = await browser.newContext({ locale: "en", deviceScaleFactor: 2 });
  const deliveries = () => database.db.select({ id: infoPackageDeliveries.id, packageId: infoPackageDeliveries.packageId, status: infoPackageDeliveries.status, channel: infoPackageDeliveries.channel, recipientEmail: infoPackageDeliveries.recipientEmail })
    .from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, businessId));
  try {
    const page = await context.newPage();
    await page.goto(`http://localhost:18090/widget-host?key=${key}`);
    await page.getByRole("button", { name: "Open chat", exact: true }).click();
    const frame = page.frameLocator('iframe[title="Chat with us"]');
    const composer = frame.getByRole("textbox", { name: english.chat.composerPlaceholder, exact: true });
    await expect(composer).toBeEnabled();

    await composer.fill("Can I have the move-in package?");
    await composer.press("Enter");
    const cards = frame.getByRole("list", { name: english.chat.packageLinks });
    await expect(cards.getByRole("link")).toHaveCount(1, { timeout: 20_000 });
    const card = cards.getByRole("link").first();
    await expect(card).toContainText("Move-in package");
    await expect(card).toContainText(english.chat.packageLinkOpen);
    await expect(frame.getByText(/^Here it is\. The link works until \d{4}-\d{2}-\d{2}\.$/)).toBeVisible();
    // The card leads to the deployment's own download page, in a new tab.
    const href = await card.getAttribute("href");
    expect(href).toMatch(/^https?:\/\/[^/]+\/d\/[A-Za-z0-9_-]+$/);
    expect(new URL(href!).origin).toBe(new URL(baseURL!).origin);
    expect(await card.getAttribute("target")).toBe("_blank");

    // No email: the link is a Sent log row with no address, and nothing waits to be sent.
    await expect.poll(deliveries).toEqual([{ id: expect.any(String), packageId, status: "shared", channel: "chat", recipientEmail: null }]);
    expect(await database.db.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "package.send")))).toEqual([]);

    const downloadPage = await Promise.all([context.waitForEvent("page"), card.click()]).then(([opened]) => opened);
    await expect(downloadPage.getByRole("heading", { name: "Move-in package" })).toBeVisible();
    await expect(downloadPage.getByText("Move-in guide")).toBeVisible();
    await downloadPage.screenshot({ path: test.info().outputPath("download-page-from-chat.png") });
    await downloadPage.close();

    // Asked again, the chat shows the same link, and keeps one row.
    await composer.fill("Could you show me the move-in package again?");
    await composer.press("Enter");
    await expect(frame.getByText(/^Here it is\./)).toHaveCount(2, { timeout: 20_000 });
    const links = frame.getByRole("list", { name: english.chat.packageLinks }).getByRole("link");
    await expect(links).toHaveCount(2);
    expect(await links.nth(1).getAttribute("href")).toBe(href);
    expect(await deliveries()).toHaveLength(1);
    await page.locator('iframe[title="Chat with us"]').screenshot({ path: test.info().outputPath("widget-package-link.png") });

    // The chat's history brings the cards back after a reload.
    await page.reload();
    await page.getByRole("button", { name: "Open chat", exact: true }).click();
    await expect(frame.getByRole("list", { name: english.chat.packageLinks }).getByRole("link")).toHaveCount(2, { timeout: 20_000 });
    expect(await frame.getByRole("list", { name: english.chat.packageLinks }).getByRole("link").first().getAttribute("href")).toBe(href);
  } finally {
    await context.close();
    await database.db.delete(outboxMessages).where(eq(outboxMessages.businessId, businessId));
    await database.db.delete(businesses).where(eq(businesses.id, businessId));
    await database.db.delete(users).where(eq(users.id, userId));
    await database.pool.end();
  }
});
