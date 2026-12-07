import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, infoPackageItems, infoPackages, outboxMessages, storageObjects } from "@lobbystack/db";

import { as, asOwner, failure, infoPackageTestClient, owner, rollbackTest as rollback, seedBusiness, settings, upload } from "./fixtures.testing";
import {
  createInfoPackageInTransaction,
  deleteInfoPackageInTransaction,
  getInfoPackageInTransaction,
  listInfoPackagesInTransaction,
  setInfoPackageStatusInTransaction,
  updateInfoPackageInTransaction,
} from "./library";
import { loadInfoPackageUsageInTransaction } from "./limits";
import { loadInfoPackageSettingsInTransaction, saveInfoPackageSettingsInTransaction } from "./settings";

// The package library on PostgreSQL (migration 0167): plan limits, names,
// revisions, switching a package on, files that must be the business's own
// package uploads, and row level security between businesses.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: Parameters<typeof rollback>[1]) => rollback(client!, run);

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
