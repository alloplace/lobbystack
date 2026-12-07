import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { and, eq, sql } from "drizzle-orm";

import { businesses, conversations, createDatabaseClient, widgetKeys } from "@lobbystack/db";

import messagesCopy from "../public/locales/en/messages.json" with { type: "json" };
import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };
import settings from "../public/locales/en/settings.json" with { type: "json" };
import widgetCopy from "../public/locales/en/widget.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";
import { startWidgetProvider } from "./fixtures/widget-provider";

const password = "Widget-Settings-Password-123!";
const prefix = "widget-settings";
const hostOrigin = "http://localhost:18090";
// A plain website that carries exactly the snippets the dashboard shows: the chat's at /, the Talk button's at /talk.
// The bubble and the button draw without a session, so they need no AI endpoint.
const snippetSitePort = 18091;

async function serveSnippetSite(snippets: { chat: string; talk: string }): Promise<Server> {
  const server = createServer((request, response) => {
    response.setHeader("content-type", "text/html");
    const snippet = request.url === "/talk" ? snippets.talk : snippets.chat;
    response.end(`<!doctype html><html lang="en"><body><h1>Snippet site</h1>${snippet}</body></html>`);
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(snippetSitePort, "127.0.0.1", resolve); });
  return server;
}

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

/** What doesn't fit in a table: the table itself when it scrolls sideways, and anything that spills out of its cell. */
async function spills(table: Locator): Promise<string[]> {
  return table.evaluate((element) => {
    const found: string[] = [];
    const scroller = element.parentElement!;
    if (scroller.scrollWidth > scroller.clientWidth) found.push(`the table: ${scroller.scrollWidth} px in ${scroller.clientWidth} px`);
    for (const cell of element.querySelectorAll("th, td")) {
      const box = cell.getBoundingClientRect();
      for (const part of cell.querySelectorAll("*")) {
        const inner = part.getBoundingClientRect();
        if (inner.width > 1 && (inner.left < box.left - 0.5 || inner.right > box.right + 0.5)) found.push(`${part.textContent?.trim() || part.tagName} in ${cell.textContent?.trim() || cell.tagName}`);
      }
    }
    return found;
  });
}

async function sessionStatus(request: APIRequestContext, widgetKey: string, origin = hostOrigin): Promise<number> {
  const response = await request.post("/api/widget/session", { headers: { origin }, data: { widgetKey, visitorId: randomUUID() } });
  return response.status();
}

