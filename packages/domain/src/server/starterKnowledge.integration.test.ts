import { randomUUID } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { agentRules, auditLogs, businesses, businessHours, businessMemberships, businessPublicProfiles, createDatabaseClient, knowledgeChunks, knowledgeDocuments, knowledgeSnippets, outboxMessages, phoneNumbers, productEvents, services, starterKnowledgeItems, starterKnowledgeLoads, storageObjects, users, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { resolveStarterTemplate } from "@lobbystack/starter-knowledge";

import { loadSetupGuideInTransaction } from "./activation";
import { loadBusinessHoursInput } from "./businessHours";
import { loadBusinessSummaryInput } from "./businessSummary";
import { updateService } from "./catalog";
import { deleteKnowledgeSnippet, updateKnowledgeSnippet } from "./knowledge";
import { reorderAgentRules, updateAgentRule } from "./rules";
import { submitOnboardingAttribution } from "./onboarding";
import { submitOnboardingIndustry } from "./onboardingIndustry";
import { PublicApiError } from "./publicApi/errors";
import { applyStarterKnowledgeForApi, getStarterKnowledgeForApi, listStarterIndustriesForApi, removeStarterKnowledgeForApi, upgradeStarterKnowledgeForApi } from "./publicApi/starterKnowledgeApi";
import { applyStarterKnowledge, getStarterKnowledge, markStarterKnowledgeReviewed, planStarterKnowledgeUpgradeInTransaction, removeStarterKnowledge, scheduleStarterKnowledgeUpgradeInTransaction, STARTER_LOAD_STALLED_MS, starterHashes, upgradeStarterKnowledgeInTransaction } from "./starterKnowledge";
import { loadStarterKnowledge, refreshStarterFacts, runStarterKnowledgeUpgrade } from "./starterKnowledgeLoader";
import type { BinaryStorageProvider } from "./storage";
import { updateBusiness } from "./tenancy";
import { loadBusinessPlanLimits } from "./usage";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Starter knowledge integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  try {
    await client!.db.transaction(async (tx) => {
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

/** Storage that keeps what the loader writes, as the worker's S3 or local storage would. */
function memoryStorage() {
  const objects = new Map<string, Uint8Array>();
  const storage: BinaryStorageProvider = {
    putObject: async ({ key, body }) => { objects.set(key, body); },
    createUpload: async () => ({ url: "https://storage.invalid/upload" }),
    headObject: async () => null,
    deleteObject: async ({ key }) => { objects.delete(key); },
    createDownloadUrl: async () => "https://storage.invalid/download",
  };
  return { objects, storage };
}

const strata = resolveStarterTemplate("strata_management", "en")!;
const itemCount = (resolved: NonNullable<ReturnType<typeof resolveStarterTemplate>>) => resolved.template.files.length + resolved.template.entries.length + resolved.template.rules.length + resolved.template.services.length;

/**
 * A business with a call number, weekday hours, a published page with a
 * public email and city, an owner and a rule of its own. The dashboard's calls run as the app role and
 * the worker's as the worker role, as they do deployed.
 */
async function seed(tx: DatabaseTransaction) {
  const businessId = randomUUID();
  const ownerId = randomUUID();
  const digits = String(1000 + Math.floor(Math.random() * 9000));
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Harbour Strata", timezone: "America/Vancouver", businessType: "test", telemetryEnabled: false, websiteUrl: "https://harbour.example" });
  await tx.insert(users).values({ id: ownerId, email: `${ownerId}@example.invalid`, normalizedEmail: `${ownerId}@example.invalid` });
  await tx.insert(businessMemberships).values({ businessId, userId: ownerId, role: "business_owner" });
  await tx.insert(phoneNumbers).values({ businessId, e164: `+1604555${digits}`, status: "active", voiceEnabled: true });
  await tx.insert(businessHours).values([1, 2, 3, 4, 5].map((dayOfWeek) => ({ businessId, dayOfWeek, openMinutes: 9 * 60, closeMinutes: 17 * 60 })));
  await tx.insert(businessPublicProfiles).values({ businessId, published: true, publicEmail: "office@harbour.example", city: "Vancouver" });
  const [ownRule] = await tx.insert(agentRules).values({ businessId, title: "Our own rule", content: "Always offer the newsletter.", sortOrder: 0 }).returning({ id: agentRules.id });
  await tx.execute(sql`set local role lobbystack_app`);
  const db = tx as unknown as Database;
  const asWorker = async <T>(run: () => Promise<T>) => {
    await tx.execute(sql`set local role lobbystack_worker`);
    try { return await run(); } finally { await tx.execute(sql`set local role lobbystack_app`); }
  };
  const asMigrator = async <T>(run: () => Promise<T>) => {
    await tx.execute(sql`reset role`);
    try { return await run(); } finally { await tx.execute(sql`set local role lobbystack_app`); }
  };
  const { objects, storage } = memoryStorage();
  const apply = (industry: string) => applyStarterKnowledge({ db }, { userId: ownerId, businessId, industry, origin: "knowledge_page" });
  const load = (loadId: string) => asWorker(() => loadStarterKnowledge({ db }, { businessId, loadId }, storage));
  /** The row a starter item of the live load points to, by its template key. */
  const target = async (key: string) => (await asMigrator(() => tx.select().from(starterKnowledgeItems).innerJoin(starterKnowledgeLoads, eq(starterKnowledgeLoads.id, starterKnowledgeItems.loadId)).where(and(eq(starterKnowledgeItems.businessId, businessId), eq(starterKnowledgeItems.itemKey, key)))))[0]?.starter_knowledge_items;
  const snippet = async (id: string) => (await asMigrator(() => tx.select().from(knowledgeSnippets).where(eq(knowledgeSnippets.id, id))))[0];
  const inTransaction = <T>(run: (inner: DatabaseTransaction) => Promise<T>) => asWorker(() => withBusinessTransaction(db, { businessId, actorType: "worker" }, run));
  return { db, businessId, ownerId, phone: `+1 604-555-${digits}`, ownRuleId: ownRule!.id, objects, apply, load, target, snippet, asWorker, asMigrator, inTransaction };
}

describe.skipIf(!client)("industry starter knowledge", () => {
  it("writes a template through the upload, FAQ, rule and service paths, and records each item", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, phone, ownRuleId, objects, apply, load, target, snippet, asMigrator, db, ownerId } = await seed(tx);
      const applied = await apply("strata_management");
      expect(applied).toMatchObject({ industry: "strata_management", load: { industry: "strata_management", version: strata.version, locale: "en", status: "queued", items: [] } });
      const loadId = applied.load!.id;
      await asMigrator(async () => {
        expect((await tx.select({ industry: businesses.industry }).from(businesses).where(eq(businesses.id, businessId)))[0]?.industry).toBe("strata_management");
        expect((await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "knowledge.loadStarter")))).map((row) => row.payload)).toEqual([{ loadId }]);
      });

      expect(await load(loadId)).toEqual({ status: "loaded", written: itemCount(strata), kept: 0, deleted: 0, failed: 0 });

      await asMigrator(async () => {
        // Each guide is an uploaded Markdown file, waiting for the extraction any upload gets.
        const documents = await tx.select().from(knowledgeDocuments).where(eq(knowledgeDocuments.businessId, businessId)).orderBy(asc(knowledgeDocuments.title));
        expect(documents.map((document) => document.title)).toEqual(strata.template.files.map((file) => file.title).sort());
        for (const document of documents) expect(document).toMatchObject({ sourceType: "upload", status: "pending", mimeType: "text/markdown", tags: ["starter"], active: true, audience: "everyone" });
        const extractions = await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "knowledge.extractDocument")));
        expect(extractions.map((row) => row.payload.documentId).sort()).toEqual(documents.map((document) => document.id).sort());
        const stored = await tx.select().from(storageObjects).where(eq(storageObjects.businessId, businessId));
        expect(stored).toHaveLength(strata.template.files.length);
        for (const object of stored) {
          expect(object).toMatchObject({ purpose: "knowledge", status: "ready", contentType: "text/markdown" });
          const file = strata.template.files.find((candidate) => candidate.path.endsWith(object.fileName))!;
          expect(new TextDecoder().decode(objects.get(object.objectKey))).toBe(file.content);
        }
        // Suggested services start switched off.
        const suggested = await tx.select().from(services).where(eq(services.businessId, businessId));
        expect(suggested.map((service) => [service.slug, service.active])).toEqual(expect.arrayContaining(strata.template.services.map((service) => [service.slug, false])));
        // The safety rule comes first, ahead of the business's own.
        const rules = await tx.select().from(agentRules).where(eq(agentRules.businessId, businessId)).orderBy(asc(agentRules.sortOrder));
        expect(rules[0]?.title).toBe("Someone may be in danger");
        expect(rules.at(-1)?.id).toBe(ownRuleId);
      });

      // The managed answers carry the business's own facts.
      const contact = await snippet((await target("faq:contact"))!.targetId);
      expect(contact).toMatchObject({ title: "How can I reach Harbour Strata?", tags: ["faq", "starter"], active: true });
      expect(contact!.content).toContain(`You can call Harbour Strata at ${phone}.`);
      expect(contact!.content).toContain("The email address is office@harbour.example.");
      const hours = await snippet((await target("faq:hours"))!.targetId);
      expect(hours!.content).toContain("Monday to Friday, 9:00 AM to 5:00 PM. Closed Saturday and Sunday.");
      expect((await snippet((await target("faq:location"))!.targetId))!.content).toContain("Harbour Strata is based in Vancouver.");
      expect((await snippet((await target("faq:about"))!.targetId))!.content).toContain("Harbour Strata is a strata management company.");

      const view = await getStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(view.load).toMatchObject({ status: "loaded", reviewedAt: null, latestVersion: strata.version, outcome: { written: itemCount(strata), kept: 0, deleted: 0, ownerKept: [] } });
      expect(view.load!.items).toHaveLength(itemCount(strata));
      expect(view.load!.items.every((item) => !item.changed)).toBe(true);
      expect((await markStarterKnowledgeReviewed({ db }, { userId: ownerId, businessId })).load?.reviewedAt).toBeInstanceOf(Date);

      // Asking again for what is there changes nothing, and the job finds nothing left to do.
      expect((await apply("strata_management")).load?.id).toBe(loadId);
      expect(await load(loadId)).toMatchObject({ status: "skipped" });
    });
  });

  it("starts again where a load stopped, and writes nothing twice", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, apply, load, asMigrator } = await seed(tx);
      const loadId = (await apply("strata_management")).load!.id;
      await load(loadId);
      // As if the worker died before finishing: the load is still loading.
      await asMigrator(() => tx.update(starterKnowledgeLoads).set({ status: "loading" }).where(eq(starterKnowledgeLoads.id, loadId)));
      expect(await load(loadId)).toEqual({ status: "loaded", written: 0, kept: itemCount(strata), deleted: 0, failed: 0 });
      await asMigrator(async () => {
        expect(await tx.select({ id: knowledgeDocuments.id }).from(knowledgeDocuments).where(eq(knowledgeDocuments.businessId, businessId))).toHaveLength(strata.template.files.length);
        expect(await tx.select({ id: knowledgeSnippets.id }).from(knowledgeSnippets).where(eq(knowledgeSnippets.businessId, businessId))).toHaveLength(strata.template.entries.length);
      });
    });
  });

  it("rewrites what an earlier attempt wrote from a template a release has changed since, and leaves what the owner changed", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, snippet, asMigrator } = await seed(tx);
      const loadId = (await apply("strata_management")).load!.id;
      await load(loadId);
      const fees = strata.template.entries.find((entry) => entry.key === "faq:pay-fees")!;
      const noise = strata.template.entries.find((entry) => entry.key === "faq:noise-complaint")!;
      const guide = strata.template.files[0]!;
      const feesId = (await target(fees.key))!.targetId;
      const noiseId = (await target(noise.key))!.targetId;
      const guideId = (await target(guide.key))!.targetId;
      // As if the worker had stopped after writing these from the template before a release changed it: each row
      // holds the older text, recorded with its SHA-256, and the load is still loading.
      await asMigrator(async () => {
        for (const [entry, id] of [[fees, feesId], [noise, noiseId]] as const) {
          await tx.update(knowledgeSnippets).set({ content: "The older answer." }).where(eq(knowledgeSnippets.id, id));
          await tx.update(starterKnowledgeItems).set({ contentSha256: starterHashes.snippet(entry.title, "The older answer.", entry.priority) }).where(eq(starterKnowledgeItems.targetId, id));
        }
        await tx.update(starterKnowledgeItems).set({ contentSha256: starterHashes.document(guide.title, "The older guide.") }).where(eq(starterKnowledgeItems.targetId, guideId));
        await tx.update(starterKnowledgeLoads).set({ status: "loading" }).where(eq(starterKnowledgeLoads.id, loadId));
      });
      // The owner made one of the two answers theirs in the meantime.
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: noiseId, content: "Tell the caretaker." });

      expect(await load(loadId)).toEqual({ status: "loaded", written: 2, kept: itemCount(strata) - 2, deleted: 0, failed: 0 });
      // The answer is the template's again, in its row; the guide is a new document in place of the older one.
      expect((await snippet(feesId))!.content).toBe(fees.content.trim());
      expect((await target(fees.key))).toMatchObject({ targetId: feesId, contentSha256: starterHashes.snippet(fees.title, fees.content, fees.priority) });
      expect((await snippet(noiseId))!.content).toBe("Tell the caretaker.");
      const rewritten = (await target(guide.key))!;
      expect(rewritten.targetId).not.toBe(guideId);
      expect(rewritten.contentSha256).toBe(starterHashes.document(guide.title, guide.content));
      await asMigrator(async () => {
        expect(await tx.select({ id: knowledgeDocuments.id }).from(knowledgeDocuments).where(eq(knowledgeDocuments.id, guideId))).toEqual([]);
        expect(await tx.select({ id: knowledgeDocuments.id }).from(knowledgeDocuments).where(eq(knowledgeDocuments.businessId, businessId))).toHaveLength(strata.template.files.length);
      });
      const view = await getStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(view.load!.items.filter((item) => item.changed).map((item) => item.key)).toEqual([noise.key]);
    });
  });

  it("tries a load again once nothing has happened to it for ten minutes, as when its job was lost", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, asMigrator } = await seed(tx);
      const queuedJobs = async () => asMigrator(async () => (await tx.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "knowledge.loadStarter")))).length);
      const loadId = (await apply("strata_management")).load!.id;
      // A load just queued is left to the worker: the same request again changes nothing.
      expect((await apply("strata_management")).load).toMatchObject({ id: loadId, status: "queued", stalled: false });
      expect(await queuedJobs()).toBe(1);

      // Its job never ran, or the worker died on it: the load is as it was, long after.
      await asMigrator(() => tx.update(starterKnowledgeLoads).set({ status: "loading", updatedAt: new Date(Date.now() - STARTER_LOAD_STALLED_MS - 1000) }).where(eq(starterKnowledgeLoads.id, loadId)));
      expect((await getStarterKnowledge({ db }, { userId: ownerId, businessId })).load).toMatchObject({ id: loadId, status: "loading", stalled: true });
      expect((await apply("strata_management")).load).toMatchObject({ id: loadId, status: "queued", stalled: false });
      expect(await queuedJobs()).toBe(2);
      expect(await load(loadId)).toMatchObject({ status: "loaded", written: itemCount(strata) });
    });
  });

  it("gives callers the public page's email and city only while the page is published", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, apply, load, target, snippet, asMigrator, asWorker } = await seed(tx);
      await load((await apply("strata_management")).load!.id);
      const contactId = (await target("faq:contact"))!.targetId;
      const locationId = (await target("faq:location"))!.targetId;
      expect((await snippet(contactId))!.content).toContain("office@harbour.example");
      expect((await snippet(locationId))!.content).toContain("Vancouver");

      // What is typed into a page that isn't published is a draft.
      await asMigrator(() => tx.update(businessPublicProfiles).set({ published: false }).where(eq(businessPublicProfiles.businessId, businessId)));
      expect(await asWorker(() => refreshStarterFacts({ db }, { businessId }))).toBe(2);
      expect((await snippet(contactId))!.content).not.toContain("office@harbour.example");
      expect((await snippet(contactId))!.content).toContain("harbour.example");
      expect((await snippet(locationId))!.content).not.toContain("Vancouver");
    });
  });

  it("rewrites the untouched managed answers when a fact changes, and leaves the owner's", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, snippet, asMigrator, asWorker } = await seed(tx);
      await load((await apply("strata_management")).load!.id);
      const hoursId = (await target("faq:hours"))!.targetId;
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: hoursId, content: "Call the office any weekday." });
      await updateBusiness({ db }, { userId: ownerId, businessId, name: "Harbour & Main Strata" });
      await asMigrator(async () => {
        const queued = await tx.select({ availableAt: outboxMessages.availableAt }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "knowledge.refreshStarterFacts")));
        expect(queued).toHaveLength(1);
        // It waits for the end of the minute, so changes made together share it.
        expect(queued[0]!.availableAt.getTime()).toBeGreaterThan(Date.now());
      });

      expect(await asWorker(() => refreshStarterFacts({ db }, { businessId }))).toBe(3);
      expect((await snippet((await target("faq:contact"))!.targetId))!.title).toBe("How can I reach Harbour & Main Strata?");
      expect((await snippet(hoursId))!.content).toBe("Call the office any weekday.");
      expect(await asWorker(() => refreshStarterFacts({ db }, { businessId }))).toBe(0);
      const view = await getStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(view.load!.items.filter((item) => item.changed).map((item) => item.key)).toEqual(["faq:hours"]);

      // What a load wrote before the worker gave up on it follows the facts too, while it waits for a retry.
      await asMigrator(() => tx.update(starterKnowledgeLoads).set({ status: "failed" }).where(eq(starterKnowledgeLoads.businessId, businessId)));
      await updateBusiness({ db }, { userId: ownerId, businessId, name: "Main Street Strata" });
      expect(await asWorker(() => refreshStarterFacts({ db }, { businessId }))).toBe(3);
      expect((await snippet((await target("faq:contact"))!.targetId))!.title).toBe("How can I reach Main Street Strata?");
    });
  });

  it("moves to another industry: updates what the two share, deletes what's untouched, and keeps the owner's changes", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, snippet, asMigrator } = await seed(tx);
      const first = (await apply("strata_management")).load!.id;
      await load(first);
      const contactId = (await target("faq:contact"))!.targetId;
      const aboutId = (await target("faq:about"))!.targetId;
      const dangerId = (await target("rule:danger"))!.targetId;
      const feesId = (await target("faq:pay-fees"))!.targetId;
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: feesId, content: "Pay at the office on Main Street." });
      await deleteKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: (await target("faq:noise-complaint"))!.targetId });

      const second = (await apply("other")).load!.id;
      expect(second).not.toBe(first);
      const other = resolveStarterTemplate("other", "en")!;
      const result = await load(second);
      expect(result.status).toBe("loaded");

      // What every industry shares keeps its row: unchanged, or rewritten in place.
      expect((await target("faq:contact"))?.targetId).toBe(contactId);
      expect((await target("rule:danger"))?.targetId).toBe(dangerId);
      expect((await target("faq:about"))?.targetId).toBe(aboutId);
      expect((await snippet(aboutId))!.content).toContain("Harbour Strata is a local business.");
      const feesTitle = (await snippet(feesId))!.title;
      await asMigrator(async () => {
        const [replaced] = await tx.select().from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.id, first));
        expect(replaced?.status).toBe("replaced");
        const [loaded] = await tx.select().from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.id, second));
        expect(loaded?.outcome.ownerKept).toEqual([feesTitle]);
        // Strata's guides, rules and services are gone; the owner's changed answer stays, theirs now.
        const titles = (await tx.select({ title: knowledgeDocuments.title }).from(knowledgeDocuments).where(eq(knowledgeDocuments.businessId, businessId))).map((row) => row.title).sort();
        expect(titles).toEqual(other.template.files.map((file) => file.title).sort());
        expect((await tx.select({ slug: services.slug, deletedAt: services.deletedAt }).from(services).where(eq(services.businessId, businessId))).filter((row) => !row.deletedAt).map((row) => row.slug).sort()).toEqual(other.template.services.map((service) => service.slug).sort());
        expect(await tx.select({ id: starterKnowledgeItems.id }).from(starterKnowledgeItems).where(eq(starterKnowledgeItems.targetId, feesId))).toEqual([]);
        expect(await tx.select({ id: starterKnowledgeItems.id }).from(starterKnowledgeItems).where(and(eq(starterKnowledgeItems.businessId, businessId), eq(starterKnowledgeItems.loadId, first)))).toEqual([]);
      });
      expect((await snippet(feesId))!.content).toBe("Pay at the office on Main Street.");
    });
  });

  it("keeps an answer the owner changed or deleted as theirs through every later load, and never adds it again", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, snippet, asMigrator } = await seed(tx);
      await load((await apply("strata_management")).load!.id);
      // Every industry shares the contact and location answers.
      const contactId = (await target("faq:contact"))!.targetId;
      const locationId = (await target("faq:location"))!.targetId;
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: contactId, content: "Call the front desk." });
      await deleteKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: locationId });

      // To another industry and back: the second load after the change used to add both again.
      const other = (await apply("other")).load!.id;
      await load(other);
      const back = (await apply("strata_management")).load!.id;
      expect(await load(back)).toMatchObject({ status: "loaded", failed: 0 });

      expect((await snippet(contactId))!.content).toBe("Call the front desk.");
      await asMigrator(async () => {
        const answers = await tx.select({ id: knowledgeSnippets.id, title: knowledgeSnippets.title }).from(knowledgeSnippets).where(eq(knowledgeSnippets.businessId, businessId));
        expect(answers.filter((answer) => answer.title === "How can I reach Harbour Strata?").map((answer) => answer.id)).toEqual([contactId]);
        expect(answers.filter((answer) => answer.title.startsWith("Where is Harbour Strata"))).toEqual([]);
        // Each stays recorded once, with the live load, so it still reads as the owner's.
        const records = await tx.select({ itemKey: starterKnowledgeItems.itemKey, loadId: starterKnowledgeItems.loadId, targetId: starterKnowledgeItems.targetId }).from(starterKnowledgeItems).where(and(eq(starterKnowledgeItems.businessId, businessId), sql`${starterKnowledgeItems.itemKey} in ('faq:contact', 'faq:location')`)).orderBy(asc(starterKnowledgeItems.itemKey));
        expect(records).toEqual([{ itemKey: "faq:contact", loadId: back, targetId: contactId }, { itemKey: "faq:location", loadId: back, targetId: locationId }]);
      });
      const view = await getStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(view.load!.items.find((item) => item.key === "faq:contact")).toMatchObject({ changed: true });
      expect(view.load!.items.some((item) => item.key === "faq:location")).toBe(false);
      // The load names the changed answer it took over and left alone, as an upgrade's plan does.
      expect(view.load!.outcome.ownerKept).toEqual(["How can I reach Harbour Strata?"]);
    });
  });

  it("puts each starter rule in its template place as it's added, and a load started again leaves the order the owner gave", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, ownRuleId, apply, load, target, asMigrator } = await seed(tx);
      const loadId = (await apply("strata_management")).load!.id;
      await load(loadId);
      const order = async () => asMigrator(async () => (await tx.select({ id: agentRules.id }).from(agentRules).where(eq(agentRules.businessId, businessId)).orderBy(asc(agentRules.sortOrder))).map((rule) => rule.id));
      const ruleIds = await Promise.all(strata.template.rules.map(async (rule) => (await target(rule.key))!.targetId));
      expect(await order()).toEqual([...ruleIds, ownRuleId]);

      // The owner puts their own rule first; then the load starts again, as after a crash, one rule short.
      await reorderAgentRules({ db }, { userId: ownerId, businessId, ruleIds: [ownRuleId, ...ruleIds] });
      const [first, second, third] = ruleIds;
      await asMigrator(async () => {
        await tx.delete(starterKnowledgeItems).where(and(eq(starterKnowledgeItems.businessId, businessId), eq(starterKnowledgeItems.targetId, second!)));
        await tx.delete(agentRules).where(eq(agentRules.id, second!));
        await tx.update(starterKnowledgeLoads).set({ status: "loading" }).where(eq(starterKnowledgeLoads.id, loadId));
      });
      expect(await load(loadId)).toMatchObject({ status: "loaded", written: 1 });
      const again = (await target(strata.template.rules[1]!.key))!.targetId;
      // The rule added again goes after the one before it in the template; nothing else moves.
      expect(await order()).toEqual([ownRuleId, first, again, third]);
    });
  });

  it("removes what's untouched, keeps what the owner took on, and stops a load that hasn't finished", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, asMigrator } = await seed(tx);
      const loadId = (await apply("strata_management")).load!.id;
      await load(loadId);
      const meetingId = (await target("service:manager-meeting"))!.targetId;
      await updateService({ db }, { userId: ownerId, businessId, serviceId: meetingId, active: true });

      const meeting = strata.template.services.find((service) => service.key === "service:manager-meeting")!;
      // With the business's product analytics on, the removal is counted for the rollout's measures.
      await asMigrator(() => tx.update(businesses).set({ telemetryEnabled: true }).where(eq(businesses.id, businessId)));
      expect(await removeStarterKnowledge({ db }, { userId: ownerId, businessId })).toEqual({ deleted: itemCount(strata) - 1, ownerKept: [meeting.name] });
      await asMigrator(async () => {
        expect((await tx.select({ properties: productEvents.properties }).from(productEvents).where(and(eq(productEvents.businessId, businessId), eq(productEvents.name, "knowledge.starter_removed")))).map((row) => row.properties)).toEqual([
          expect.objectContaining({ industry: "strata_management", version: strata.version, status: "loaded", deleted: itemCount(strata) - 1, ownerKept: 1 }),
        ]);
        expect((await tx.select({ industry: businesses.industry }).from(businesses).where(eq(businesses.id, businessId)))[0]?.industry).toBe("strata_management");
        expect((await tx.select({ status: starterKnowledgeLoads.status }).from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.id, loadId)))[0]?.status).toBe("removed");
        expect(await tx.select({ id: starterKnowledgeItems.id }).from(starterKnowledgeItems).where(eq(starterKnowledgeItems.businessId, businessId))).toEqual([]);
        expect(await tx.select({ id: knowledgeDocuments.id }).from(knowledgeDocuments).where(eq(knowledgeDocuments.businessId, businessId))).toEqual([]);
        expect(await tx.select({ id: knowledgeSnippets.id }).from(knowledgeSnippets).where(eq(knowledgeSnippets.businessId, businessId))).toEqual([]);
        expect((await tx.select({ title: agentRules.title }).from(agentRules).where(eq(agentRules.businessId, businessId))).map((rule) => rule.title)).toEqual(["Our own rule"]);
        expect((await tx.select({ id: services.id }).from(services).where(and(eq(services.businessId, businessId), sql`${services.deletedAt} is null`))).map((row) => row.id)).toEqual([meetingId]);
      });
      expect((await getStarterKnowledge({ db }, { userId: ownerId, businessId }))).toEqual({ industry: "strata_management", load: null });

      // A load removed before the worker reached it writes nothing.
      const again = (await apply("strata_management")).load!.id;
      await removeStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(await load(again)).toMatchObject({ status: "skipped", written: 0 });
    });
  });

  it("adds the industry again after a removal without a second copy of the answer and the rule the owner kept", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, asMigrator } = await seed(tx);
      await load((await apply("strata_management")).load!.id);
      const contactId = (await target("faq:contact"))!.targetId;
      const dangerId = (await target("rule:danger"))!.targetId;
      const locationId = (await target("faq:location"))!.targetId;
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: contactId, content: "Call the front desk." });
      await updateAgentRule({ db }, { userId: ownerId, businessId, ruleId: dangerId, content: "Tell the caller to call 911, then page the building manager." });
      // One the owner deleted, and one they switched off, which the receptionist doesn't read.
      await deleteKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: locationId });
      const hoursId = (await target("faq:hours"))!.targetId;
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: hoursId, active: false });
      const kept = await removeStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(kept.ownerKept.sort()).toEqual(["How can I reach Harbour Strata?", "Someone may be in danger", "When is Harbour Strata open?"]);

      const again = (await apply("strata_management")).load!.id;
      expect(await load(again)).toEqual({ status: "loaded", written: itemCount(strata) - 2, kept: 0, deleted: 0, failed: 0 });
      const view = await getStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(view.load!.outcome.skipped).toEqual([{ key: "rule:danger", reason: "rule_exists" }, { key: "faq:contact", reason: "entry_exists" }]);
      await asMigrator(async () => {
        const answers = await tx.select({ id: knowledgeSnippets.id, title: knowledgeSnippets.title, active: knowledgeSnippets.active }).from(knowledgeSnippets).where(eq(knowledgeSnippets.businessId, businessId));
        // The owner's answer is the only one to its question; the deleted one is back, as adding again asks.
        expect(answers.filter((answer) => answer.title === "How can I reach Harbour Strata?").map((answer) => answer.id)).toEqual([contactId]);
        expect(answers.filter((answer) => answer.title.startsWith("Where is Harbour Strata"))).toHaveLength(1);
        // The one switched off stays off beside the new one, which callers get.
        expect(answers.filter((answer) => answer.title === "When is Harbour Strata open?").map((answer) => answer.active).sort()).toEqual([false, true]);
        const rules = await tx.select({ id: agentRules.id, title: agentRules.title }).from(agentRules).where(eq(agentRules.businessId, businessId));
        expect(rules.filter((rule) => rule.title === "Someone may be in danger").map((rule) => rule.id)).toEqual([dangerId]);
      });
    });
  });

  it("keeps the earlier guides when their replacements don't fit the plan's storage, and replaces them on the next try", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, asMigrator, inTransaction } = await seed(tx);
      const first = (await apply("strata_management")).load!.id;
      await load(first);
      const guideKeys = strata.template.files.map((file) => file.key);
      const english = await Promise.all(guideKeys.map(async (key) => (await target(key))!.targetId));
      // The business's own text then fills the plan, and its calls move to French, whose guides replace the English ones.
      const limit = (await inTransaction((inner) => loadBusinessPlanLimits(inner, businessId))).limits.knowledgeStorageBytes;
      const ownId = await asMigrator(async () => {
        const [own] = await tx.insert(knowledgeDocuments).values({ businessId, sourceType: "upload", title: "Our handbook", status: "indexed" }).returning({ id: knowledgeDocuments.id });
        await tx.insert(knowledgeChunks).values({ businessId, documentId: own!.id, sequence: 0, content: "x".repeat(limit!), contentHash: "a".repeat(64) });
        await tx.update(businesses).set({ defaultLocale: "fr" }).where(eq(businesses.id, businessId));
        return own!.id;
      });
      const french = (await apply("strata_management")).load!.id;
      expect(french).not.toBe(first);
      expect(await load(french)).toMatchObject({ status: "partial", failed: guideKeys.length, deleted: 0 });

      // Callers still get the English guides, which the French load now holds for its next try.
      const starterGuides = async () => asMigrator(async () => (await tx.select({ id: knowledgeDocuments.id }).from(knowledgeDocuments).where(and(eq(knowledgeDocuments.businessId, businessId), sql`${knowledgeDocuments.id} <> ${ownId}`))).map((row) => row.id).sort());
      expect(await starterGuides()).toEqual([...english].sort());
      const partial = await getStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(partial.load!.outcome.failed).toEqual(guideKeys.map((key) => ({ key, reason: "knowledge_storage_full" })));
      expect(partial.load!.items.filter((item) => item.kind === "document").map((item) => ({ key: item.key, id: item.targetId, changed: item.changed })).sort((a, b) => a.key.localeCompare(b.key))).toEqual(guideKeys.map((key, index) => ({ key, id: english[index], changed: false })).sort((a, b) => a.key.localeCompare(b.key)));

      // With room made, the same request writes the French guides in their place.
      await asMigrator(() => tx.delete(knowledgeDocuments).where(eq(knowledgeDocuments.id, ownId)));
      expect((await apply("strata_management")).load).toMatchObject({ id: french, status: "queued" });
      expect(await load(french)).toMatchObject({ status: "loaded", written: guideKeys.length, failed: 0 });
      const frenchTemplate = resolveStarterTemplate("strata_management", "fr")!;
      await asMigrator(async () => {
        const guides = await tx.select({ id: knowledgeDocuments.id, title: knowledgeDocuments.title }).from(knowledgeDocuments).where(eq(knowledgeDocuments.businessId, businessId));
        expect(guides.map((guide) => guide.title).sort()).toEqual(frenchTemplate.template.files.map((file) => file.title).sort());
        expect(guides.some((guide) => english.includes(guide.id))).toBe(false);
      });
    });
  });

  it("is partial past the plan's knowledge storage, and a retry adds the rest", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, asMigrator, inTransaction } = await seed(tx);
      // With the business's product analytics on, each run of the load is counted for the rollout's measures.
      await asMigrator(() => tx.update(businesses).set({ telemetryEnabled: true }).where(eq(businesses.id, businessId)));
      const limit = (await inTransaction((inner) => loadBusinessPlanLimits(inner, businessId))).limits.knowledgeStorageBytes;
      expect(limit).toBeGreaterThan(0);
      // The business's own text already fills the plan.
      const ownId = await asMigrator(async () => {
        const [own] = await tx.insert(knowledgeDocuments).values({ businessId, sourceType: "upload", title: "Our handbook", status: "indexed" }).returning({ id: knowledgeDocuments.id });
        await tx.insert(knowledgeChunks).values({ businessId, documentId: own!.id, sequence: 0, content: "x".repeat(limit!), contentHash: "a".repeat(64) });
        return own!.id;
      });
      const loadId = (await apply("strata_management")).load!.id;
      expect(await load(loadId)).toEqual({ status: "partial", written: itemCount(strata) - strata.template.files.length, kept: 0, deleted: 0, failed: strata.template.files.length });
      const partial = await getStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(partial.load).toMatchObject({ status: "partial", error: expect.stringContaining("couldn't be added") });
      expect(partial.load!.outcome.failed).toEqual(strata.template.files.map((file) => ({ key: file.key, reason: "knowledge_storage_full" })));

      await asMigrator(() => tx.delete(knowledgeDocuments).where(eq(knowledgeDocuments.id, ownId)));
      expect((await apply("strata_management")).load).toMatchObject({ id: loadId, status: "queued" });
      expect(await load(loadId)).toEqual({ status: "loaded", written: strata.template.files.length, kept: itemCount(strata) - strata.template.files.length, deleted: 0, failed: 0 });

      const runs = await asMigrator(() => tx.select({ properties: productEvents.properties }).from(productEvents).where(and(eq(productEvents.businessId, businessId), eq(productEvents.name, "knowledge.starter_loaded"))));
      // One transaction gives both rows the same time, so they're put in order by status.
      expect(runs.map((row) => row.properties).sort((a, b) => String(a.status).localeCompare(String(b.status)))).toEqual([
        expect.objectContaining({ industry: "strata_management", status: "loaded", version: strata.version, locale: "en", origin: "knowledge_page", written: strata.template.files.length, kept: itemCount(strata) - strata.template.files.length, failed: 0 }),
        expect.objectContaining({ industry: "strata_management", status: "partial", version: strata.version, locale: "en", origin: "knowledge_page", written: itemCount(strata) - strata.template.files.length, kept: 0, failed: strata.template.files.length }),
      ]);
    });
  });

  it("leaves starter items out of the AI summary and the setup guide's own sources", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, apply, load, asMigrator, asWorker, inTransaction } = await seed(tx);
      await load((await apply("strata_management")).load!.id);
      await asMigrator(async () => {
        // As if extraction had read every guide.
        await tx.update(knowledgeDocuments).set({ status: "indexed" }).where(eq(knowledgeDocuments.businessId, businessId));
        await tx.insert(knowledgeSnippets).values({ businessId, title: "Parking", content: "Visitor parking is on level P1." });
      });
      const summary = await asWorker(() => loadBusinessSummaryInput({ db }, { businessId }));
      expect(summary?.sources.map((source) => source.title)).toEqual(["Parking"]);
      expect((await inTransaction((inner) => loadSetupGuideInTransaction(inner, businessId))).steps.sources).toBe("needs setup");
    });
  });

  it("reads a starter answer the owner rewrote like any of the business's own, in the AI summary and the opening hours", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, asWorker } = await seed(tx);
      // A name with accents: PostgreSQL hashes each row as the loader did, byte for byte.
      await updateBusiness({ db }, { userId: ownerId, businessId, name: "Café Érable Strata" });
      await load((await apply("strata_management")).load!.id);
      const sources = async () => (await asWorker(() => loadBusinessSummaryInput({ db }, { businessId })))?.sources.map((source) => source.title);
      const hours = async () => (await asWorker(() => loadBusinessHoursInput({ db }, { businessId })))?.sources.map((source) => source.title);
      expect(await sources()).toEqual([]);
      expect(await hours()).toEqual([]);

      // The owner writes their own hours into the starter answer: it is theirs now, and says something about this business.
      const hoursId = (await target("faq:hours"))!.targetId;
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: hoursId, content: "We're open Monday to Friday, 8:00 AM to 4:00 PM." });
      expect(await sources()).toEqual(["When is Café Érable Strata open?"]);
      expect(await hours()).toEqual(["When is Café Érable Strata open?"]);
    });
  });

  it("plans an upgrade item by item, and has nothing to queue while the template is the same", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, asMigrator, inTransaction } = await seed(tx);
      await load((await apply("strata_management")).load!.id);
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: (await target("faq:pay-fees"))!.targetId, content: "Pay at the office." });
      await deleteKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: (await target("faq:noise-complaint"))!.targetId });
      // As if an earlier version had written another answer about the fob.
      const fob = (await target("faq:fobs-keys"))!;
      await asMigrator(async () => {
        await tx.update(knowledgeSnippets).set({ content: "An older answer." }).where(eq(knowledgeSnippets.id, fob.targetId));
        const [row] = await tx.select().from(knowledgeSnippets).where(eq(knowledgeSnippets.id, fob.targetId));
        const { starterHashes } = await import("./starterKnowledge");
        await tx.update(starterKnowledgeItems).set({ contentSha256: starterHashes.snippet(row!.title, row!.content, row!.priority) }).where(eq(starterKnowledgeItems.id, fob.id));
      });
      const plan = (await inTransaction((inner) => planStarterKnowledgeUpgradeInTransaction(inner, { businessId })))!;
      expect(plan).toMatchObject({ industry: "strata_management", upToDate: true, blocked: null });
      const actions = Object.fromEntries(plan.items.map((item) => [item.key, item.action]));
      expect(actions["faq:pay-fees"]).toBe("owner_keeps");
      // One the owner deleted stays deleted, as the loader leaves it.
      expect(actions["faq:noise-complaint"]).toBe("owner_keeps");
      expect(actions["faq:fobs-keys"]).toBe("update");
      expect(plan.items.filter((item) => item.action === "unchanged")).toHaveLength(itemCount(strata) - 3);
      expect(await inTransaction((inner) => upgradeStarterKnowledgeInTransaction(inner, { businessId }))).toMatchObject({ queued: false, reason: "up_to_date" });
    });
  });
});

