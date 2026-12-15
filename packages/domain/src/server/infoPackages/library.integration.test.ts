import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, infoPackageItems, infoPackages, outboxMessages, storageObjects } from "@lobbystack/db";

import { completeUploadInTransaction } from "../storage";
import { activePackage, as, asOwner, failure, infoPackageTestClient, owner, rollbackTest as rollback, seedBusiness, settings, upload } from "./fixtures.testing";
import { readInfoPackagePatch } from "./input";
import {
  createInfoPackageInTransaction,
  deleteInfoPackageInTransaction,
  getInfoPackageInTransaction,
  listInfoPackagesInTransaction,
  setInfoPackageStatusInTransaction,
  updateInfoPackageInTransaction,
} from "./library";
import { infoPackageStorageBytes, loadInfoPackageUsageInTransaction } from "./limits";
import { loadInfoPackageSettingsInTransaction, saveInfoPackageSettingsInTransaction } from "./settings";

// The package library on PostgreSQL (migration 0167): plan limits, names,
// revisions, switching a package on, files that must be the business's own
// package uploads, and row level security between businesses.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: Parameters<typeof rollback>[1]) => rollback(client!, run);

const HOUR_MS = 60 * 60 * 1000;

describe.skipIf(!client)("the info package library", () => {
  it("adds a draft, refuses a second package of the same name whatever the capitals, and audits both steps", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const created = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Move-in package", offerWhen: "when someone asks about move-in day" } }));
      expect(created).toMatchObject({ name: "Move-in package", status: "draft", audience: "all", revision: 1, linkDays: 30, attachFiles: false, everSent: false, items: [] });
      expect(created.issues).toEqual(["no_subject", "no_items", "settings_incomplete"]);
      const again = await owner(tx, maple, (actor) => failure(tx, () => createInfoPackageInTransaction(tx, { ...actor, package: { name: "MOVE-IN PACKAGE" } })));
      expect(again?.code).toBe("info_package_name_taken");
      const audits = await tx.select({ eventType: auditLogs.eventType }).from(auditLogs).where(and(eq(auditLogs.businessId, maple.businessId), eq(auditLogs.entityType, "info_package")));
      expect(audits.map((row) => row.eventType)).toEqual(["info_package.created"]);
    });
  });

  it("refuses packages on a plan that has none", async () => {
    await rollbackTest(async (tx) => {
      const free = await seedBusiness(tx, "free_cloud", "Free Strata");
      const refused = await owner(tx, free, (actor) => failure(tx, () => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Price list" } })));
      expect(refused?.code).toBe("info_package_plan_limit");
      const usage = await owner(tx, free, (actor) => loadInfoPackageUsageInTransaction(tx, actor));
      expect(usage.limits).toMatchObject({ plan: "free_cloud", packages: 0, storageBytes: 0, emailsPerMonth: 0, retentionDays: 30 });
    });
  });

  it("saves the editor's changes once, refuses a stale revision, and switches a complete package on with a snapshot refresh", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const fileId = await upload(tx, maple.businessId);
      const created = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Move-in package" } }));
      const saved = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: {
        revision: created.revision,
        emailSubject: "Your {{package_name}} from {{business_name}}",
        emailBody: "Hi {{first_name}},\n\nHere is what you asked for.",
        audience: "selected",
        receptionistIds: [maple.leasingId],
        items: [{ storageObjectId: fileId, displayName: "Bylaws" }, { url: "https://maple.example/elevator", displayName: "Elevator booking" }],
      } }));
      expect(saved.revision).toBe(2);
      expect(saved.items.map((item) => [item.displayName, item.kind])).toEqual([["Bylaws", "file"], ["Elevator booking", "link"]]);
      expect(saved.receptionistIds).toEqual([maple.leasingId]);
      const stale = await owner(tx, maple, (actor) => failure(tx, () => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: 1, name: "Old" } })));
      expect(stale?.code).toBe("info_package_conflict");
      const incomplete = await owner(tx, maple, (actor) => failure(tx, () => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: created.id, action: "activate" })));
      expect(incomplete?.code).toBe("info_package_incomplete");
      await owner(tx, maple, (actor) => saveInfoPackageSettingsInTransaction(tx, { ...actor, settings }));
      const on = await owner(tx, maple, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: created.id, action: "activate" }));
      expect(on).toMatchObject({ status: "active", issues: [] });
      const refreshes = await tx.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "snapshot.refresh"), eq(outboxMessages.aggregateType, "info_package"), eq(outboxMessages.aggregateId, created.id)));
      // Saving the settings queued one of its own (offering.integration.test.ts); this is the package's.
      expect(refreshes).toHaveLength(1);
      const emptied = await owner(tx, maple, (actor) => failure(tx, () => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: on.revision, items: [] } })));
      expect(emptied?.code).toBe("info_package_incomplete");
    });
  });

  it("saves the editor's form for a package that is on with its files and links, each sent by its id alone, as turning off the chat's link does", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const before = (await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId })))!;
      expect(before).toMatchObject({ status: "active", chatLink: true });
      // What the editor sends on Save (patchOf in live-package-editor.tsx): every field, with each saved file and link by its id.
      const body = {
        revision: before.revision,
        name: before.name,
        offerWhen: before.offerWhen,
        audience: before.audience,
        receptionistIds: [],
        emailSubject: before.emailSubject,
        emailBody: before.emailBody,
        emailTranslations: before.emailTranslations,
        linkDays: before.linkDays,
        attachFiles: before.attachFiles,
        chatLink: false,
        items: before.items.map((item) => ({ id: item.id, displayName: item.displayName })),
      };
      const saved = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId, patch: readInfoPackagePatch(body) }));
      expect(saved).toMatchObject({ status: "active", chatLink: false, revision: before.revision + 1, issues: [] });
      expect(saved.items.map((item) => [item.id, item.kind, item.displayName])).toEqual(before.items.map((item) => [item.id, item.kind, item.displayName]));
      expect(saved.items.map((item) => item.kind)).toEqual(["file", "link"]);
    });
  });

  it("keeps the email's text in other languages as a change of its own, and the database takes only the email's languages", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const created = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Move-in package" } }));
      expect(created.emailTranslations).toEqual({});
      const french = { fr: { subject: "Votre {{package_name}}", body: "Bonjour {{first_name}}," } };
      const saved = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: created.revision, emailTranslations: french } }));
      expect(saved).toMatchObject({ revision: 2, emailTranslations: french });
      const [audit] = await tx.select({ payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, maple.businessId), eq(auditLogs.eventType, "info_package.updated")));
      expect(audit?.payload).toMatchObject({ fields: ["emailTranslations"] });
      const cleared = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: saved.revision, emailTranslations: {} } }));
      expect(cleared.emailTranslations).toEqual({});
      const german = await failure(tx, () => tx.update(infoPackages).set({ emailTranslations: { de: { subject: "Ihr Paket", body: "" } } as never }).where(eq(infoPackages.id, created.id)));
      expect(german).not.toBeNull();
    });
  });

  it("takes only the business's own finished package uploads as files, each in one item", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Other Strata");
      const knowledgeFile = await upload(tx, maple.businessId, "knowledge");
      const foreignFile = await upload(tx, other.businessId);
      const created = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Price list" } }));
      for (const storageObjectId of [knowledgeFile, foreignFile]) {
        const refused = await owner(tx, maple, (actor) => failure(tx, () => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: created.revision, items: [{ storageObjectId, displayName: "Price list" }] } })));
        expect(refused?.code).toBe("invalid_items");
      }
      // The database refuses it too, whatever a caller checks.
      await asOwner(tx, maple);
      const direct = await failure(tx, () => tx.insert(infoPackageItems).values({ businessId: maple.businessId, packageId: created.id, position: 0, displayName: "Notes", storageObjectId: knowledgeFile }));
      await as(tx, null);
      expect(direct?.message).toMatch(/insert into "info_package_items"/);
    });
  });

  it("keeps each business's packages to itself", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Other Strata");
      const created = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Move-in package" } }));
      expect(await owner(tx, other, (actor) => listInfoPackagesInTransaction(tx, actor))).toEqual([]);
      expect(await owner(tx, other, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: created.id }))).toBeNull();
      await asOwner(tx, other);
      const rows = await tx.select({ id: infoPackages.id }).from(infoPackages).where(eq(infoPackages.id, created.id));
      await as(tx, null);
      expect(rows).toEqual([]);
    });
  });

  it("archives and restores a package as a draft, and deletes one never sent with its files marked for the storage sweep", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const fileId = await upload(tx, maple.businessId);
      const created = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Price list" } }));
      await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: created.revision, items: [{ storageObjectId: fileId, displayName: "Prices" }] } }));
      const archived = await owner(tx, maple, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: created.id, action: "archive" }));
      expect(archived.status).toBe("archived");
      expect(archived.archivedAt).not.toBeNull();
      expect(await owner(tx, maple, (actor) => listInfoPackagesInTransaction(tx, actor))).toEqual([]);
      const restored = await owner(tx, maple, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: created.id, action: "restore" }));
      expect(restored).toMatchObject({ status: "draft", archivedAt: null });
      await owner(tx, maple, (actor) => deleteInfoPackageInTransaction(tx, { ...actor, packageId: created.id }));
      expect(await tx.select().from(infoPackages).where(eq(infoPackages.id, created.id))).toEqual([]);
      const [file] = await tx.select({ retentionUntil: storageObjects.retentionUntil }).from(storageObjects).where(eq(storageObjects.id, fileId));
      expect(file?.retentionUntil).not.toBeNull();
    });
  });

  it("refuses, in words, to empty the subject of a package that is on, and names no package for an id that isn't one", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      await owner(tx, maple, (actor) => saveInfoPackageSettingsInTransaction(tx, { ...actor, settings }));
      const fileId = await upload(tx, maple.businessId);
      const created = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Move-in package" } }));
      const saved = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: created.revision, emailSubject: "Your move-in package", items: [{ storageObjectId: fileId, displayName: "Bylaws" }] } }));
      const on = await owner(tx, maple, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: saved.id, action: "activate" }));
      const emptied = await owner(tx, maple, (actor) => failure(tx, () => updateInfoPackageInTransaction(tx, { ...actor, packageId: on.id, patch: { revision: on.revision, emailSubject: "" } })));
      expect(emptied).toMatchObject({ status: 409, code: "info_package_incomplete", message: "A package that is on needs an email subject. Pause it first to save it without." });

      expect(await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: "not-a-package" }))).toBeNull();
      const missing = await owner(tx, maple, (actor) => failure(tx, () => updateInfoPackageInTransaction(tx, { ...actor, packageId: "not-a-package", patch: { revision: 1, name: "Other" } })));
      expect(missing).toMatchObject({ status: 404 });
    });
  });

  it("keeps an upload no package holds for a day, keeps a saved file, and stops counting a removed one until it is added again", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const fileId = randomUUID();
      await tx.insert(storageObjects).values({ id: fileId, businessId: maple.businessId, objectKey: `${maple.businessId}/package/${fileId}/prices.pdf`, purpose: "package", fileName: "prices.pdf", contentType: "application/pdf", contentLength: 2000, status: "pending", expiresAt: new Date(Date.now() + HOUR_MS) });
      await owner(tx, maple, (actor) => completeUploadInTransaction(tx, { businessId: actor.businessId, objectId: fileId, purpose: "package", fileName: "prices.pdf", metadata: { length: 2000, contentType: "application/pdf" } }));
      const keptUntil = async () => (await tx.select({ retentionUntil: storageObjects.retentionUntil }).from(storageObjects).where(eq(storageObjects.id, fileId)))[0]?.retentionUntil;
      const used = (at?: Date) => owner(tx, maple, (actor) => infoPackageStorageBytes(tx, actor.businessId, at));
      const dayOn = () => new Date(Date.now() + 25 * HOUR_MS);
      // Unsaved, the storage sweep deletes it a day on, and the plan stops counting it then.
      expect((await keptUntil())!.getTime()).toBeGreaterThan(Date.now() + 23 * HOUR_MS);
      expect(await used()).toBe(2000);
      expect(await used(dayOn())).toBe(0);

      const created = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Price list" } }));
      const saved = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: created.revision, items: [{ storageObjectId: fileId, displayName: "Prices" }] } }));
      expect(await keptUntil()).toBeNull();
      expect(await used(dayOn())).toBe(2000);

      // Removed, it stops counting at once and waits for the sweep, unless a Save adds it back first.
      const removed = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: saved.revision, items: [] } }));
      expect(await keptUntil()).not.toBeNull();
      expect(await used()).toBe(0);
      await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: { revision: removed.revision, items: [{ storageObjectId: fileId, displayName: "Prices" }] } }));
      expect(await keptUntil()).toBeNull();
      expect(await used()).toBe(2000);
    });
  });

  it("suggests the business's name for the sender until the settings are saved", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const empty = await owner(tx, maple, (actor) => loadInfoPackageSettingsInTransaction(tx, actor));
      expect(empty).toMatchObject({ saved: false, senderName: "", suggested: { senderName: "Maple Strata" } });
      const saved = await owner(tx, maple, (actor) => saveInfoPackageSettingsInTransaction(tx, { ...actor, settings }));
      expect(saved).toMatchObject({ saved: true, ...settings, pausedAt: null });
    });
  });
});