test("the sidebar opens widget settings, where an owner creates a widget in a dialog, edits, pauses and revokes it, and it works on their site", async ({ page, request }, testInfo) => {
  test.setTimeout(180_000);
  const database = migrator();
  const email = `${prefix}-${randomUUID()}@example.invalid`;
  let businessId: string | undefined;
  let provider: Awaited<ReturnType<typeof startWidgetProvider>> | undefined;
  let snippetSite: Server | undefined;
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
    await page.getByLabel(onboarding.businessName.label).fill(`Widget Settings ${randomUUID().slice(0, 8)}`);
    const created = page.waitForResponse((response) => response.url().endsWith("/api/businesses") && response.request().method() === "POST");
    await page.getByRole("button", { name: onboarding.businessName.continue }).click();
    businessId = (await (await created).json() as { businessId: string }).businessId;
    // The rest of onboarding has its own journeys; the dashboard opens once it's complete.
    await database.db.update(businesses).set({ onboardingStage: "complete" }).where(eq(businesses.id, businessId));

    // The sidebar links the widget settings from any page, and only that item is active there.
    await page.goto("/");
    const sidebar = page.locator('[data-slot="sidebar"]');
    await sidebar.getByRole("link", { name: settings.sections.widget, exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/widget$/);
    await expect(sidebar.getByRole("link", { name: settings.sections.widget, exact: true })).toHaveAttribute("data-active", "");
    await expect(page.getByText(settings.widget.list.empty, { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("widget-settings-empty.png"), fullPage: true });

    // A new widget asks only for its name, its websites and who answers, then shows its code.
    await page.getByRole("button", { name: settings.widget.list.new, exact: true }).click();
    const newWidget = page.getByRole("dialog", { name: settings.widget.new.title, exact: true });
    await newWidget.getByLabel(settings.widget.fields.name, { exact: true }).fill("Main website");
    // It starts with the dashboard's own address; this site is the host page's.
    const removeWebsite = newWidget.getByRole("button", { name: new RegExp(`^${settings.widget.fields.removeWebsite.replace("{{website}}", "")}`) });
    while (await removeWebsite.count()) await removeWebsite.first().click();
    const websites = newWidget.getByRole("textbox", { name: settings.widget.fields.websites, exact: true });
    await websites.fill(hostOrigin);
    await websites.press("Enter");
    await expect(newWidget.getByRole("list", { name: settings.widget.fields.websites, exact: true }).getByRole("listitem")).toHaveText([hostOrigin]);
    await page.screenshot({ path: testInfo.outputPath("widget-settings-new.png") });
    const createdKey = page.waitForResponse((response) => response.url().includes("/api/widget-keys?") && response.request().method() === "POST");
    await newWidget.getByRole("button", { name: settings.widget.new.create, exact: true }).click();
    expect((await createdKey).ok()).toBe(true);
    const ready = page.getByRole("dialog", { name: settings.widget.ready.title, exact: true });
    await expect(ready).toBeVisible();
    // Both codes at once, one under the other, each with its own Copy code: no switch between them.
    const snippet = await ready.getByLabel(settings.widget.install.chatCode, { exact: true }).innerText();
    const widgetKey = /key=(wk_live_[^"&]+)/.exec(snippet)?.[1] ?? "";
    expect(widgetKey).toMatch(/^wk_live_/);
    expect(snippet).toContain(`/embed.js?key=${widgetKey}"`);
    expect(snippet).toContain(`data-widget-key="${widgetKey}"`);
    const talkSnippet = await ready.getByLabel(settings.widget.install.talkCode, { exact: true }).innerText();
    expect(talkSnippet).toContain(`/embed.js?key=${widgetKey}&mode=talk"`);
    expect(talkSnippet).toContain(`data-mode="talk"`);
    await expect(ready.getByRole("button", { name: `${settings.widget.install.copy} ${settings.widget.install.chat}`, exact: true })).toBeVisible();
    await expect(ready.getByRole("button", { name: `${settings.widget.install.copy} ${settings.widget.install.talk}`, exact: true })).toBeVisible();
    await expect(ready.getByRole("button", { name: settings.widget.install.talk, exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("widget-settings-created.png") });

    // From there to its look, which saves with the rest of the widget.
    await ready.getByRole("button", { name: settings.widget.ready.customize, exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Main website", exact: true });
    await expect(editor.getByRole("tab", { name: settings.widget.edit.tabs.look, exact: true })).toHaveAttribute("aria-selected", "true");
    // The tab row scrolls only sideways, on a phone: anything taller would put a scrollbar beside it on Windows.
    expect(await editor.getByRole("tablist").evaluate((list) => list.parentElement!.scrollHeight - list.parentElement!.clientHeight)).toBe(0);
    // The keyboard starts on the open tab, and Tab takes it to the tab's panel, which shows that it has it.
    await expect(editor.getByRole("tab", { name: settings.widget.edit.tabs.look, exact: true })).toBeFocused();
    const panel = editor.getByRole("tabpanel");
    const panelShadow = () => panel.evaluate((element) => getComputedStyle(element).boxShadow);
    const unfocused = await panelShadow();
    await page.keyboard.press("Tab");
    await expect(panel).toBeFocused();
    expect(await panelShadow()).not.toBe(unfocused);
    await editor.getByLabel(settings.widget.fields.title, { exact: true }).fill("Ask the shop");
    await editor.getByLabel(settings.widget.fields.greeting, { exact: true }).fill("Hello from the shop.");
    await editor.getByRole("button", { name: settings.widget.positions.bottomLeft, exact: true }).click();
    await expect(editor.getByText(settings.widget.edit.unsaved, { exact: true })).toBeVisible();
    const looked = page.waitForResponse((response) => response.url().includes("/api/widget-keys?") && response.request().method() === "PATCH");
    await editor.getByRole("button", { name: settings.widget.edit.save, exact: true }).click();
    expect((await looked).ok()).toBe(true);
    await expect(editor).toBeHidden();

    const row = async () => (await database.db.select().from(widgetKeys).where(eq(widgetKeys.businessId, businessId!)))[0];
    expect(await row()).toMatchObject({ label: "Main website", status: "active", allowedOrigins: [hostOrigin], config: expect.objectContaining({ title: "Ask the shop", greeting: "Hello from the shop.", position: "bottom-left" }) });

    // Only the allowed origin gets a session.
    expect(await sessionStatus(request, widgetKey)).toBe(200);
    expect(await sessionStatus(request, widgetKey, "https://untrusted.example.invalid")).toBe(403);

    // The list opens the widget's dialog; a change there saves on Save.
    const table = page.getByRole("table", { name: settings.widget.list.title, exact: true });
    const openWidget = async (tab?: string) => {
      await table.getByRole("button", { name: "Main website", exact: true }).click();
      await expect(editor).toBeVisible();
      if (tab) await editor.getByRole("tab", { name: tab, exact: true }).click();
    };
    const saveWidget = async () => {
      const saved = page.waitForResponse((response) => response.url().includes("/api/widget-keys?") && response.request().method() === "PATCH");
      await editor.getByRole("button", { name: settings.widget.edit.save, exact: true }).click();
      expect((await saved).ok()).toBe(true);
      await expect(editor).toBeHidden();
    };
    await expect(table.getByRole("row").filter({ hasText: "Main website" })).toContainText(hostOrigin);
    // From a tablet's width up the list is a table that fits: nothing scrolls sideways or spills into the next column.
    const viewport = page.viewportSize()!;
    for (const width of [1100, 1280, 1600]) {
      await page.setViewportSize({ width, height: viewport.height });
      await expect.poll(() => spills(table), { message: `at ${width} px` }).toEqual([]);
    }
    await page.setViewportSize(viewport);
    await page.screenshot({ path: testInfo.outputPath("widget-settings-list.png"), fullPage: true });
    await openWidget(settings.widget.edit.tabs.look);
    await editor.getByLabel(settings.widget.fields.title, { exact: true }).fill("Ask us anything");
    await saveWidget();
    await expect.poll(async () => (await row())?.config).toMatchObject({ title: "Ask us anything", greeting: "Hello from the shop." });

    // The open widget is in the address: Back closes its dialog on this page, asking first about unsaved
    // changes, and the address opens it again.
    await openWidget();
    await expect(page).toHaveURL(/\/settings\/widget\?widget=[\w-]+$/);
    const widgetAddress = page.url();
    await page.goBack();
    await expect(editor).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/widget$/);
    await openWidget();
    await editor.getByLabel(settings.widget.fields.name, { exact: true }).fill("Main website 2");
    await page.goBack();
    const discard = page.getByRole("alertdialog", { name: settings.widget.discard.title, exact: true });
    await discard.getByRole("button", { name: settings.widget.discard.keep, exact: true }).click();
    await expect(editor.getByLabel(settings.widget.fields.name, { exact: true })).toHaveValue("Main website 2");
    await expect(page).toHaveURL(widgetAddress);
    await editor.getByRole("button", { name: settings.widget.edit.cancel, exact: true }).click();
    await discard.getByRole("button", { name: settings.widget.discard.confirm, exact: true }).click();
    await expect(editor).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/widget$/);
    await page.goto(widgetAddress);
    await expect(editor).toBeVisible();
    await page.goBack();
    await expect(editor).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/widget$/);
    await expect(table).toBeVisible();

    // The code can be copied again after a reload, and a site using it draws the bubble the dashboard saved.
    await page.reload();
    await openWidget(settings.widget.edit.tabs.install);
    const savedSnippet = (await editor.getByLabel(settings.widget.install.chatCode, { exact: true }).innerText()).trim();
    expect(savedSnippet).toBe(snippet.trim());
    const savedTalkSnippet = (await editor.getByLabel(settings.widget.install.talkCode, { exact: true }).innerText()).trim();
    expect(savedTalkSnippet).toBe(talkSnippet.trim());
    await editor.screenshot({ path: testInfo.outputPath("widget-settings-editor.png") });
    await editor.getByRole("button", { name: settings.widget.edit.cancel, exact: true }).click();
    await expect(editor).toBeHidden();
    snippetSite = await serveSnippetSite({ chat: savedSnippet, talk: savedTalkSnippet });
    const bubbleOnSite = async () => {
      // A fresh context each time, so the browser cache can't hide a change.
      const context = await page.context().browser()!.newContext();
      try {
        const site = await context.newPage();
        await site.goto(`http://127.0.0.1:${snippetSitePort}/`);
        const bubble = site.getByRole("button", { name: "Open chat", exact: true });
        await expect(bubble).toBeVisible();
        return { position: await bubble.getAttribute("data-position"), color: await bubble.evaluate((element) => getComputedStyle(element).backgroundColor) };
      } finally {
        await context.close();
      }
    };
    // The keyed loader carries the saved look, and no language until the widget's settings set one, so the chat
    // follows the visitor's browser. It is cached only briefly; the plain loader keeps its long cache.
    const keyedLoader = await request.get(`/embed.js?key=${encodeURIComponent(widgetKey)}`);
    expect(keyedLoader.headers()["cache-control"]).toBe("public, max-age=60, s-maxage=60");
    expect(await keyedLoader.text()).toContain(`[${JSON.stringify(widgetKey)}]={"color":"#0f766e","position":"bottom-left"};`);
    expect((await request.get("/embed.js")).headers()["cache-control"]).toContain("max-age=600");
    expect(await bubbleOnSite()).toEqual({ position: "bottom-left", color: "rgb(15, 118, 110)" });
    // The Talk button's snippet draws only the button, in the saved corner and colour, and asks for no session until it's pressed.
    const talkContext = await page.context().browser()!.newContext();
    try {
      const site = await talkContext.newPage();
      const sessions: string[] = [];
      site.on("request", (sent) => { if (new URL(sent.url()).pathname === "/api/widget/session") sessions.push(sent.url()); });
      await site.goto(`http://127.0.0.1:${snippetSitePort}/talk`);
      const talk = site.frameLocator("iframe.lobby-talk-frame").getByRole("button", { name: widgetCopy.talk.button, exact: true });
      await expect(talk).toBeVisible();
      expect(await talk.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(15, 118, 110)");
      await expect(site.locator(".lobby-talk-holder")).toHaveAttribute("data-position", "bottom-left");
      await expect(site.getByRole("button", { name: "Open chat", exact: true })).toHaveCount(0);
      expect(sessions).toEqual([]);
    } finally {
      await talkContext.close();
    }
    // A colour code typed, the middle of the page and French, saved together.
    await openWidget(settings.widget.edit.tabs.look);
    await editor.getByLabel(settings.widget.fields.color, { exact: true }).fill("#112233");
    await editor.getByRole("button", { name: settings.widget.positions.bottomCenter, exact: true }).click();
    const language = editor.getByLabel(settings.widget.fields.localeOverride, { exact: true });
    await language.selectOption("fr");
    await saveWidget();
    expect(await bubbleOnSite()).toEqual({ position: "bottom-center", color: "rgb(17, 34, 51)" });
    // A language the settings set reaches the loader, which opens the chat in it, and "Visitor's language" takes it
    // out again, so the chat below follows the browser.
    const keyedAppearance = async () => (await request.get(`/embed.js?key=${encodeURIComponent(widgetKey)}`)).text();
    expect(await keyedAppearance()).toContain(`[${JSON.stringify(widgetKey)}]={"color":"#112233","position":"bottom-center","locale":"fr"};`);
    await openWidget(settings.widget.edit.tabs.look);
    await language.selectOption({ label: settings.widget.locales.visitor });
    await saveWidget();
    expect(await keyedAppearance()).toContain(`[${JSON.stringify(widgetKey)}]={"color":"#112233","position":"bottom-center"};`);

    // Pausing from the row's menu stops new sessions and resuming brings them back.
    const widgetRow = table.getByRole("row").filter({ hasText: "Main website" });
    const rowAction = async (name: string) => {
      await widgetRow.getByRole("button", { name: settings.widget.list.moreOptions.replace("{{name}}", "Main website"), exact: true }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
    };
    await rowAction(settings.widget.actions.pause);
    await expect(widgetRow.getByText(settings.widget.status.disabled, { exact: true })).toBeVisible();
    expect(await sessionStatus(request, widgetKey)).not.toBe(200);
    await rowAction(settings.widget.actions.resume);
    await expect(widgetRow.getByText(settings.widget.status.active, { exact: true })).toBeVisible();
    expect(await sessionStatus(request, widgetKey)).toBe(200);

    // With the local AI endpoint, a visitor chats on the host site and the owner reads it in Messages.
    if (process.env.WIDGET_E2E === "1") {
      provider = await startWidgetProvider();
      const host = await page.context().newPage();
      await host.goto(`${hostOrigin}/widget-host?key=${encodeURIComponent(widgetKey)}`);
      await host.getByRole("button", { name: "Open chat", exact: true }).click();
      const frame = host.frameLocator('iframe[title="Chat with us"]');
      await expect(frame.getByText("Ask us anything", { exact: true })).toBeVisible();
      const composer = frame.getByRole("textbox", { name: widgetCopy.chat.composerPlaceholder, exact: true });
      await expect(composer).toBeEnabled();
      await composer.fill("What are your opening hours?");
      await composer.press("Enter");
      await expect(frame.getByText("We are open weekdays.", { exact: true })).toBeVisible();
      await host.close();
      await expect.poll(async () => (await database.db.select().from(conversations).where(and(eq(conversations.businessId, businessId!), eq(conversations.channel, "web_chat")))).length).toBe(1);

      await sidebar.getByRole("link", { name: messagesCopy.page.title, exact: true }).click();
      await expect(page).toHaveURL(/\/messages$/);
      await page.getByRole("button", { name: messagesCopy.page.filterWeb, exact: true }).click();
      await expect(page.getByText("We are open weekdays.").first()).toBeVisible();
      await page.goto("/settings/widget");
    }

    // Revoking asks first, is final, and takes the widget off the list.
    await rowAction(settings.widget.actions.revoke);
    const confirm = page.getByRole("alertdialog", { name: settings.widget.revoke.title.replace("{{name}}", "Main website"), exact: true });
    await confirm.getByRole("button", { name: settings.widget.revoke.confirm, exact: true }).click();
    await expect(widgetRow).toHaveCount(0);
    await expect(page.getByRole("button", { name: settings.widget.list.showRevoked.replace("{{number}}", "1"), exact: true })).toBeVisible();
    expect((await row())?.status).toBe("revoked");
    expect(await sessionStatus(request, widgetKey)).not.toBe(200);
  } finally {
    if (provider) await new Promise<void>((resolve, reject) => provider!.server.close((error) => error ? reject(error) : resolve()));
    if (snippetSite) await new Promise<void>((resolve) => snippetSite!.close(() => resolve()));
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});