describe.skipIf(!client)("industry starter knowledge in the v1 API", () => {
  it("adds, reads and removes it as the Knowledge page does, with origin api, and audits each change", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, load, asMigrator, asWorker } = await seed(tx);
      const caller = { businessId, apiKeyId: randomUUID() };
      const applied = await asWorker(() => applyStarterKnowledgeForApi({ db }, caller, { industry: "strata_management" }));
      expect(applied).toMatchObject({ industry: "strata_management", load: { industry: "strata_management", version: strata.version, latest_version: strata.version, language: "en", status: "queued", origin: "api", failed: [], skipped: [], owner_kept: [], items: [], reviewed_at: null } });
      const unknown = await asWorker(() => applyStarterKnowledgeForApi({ db }, caller, { industry: "plumbing-and-heating" })).catch((error: unknown) => error);
      expect(unknown).toBeInstanceOf(PublicApiError);
      expect(unknown).toMatchObject({ status: 400, code: "invalid_request", details: [{ path: "industry" }] });

      await load(applied.load!.id);
      const view = await asWorker(() => getStarterKnowledgeForApi({ db }, caller));
      expect(view.load).toMatchObject({ status: "loaded", loaded_at: expect.any(String) });
      expect(view.load!.items).toHaveLength(itemCount(strata));
      expect(new Set(view.load!.items.map((item) => item.kind))).toEqual(new Set(["file", "entry", "rule", "service"]));
      expect(view.load!.items.find((item) => item.key === "faq:contact")).toMatchObject({ kind: "entry", title: "How can I reach Harbour Strata?", changed: false, id: expect.any(String) });

      expect(await asWorker(() => removeStarterKnowledgeForApi({ db }, caller))).toEqual({ deleted: itemCount(strata), owner_kept: [] });
      expect(await asWorker(() => getStarterKnowledgeForApi({ db }, caller))).toEqual({ industry: "strata_management", load: null });
      await expect(asWorker(() => removeStarterKnowledgeForApi({ db }, caller))).rejects.toMatchObject({ status: 404, code: "not_found" });
      await asMigrator(async () => {
        // Both rows are written in this test's one transaction, so created_at (now()) is the same for both: the event type keeps their order fixed.
        const audited = await tx.select({ eventType: auditLogs.eventType, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, businessId), sql`${auditLogs.eventType} like 'api.starter_knowledge.%'`)).orderBy(asc(auditLogs.createdAt), asc(auditLogs.eventType));
        expect(audited).toEqual([
          { eventType: "api.starter_knowledge.applied", payload: expect.objectContaining({ actor: "api_key", apiKeyId: caller.apiKeyId, industry: "strata_management", version: strata.version, locale: "en" }) },
          { eventType: "api.starter_knowledge.removed", payload: expect.objectContaining({ actor: "api_key", industry: "strata_management", deleted: itemCount(strata), ownerKept: 0 }) },
        ]);
      });
    });
  });

  it("upgrades a business whose starter knowledge is in another language than its calls, spread over the hour, and keeps what the owner changed", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, target, snippet, asMigrator, asWorker } = await seed(tx);
      const first = (await apply("strata_management")).load!.id;
      await load(first);
      const fees = (await target("faq:pay-fees"))!;
      await updateKnowledgeSnippet({ db }, { userId: ownerId, businessId, snippetId: fees.targetId, content: "Pay at the office." });
      const feesTitle = (await snippet(fees.targetId))!.title;

      // The worker's listing across businesses finds one on an older version, or in another language than its calls.
      const listed = (version: number) => asWorker(() => withBusinessTransaction(db, { actorType: "worker" }, async (inner) => (await inner.execute<{ business_id: string }>(sql`select business_id from app.list_starter_knowledge_upgrades('strata_management', ${version}::int, '{en}'::text[], 500)`)).rows.map((row) => row.business_id)));
      expect(await listed(strata.version)).not.toContain(businessId);
      expect(await listed(strata.version + 1)).toContain(businessId);
      // As if it had been added in French, and the business's calls now open in English.
      await asMigrator(() => tx.update(starterKnowledgeLoads).set({ locale: "fr" }).where(eq(starterKnowledgeLoads.id, first)));
      expect(await listed(strata.version)).toContain(businessId);

      const key = { platformKeyId: "operator", partnerId: "lobbystack", actingUserId: ownerId };
      const upgrade = (dryRun: boolean) => asWorker(() => upgradeStarterKnowledgeForApi({ db }, { key, body: { industry: "strata_management", dry_run: dryRun, limit: 500, per_hour: 60 } }));
      const ours = (result: Awaited<ReturnType<typeof upgrade>>) => result.businesses.find((business) => business.business_id === businessId);
      const plan = await upgrade(true);
      expect(plan).toMatchObject({ industry: "strata_management", version: strata.version, dry_run: true });
      expect(ours(plan)).toEqual({ business_id: businessId, name: "Harbour Strata", from_version: strata.version, from_language: "fr", to_language: "en", status: "would_queue", reason: null, available_at: null, changes: { add: 0, update: 0, remove: 0, unchanged: itemCount(strata) - 1, owner_keeps: 1 }, owner_kept: [feesTitle] });
      // A dry run changes nothing.
      await asMigrator(async () => {
        expect(await tx.select({ id: starterKnowledgeLoads.id, status: starterKnowledgeLoads.status }).from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.businessId, businessId))).toEqual([{ id: first, status: "loaded" }]);
      });

      const run = await upgrade(false);
      const queued = ours(run)!;
      expect(queued).toMatchObject({ status: "queued", reason: null, from_language: "fr", to_language: "en", owner_kept: [feesTitle] });
      // per_hour 60 starts one a minute, in the order they were queued.
      const times = run.businesses.filter((business) => business.status === "queued").map((business) => Date.parse(business.available_at!));
      times.forEach((time, index) => expect(time - times[0]!).toBe(index * 60_000));
      const upgradeJob = await asMigrator(async () => {
        // Until its turn the starter knowledge stays as it is: the upgrade is a job of its own, for available_at.
        expect(await tx.select({ id: starterKnowledgeLoads.id, status: starterKnowledgeLoads.status }).from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.businessId, businessId))).toEqual([{ id: first, status: "loaded" }]);
        const jobs = await tx.select().from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "knowledge.upgradeStarter")));
        expect(jobs).toMatchObject([{ aggregateId: first, payload: { industry: "strata_management" }, availableAt: new Date(queued.available_at!) }]);
        const audited = await tx.select({ entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, businessId), eq(auditLogs.eventType, "api.starter_knowledge.upgrade_queued")));
        expect(audited).toEqual([{ entityId: first, payload: expect.objectContaining({ actor: "platform_key", platformKeyId: "operator", partnerId: "lobbystack", industry: "strata_management", fromLocale: "fr", locale: "en", availableAt: queued.available_at }) }]);
        return jobs[0]!.id;
      });
      expect((await getStarterKnowledge({ db }, { userId: ownerId, businessId })).load).toMatchObject({ id: first, status: "loaded", items: expect.arrayContaining([expect.objectContaining({ key: "faq:contact" })]) });
      // The next run takes the businesses after it.
      expect(await listed(strata.version)).not.toContain(businessId);
      expect(ours(await upgrade(true))).toBeUndefined();

      // Its turn: the job plans it again and queues the load, which starts at once.
      expect(await asWorker(() => runStarterKnowledgeUpgrade({ db }, { businessId, industry: "strata_management" }))).toEqual({ queued: true, reason: "queued" });
      const next = await asMigrator(async () => {
        await tx.update(outboxMessages).set({ publishedAt: new Date() }).where(eq(outboxMessages.id, upgradeJob));
        const loads = await tx.select().from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.businessId, businessId));
        expect(loads.find((row) => row.id === first)).toMatchObject({ status: "replaced", locale: "fr" });
        const added = loads.find((row) => row.id !== first)!;
        expect(added).toMatchObject({ status: "queued", origin: "upgrade", locale: "en", version: strata.version });
        const jobs = await tx.select({ payload: outboxMessages.payload, availableAt: outboxMessages.availableAt }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "knowledge.loadStarter")));
        expect(jobs.find((job) => job.payload.loadId === added.id)?.availableAt.getTime()).toBeLessThanOrEqual(Date.now());
        return added.id;
      });

      // The worker writes the English template over what nobody changed, and leaves the owner's answer.
      expect(await load(next)).toMatchObject({ status: "loaded", failed: 0 });
      expect((await snippet(fees.targetId))!.content).toBe("Pay at the office.");
      expect(await listed(strata.version)).not.toContain(businessId);
      expect(ours(await upgrade(true))).toBeUndefined();
    });
  });

  it("leaves starter knowledge the owner moved to another industry or removed before the upgrade's turn as it is", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, asMigrator, asWorker, inTransaction } = await seed(tx);
      const scheduled = async () => {
        const first = (await apply("strata_management")).load!.id;
        await load(first);
        // As if it had been added in French, and the business's calls now open in English.
        await asMigrator(() => tx.update(starterKnowledgeLoads).set({ locale: "fr" }).where(eq(starterKnowledgeLoads.id, first)));
        expect(await inTransaction((inner) => scheduleStarterKnowledgeUpgradeInTransaction(inner, { businessId, availableAt: new Date(Date.now() + 3_600_000) }))).toMatchObject({ queued: true, reason: "queued", load: { id: first } });
        return first;
      };
      const upgradeNow = () => asWorker(() => runStarterKnowledgeUpgrade({ db }, { businessId, industry: "strata_management" }));

      await scheduled();
      const otherLoad = (await apply("other")).load!.id;
      expect(await upgradeNow()).toEqual({ queued: false, reason: "industry_changed" });
      expect((await getStarterKnowledge({ db }, { userId: ownerId, businessId })).load).toMatchObject({ id: otherLoad, industry: "other", status: "queued" });

      await removeStarterKnowledge({ db }, { userId: ownerId, businessId });
      await scheduled();
      await removeStarterKnowledge({ db }, { userId: ownerId, businessId });
      expect(await upgradeNow()).toEqual({ queued: false, reason: "no_starter_knowledge" });
      expect((await getStarterKnowledge({ db }, { userId: ownerId, businessId })).load).toBeNull();
    });
  });
});

describe.skipIf(!client)("onboarding's industry step", () => {
  /** A business on onboarding's last step, and what the step changes. */
  async function onLastStep(tx: DatabaseTransaction) {
    const seeded = await seed(tx);
    await seeded.asMigrator(() => tx.update(businesses).set({ onboardingStage: "attribution" }).where(eq(businesses.id, seeded.businessId)));
    const read = () => seeded.asMigrator(async () => ({
      business: (await tx.select({ stage: businesses.onboardingStage, industry: businesses.industry, attribution: businesses.onboardingAttribution }).from(businesses).where(eq(businesses.id, seeded.businessId)))[0],
      loads: await tx.select().from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.businessId, seeded.businessId)),
      topics: (await tx.select({ topic: outboxMessages.topic }).from(outboxMessages).where(eq(outboxMessages.businessId, seeded.businessId))).map((row) => row.topic),
    }));
    return { ...seeded, read };
  }

  it("finishes onboarding with the industry and queues its starter knowledge in the same transaction", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, read } = await onLastStep(tx);
      expect(await submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: "strata_management", starterKnowledge: true })).toEqual({ industry: "strata_management", starterKnowledge: true });
      const { business, loads, topics } = await read();
      // The step doesn't ask how the owner heard about the app, so it saves no answer.
      expect(business).toEqual({ stage: "complete", industry: "strata_management", attribution: null });
      expect(loads).toMatchObject([{ industry: "strata_management", status: "queued", origin: "onboarding", requestedByUserId: ownerId }]);
      expect(topics).toEqual(expect.arrayContaining(["knowledge.loadStarter", "onboarding.sendFollowup"]));
    });
  });

  it("saves the industry without its starter answers when the owner leaves them out, and Skip saves none", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, read } = await onLastStep(tx);
      expect(await submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: "strata_management", starterKnowledge: false })).toEqual({ industry: "strata_management", starterKnowledge: false });
      const { business, loads, topics } = await read();
      expect(business).toEqual({ stage: "complete", industry: "strata_management", attribution: null });
      expect(loads).toEqual([]);
      expect(topics).toContain("onboarding.sendFollowup");
      expect(topics).not.toContain("knowledge.loadStarter");
    });
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, read } = await onLastStep(tx);
      expect(await submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: null, starterKnowledge: true })).toEqual({ industry: null, starterKnowledge: false });
      const { business, loads } = await read();
      expect(business).toEqual({ stage: "complete", industry: null, attribution: null });
      expect(loads).toEqual([]);
    });
  });

  it("leaves the answer to how the owner heard about the app as it is, which only the attribution step changes", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, read, asMigrator } = await onLastStep(tx);
      // A business that finished on the attribution step, before its deployment turned starter knowledge on, reopens the last step.
      await asMigrator(() => tx.update(businesses).set({ onboardingStage: "complete", onboardingAttribution: "google" }).where(eq(businesses.id, businessId)));
      await submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: "strata_management", starterKnowledge: false });
      expect((await read()).business).toEqual({ stage: "complete", industry: "strata_management", attribution: "google" });
      await submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: null, starterKnowledge: false });
      expect((await read()).business).toMatchObject({ stage: "complete", attribution: "google" });
      // The attribution step still saves its own answer, and none when it is skipped.
      await submitOnboardingAttribution({ db }, { userId: ownerId, businessId, source: "podcast" });
      expect((await read()).business).toMatchObject({ attribution: "podcast" });
      await submitOnboardingAttribution({ db }, { userId: ownerId, businessId, source: null });
      expect((await read()).business).toMatchObject({ stage: "complete", attribution: null });
    });
  });

  it("lets only an owner or admin finish, refuses an unknown industry, and saves nothing on a step the business hasn't reached", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, read, asMigrator } = await onLastStep(tx);
      const viewerId = randomUUID();
      await asMigrator(async () => {
        await tx.insert(users).values({ id: viewerId, email: `${viewerId}@example.invalid`, normalizedEmail: `${viewerId}@example.invalid` });
        await tx.insert(businessMemberships).values({ businessId, userId: viewerId, role: "viewer" });
      });
      await expect(submitOnboardingIndustry({ db }, { userId: viewerId, businessId, industry: "strata_management", starterKnowledge: true })).rejects.toMatchObject({ status: 403 });
      await expect(submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: "no_such_industry", starterKnowledge: true })).rejects.toMatchObject({ status: 400, code: "unknown_industry" });
      expect((await read()).business).toEqual({ stage: "attribution", industry: null, attribution: null });
      await asMigrator(() => tx.update(businesses).set({ onboardingStage: "greeting" }).where(eq(businesses.id, businessId)));
      await expect(submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: "strata_management", starterKnowledge: true })).rejects.toMatchObject({ status: 409, code: "onboarding_stage_conflict" });
      const { business, loads, topics } = await read();
      expect(business).toEqual({ stage: "greeting", industry: null, attribution: null });
      expect(loads).toEqual([]);
      expect(topics).not.toContain("knowledge.loadStarter");
    });
  });
});

describe.skipIf(!client)("the industries a deployment offers", () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it("refuses an industry it doesn't offer like one that doesn't exist, on the Knowledge page, in the API and at onboarding, and saves nothing", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, asWorker, asMigrator } = await seed(tx);
      await asMigrator(() => tx.update(businesses).set({ onboardingStage: "attribution" }).where(eq(businesses.id, businessId)));
      vi.stubEnv("STARTER_KNOWLEDGE_INCLUDE", "real_estate_agent,real_estate_brokerage");
      expect(listStarterIndustriesForApi().map((industry) => industry.key)).toEqual(["real_estate_agent", "real_estate_brokerage"]);

      await expect(apply("strata_management")).rejects.toMatchObject({ status: 400, code: "unknown_industry" });
      const refused = await asWorker(() => applyStarterKnowledgeForApi({ db }, { businessId, apiKeyId: randomUUID() }, { industry: "strata_management" })).catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(PublicApiError);
      expect(refused).toMatchObject({ status: 400, code: "invalid_request", details: [{ path: "industry" }] });
      for (const starterKnowledge of [true, false]) await expect(submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: "strata_management", starterKnowledge })).rejects.toMatchObject({ status: 400, code: "unknown_industry" });
      await asMigrator(async () => {
        expect((await tx.select({ industry: businesses.industry, stage: businesses.onboardingStage }).from(businesses).where(eq(businesses.id, businessId)))[0]).toEqual({ industry: null, stage: "attribution" });
        expect(await tx.select().from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.businessId, businessId))).toEqual([]);
      });

      expect(await submitOnboardingIndustry({ db }, { userId: ownerId, businessId, industry: "real_estate_agent", starterKnowledge: true })).toEqual({ industry: "real_estate_agent", starterKnowledge: true });
      expect((await apply("real_estate_brokerage")).load).toMatchObject({ industry: "real_estate_brokerage", status: "queued" });
    });
  });

  it("lets a business try again and add back the industry it already has once that one is no longer offered", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, ownerId, apply, load, asMigrator } = await seed(tx);
      const first = await apply("strata_management");
      await load(first.load!.id);
      vi.stubEnv("STARTER_KNOWLEDGE_EXCLUDE", "strata_management");

      // A load that stopped is tried again from where it stopped.
      await asMigrator(() => tx.update(starterKnowledgeLoads).set({ status: "failed", error: "The worker stopped." }).where(eq(starterKnowledgeLoads.id, first.load!.id)));
      expect((await apply("strata_management")).load).toMatchObject({ id: first.load!.id, industry: "strata_management", status: "queued" });
      await load(first.load!.id);

      // After a removal the industry stays picked, so its starter knowledge can come back.
      await removeStarterKnowledge({ db }, { userId: ownerId, businessId });
      const again = await apply("strata_management");
      expect(again).toMatchObject({ industry: "strata_management", load: { industry: "strata_management", status: "queued" } });
      expect(again.load!.id).not.toBe(first.load!.id);

      // Once it moves to another industry, the one no longer offered is gone for it too.
      expect((await apply("plumbing")).load).toMatchObject({ industry: "plumbing" });
      await expect(apply("strata_management")).rejects.toMatchObject({ status: 400, code: "unknown_industry" });
      expect((await getStarterKnowledge({ db }, { userId: ownerId, businessId })).load).toMatchObject({ industry: "plumbing" });
    });
  });

  it("lets an operator's upgrade reach an industry that is no longer offered", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, apply, load, asMigrator, inTransaction } = await seed(tx);
      const first = await apply("strata_management");
      await load(first.load!.id);
      // Its calls now open in French, so the upgrade has a template to move it to, and the
      // business names another industry than its starter knowledge's, so only the upgrade's
      // own pass lets the request through.
      await asMigrator(() => tx.update(businesses).set({ defaultLocale: "fr", industry: "plumbing" }).where(eq(businesses.id, businessId)));
      vi.stubEnv("STARTER_KNOWLEDGE_EXCLUDE", "strata_management");
      const upgraded = await inTransaction((inner) => upgradeStarterKnowledgeInTransaction(inner, { businessId }));
      expect(upgraded).toMatchObject({ queued: true, reason: "queued", load: { industry: "strata_management", locale: "fr", origin: "upgrade", status: "queued" } });
    });
  });
});
