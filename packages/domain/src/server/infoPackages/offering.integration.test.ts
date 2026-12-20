import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { billingAccounts, contacts, infoPackageDeliveries, infoPackageSettings, outboxMessages, storageObjects, type DatabaseTransaction } from "@lobbystack/db";

import { snapshotForReceptionist } from "../../snapshot";
import { refreshBusinessSnapshot } from "../knowledge";
import { getCachedBusinessSnapshot } from "../snapshotCache";
import { listInfoPackageDeliveriesInTransaction } from "./deliveries";
import { activePackage, as, chat, infoPackageTestClient, owner, phoneCall, rollbackTest as rollback, seedBusiness, textConversation, worker, type Seeded } from "./fixtures.testing";
import { getInfoPackageInTransaction, setInfoPackageStatusInTransaction, updateInfoPackageInTransaction } from "./library";
import { requestInfoPackageForConversation } from "./receptionist";
import { saveInfoPackageSettingsInTransaction } from "./settings";
import { loadSnapshotInfoPackages } from "./snapshot";

// What receptionists offer and send, on PostgreSQL: each receptionist's
// packages in the business's snapshot, and a package asked for on a call or in
// a website chat, which finds its contact and conversation from the call or
// chat. The tool that asks is tested in agent-core's infoPackages.test.ts.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

beforeEach(() => { vi.stubEnv("PACKAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); });

const offered = (tx: DatabaseTransaction, seeded: Seeded) => worker(tx, async () => await loadSnapshotInfoPackages(tx, { businessId: seeded.businessId, receptionistIds: [seeded.mainId, seeded.leasingId] }));
const names = (result: Awaited<ReturnType<typeof offered>>, receptionistId: string) => (result.byReceptionist.get(receptionistId) ?? []).map((id) => result.packages.find((entry) => entry.id === id)?.name);

describe.skipIf(!client)("info packages in the snapshot", () => {
  it("gives each receptionist the packages that are on, chosen ones first, then those for everyone, by name", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      await activePackage(tx, seeded, "Price list");
      await activePackage(tx, seeded, "Move-in package");
      await activePackage(tx, seeded, "Leasing brochure", { audience: "selected", receptionistIds: [seeded.leasingId] });

      const result = await offered(tx, seeded);

      expect(names(result, seeded.mainId)).toEqual(["Move-in package", "Price list"]);
      expect(names(result, seeded.leasingId)).toEqual(["Leasing brochure", "Move-in package", "Price list"]);
      expect(result.packages.find((entry) => entry.name === "Move-in package")).toMatchObject({ offerWhen: "", contents: ["Bylaws", "Elevator booking"] });
    });
  });

  it("offers nothing while the switch is off, the settings lack a mailing address, sending is paused, or the plan sends none", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      await activePackage(tx, seeded);
      expect((await offered(tx, seeded)).packages).toHaveLength(1);

      vi.stubEnv("PACKAGES_ENABLED", "false");
      expect((await offered(tx, seeded)).packages).toEqual([]);
      vi.stubEnv("PACKAGES_ENABLED", "true");

      await tx.update(infoPackageSettings).set({ pausedAt: new Date(), pausedReason: "Too many bounces" }).where(eq(infoPackageSettings.businessId, seeded.businessId));
      expect((await offered(tx, seeded)).packages).toEqual([]);
      await tx.update(infoPackageSettings).set({ pausedAt: null, pausedReason: null, mailingAddress: "" }).where(eq(infoPackageSettings.businessId, seeded.businessId));
      expect((await offered(tx, seeded)).packages).toEqual([]);
      await tx.update(infoPackageSettings).set({ mailingAddress: "100 Main St" }).where(eq(infoPackageSettings.businessId, seeded.businessId));

      // A business moved down to Free keeps its packages, and offers none.
      await tx.update(billingAccounts).set({ plan: "free_cloud" }).where(eq(billingAccounts.businessId, seeded.businessId));
      expect((await offered(tx, seeded)).packages).toEqual([]);
    });
  });

  it("leaves out a paused package and one whose only file was deleted, and keeps 10 for a receptionist", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const paused = await activePackage(tx, seeded, "Paused one");
      await owner(tx, seeded, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: paused, action: "pause" }));
      const fileOnly = await activePackage(tx, seeded, "File only");
      // Its link taken away: only the file is left, and then the file is gone too.
      const current = await owner(tx, seeded, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: fileOnly }));
      const file = current!.items.find((item) => item.kind === "file")!;
      await owner(tx, seeded, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: fileOnly, action: "pause" }));
      await owner(tx, seeded, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: fileOnly, patch: { revision: current!.revision + 1, items: [{ id: file.id, displayName: file.displayName }] } }));
      await owner(tx, seeded, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: fileOnly, action: "activate" }));
      expect(names(await offered(tx, seeded), seeded.mainId)).toEqual(["File only"]);
      await tx.update(storageObjects).set({ status: "deleted" }).where(eq(storageObjects.id, file.file!.id));
      expect((await offered(tx, seeded)).packages).toEqual([]);

      for (let index = 0; index < 11; index += 1) await activePackage(tx, seeded, `Package ${String(index).padStart(2, "0")}`);
      const many = await offered(tx, seeded);
      expect(many.byReceptionist.get(seeded.mainId)).toHaveLength(10);
      expect(names(many, seeded.mainId).at(-1)).toBe("Package 09");
      expect(many.packages).toHaveLength(10);
    });
  });

  it("reaches each receptionist's view through a refresh, which saving the settings queues", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      await activePackage(tx, seeded, "Leasing brochure", { audience: "selected", receptionistIds: [seeded.leasingId] });
      const queued = await tx.select({ dedupeKey: outboxMessages.dedupeKey }).from(outboxMessages).where(and(eq(outboxMessages.businessId, seeded.businessId), eq(outboxMessages.topic, "snapshot.refresh")));
      expect(queued.some((row) => row.dedupeKey.includes(":info_package:" + seeded.businessId + ":settings:"))).toBe(true);

      await worker(tx, (context) => refreshBusinessSnapshot(context, { businessId: seeded.businessId }));
      const stored = await worker(tx, (context) => getCachedBusinessSnapshot(context, { businessId: seeded.businessId }));

      expect(stored!.infoPackages?.map((entry) => entry.name)).toEqual(["Leasing brochure"]);
      expect(snapshotForReceptionist(stored!, seeded.leasingId).packagesOffered?.map((entry) => entry.name)).toEqual(["Leasing brochure"]);
      const main = snapshotForReceptionist(stored!, seeded.mainId);
      expect(main.packagesOffered).toBeUndefined();
      expect(main).not.toHaveProperty("infoPackages");
    });
  });
});

describe.skipIf(!client)("a package asked for on a call or in a chat", () => {
  const ask = (tx: DatabaseTransaction, seeded: Seeded, input: Partial<Parameters<typeof requestInfoPackageForConversation>[1]> & { packageId: string }) => worker(tx, (context) => requestInfoPackageForConversation(context, {
    businessId: seeded.businessId, email: "sam@example.com", firstName: "Sam", request: "asked", evidence: "Can you send me the bylaws?", channel: "call", locale: "fr", ...input,
  }));

  it("finds the call's contact and conversation, fills the contact's empty email and queues the send", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const packageId = await activePackage(tx, seeded);
      const call = await phoneCall(tx, seeded);

      const outcome = await ask(tx, seeded, { packageId, callId: call.callId, receptionistId: seeded.mainId });

      expect(outcome).toMatchObject({ status: "queued", packageName: "Move-in package", to: "s•••@example.com" });
      const [delivery] = await tx.select().from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, seeded.businessId));
      expect(delivery).toMatchObject({ channel: "call", request: "asked", callId: call.callId, conversationId: call.conversationId, contactId: call.contactId, receptionistId: seeded.mainId, locale: "fr", requestEvidence: "Can you send me the bylaws?", firstName: "Sam" });
      const [contact] = await tx.select({ email: contacts.email }).from(contacts).where(eq(contacts.id, call.contactId));
      expect(contact!.email).toBe("sam@example.com");
      // The call's page lists the call's own emails, as the team reads them.
      const listed = (callId: string) => owner(tx, seeded, async (actor) => (await listInfoPackageDeliveriesInTransaction(tx, { businessId: actor.businessId, callId })).deliveries.map((row) => row.recipientEmail));
      expect(await listed(call.callId!)).toEqual(["sam@example.com"]);
      expect(await listed(randomUUID())).toEqual([]);
    });
  });

  it("sends two packages at most from one call, even when the call's conversation isn't named", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const [first, second, third] = [await activePackage(tx, seeded, "One"), await activePackage(tx, seeded, "Two"), await activePackage(tx, seeded, "Three")];
      const call = await phoneCall(tx, seeded);

      expect((await ask(tx, seeded, { packageId: first!, callId: call.callId })).status).toBe("queued");
      expect(await ask(tx, seeded, { packageId: first!, callId: call.callId, email: "other@example.com" })).toEqual({ status: "refused", reason: "already_sent" });
      expect((await ask(tx, seeded, { packageId: second!, callId: call.callId, email: "other@example.com" })).status).toBe("queued");
      expect(await ask(tx, seeded, { packageId: third!, callId: call.callId, email: "third@example.com" })).toEqual({ status: "refused", reason: "conversation_limit" });
    });
  });

  it("finds a chat's contact, refuses a blocked one, and refuses a package for other receptionists", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const everyone = await activePackage(tx, seeded);
      const leasingOnly = await activePackage(tx, seeded, "Leasing brochure", { audience: "selected", receptionistIds: [seeded.leasingId] });
      const visit = await chat(tx, seeded);
      const blocked = await chat(tx, seeded, { operatorBlockedAt: new Date() });

      expect((await ask(tx, seeded, { packageId: everyone, channel: "chat", conversationId: visit.conversationId, email: "jane@example.com" })).status).toBe("queued");
      expect(await ask(tx, seeded, { packageId: everyone, channel: "chat", conversationId: blocked.conversationId, email: "blocked@example.com" })).toEqual({ status: "refused", reason: "blocked" });
      expect(await ask(tx, seeded, { packageId: leasingOnly, channel: "chat", conversationId: visit.conversationId, receptionistId: seeded.mainId, email: "jane@example.com" })).toEqual({ status: "refused", reason: "package_unavailable" });
      const [delivery] = await tx.select({ contactId: infoPackageDeliveries.contactId, channel: infoPackageDeliveries.channel }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.conversationId, visit.conversationId));
      expect(delivery).toEqual({ contactId: visit.contactId, channel: "chat" });
    });
  });

  it("emails a package asked for by text under the text conversation, with its contact, as a text's", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const [first, second, third] = [await activePackage(tx, seeded, "One"), await activePackage(tx, seeded, "Two"), await activePackage(tx, seeded, "Three")];
      const texting = await textConversation(tx, seeded);

      expect(await ask(tx, seeded, { packageId: first!, channel: "text", conversationId: texting.conversationId, email: "ana.lopez@example.com", firstName: "Ana", receptionistId: seeded.mainId })).toMatchObject({ status: "queued", to: "a•••@example.com" });
      const [delivery] = await tx.select().from(infoPackageDeliveries).where(eq(infoPackageDeliveries.conversationId, texting.conversationId));
      expect(delivery).toMatchObject({ channel: "text", request: "asked", status: "queued", callId: null, conversationId: texting.conversationId, contactId: texting.contactId, receptionistId: seeded.mainId, recipientEmail: "ana.lopez@example.com", firstName: "Ana", locale: "fr" });
      const [contact] = await tx.select({ email: contacts.email }).from(contacts).where(eq(contacts.id, texting.contactId));
      expect(contact!.email).toBe("ana.lopez@example.com");
      // A text conversation emails two packages a day at most, as a call or chat does in all.
      expect((await ask(tx, seeded, { packageId: second!, channel: "text", conversationId: texting.conversationId, email: "ana.lopez@example.com" })).status).toBe("queued");
      expect(await ask(tx, seeded, { packageId: third!, channel: "text", conversationId: texting.conversationId, email: "ana.lopez@example.com" })).toEqual({ status: "refused", reason: "conversation_limit" });
      // It stays open for good: a day later, the customer may ask for another.
      await as(tx, null);
      await tx.update(infoPackageDeliveries).set({ createdAt: new Date(Date.now() - 25 * 60 * 60_000) }).where(eq(infoPackageDeliveries.conversationId, texting.conversationId));
      expect((await ask(tx, seeded, { packageId: third!, channel: "text", conversationId: texting.conversationId, email: "ana.lopez@example.com" })).status).toBe("queued");
      expect(await ask(tx, seeded, { packageId: first!, channel: "text", conversationId: (await textConversation(tx, seeded, { operatorBlockedAt: new Date() })).conversationId, email: "blocked@example.com" })).toEqual({ status: "refused", reason: "blocked" });
    });
  });

  it("saves only the conversation the business's own call or chat names", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Cedar Strata");
      const [first, second] = [await activePackage(tx, seeded, "One"), await activePackage(tx, seeded, "Two")];
      const call = await phoneCall(tx, seeded);
      const visit = await chat(tx, seeded);
      const theirs = await chat(tx, other);

      // A call's own conversation wins over one named beside it.
      expect((await ask(tx, seeded, { packageId: first!, callId: call.callId, conversationId: visit.conversationId })).status).toBe("queued");
      // Another business's chat, or an id that isn't one, names nothing here: the send goes ahead without them.
      expect((await ask(tx, seeded, { packageId: second!, channel: "chat", conversationId: theirs.conversationId, email: "lee@example.com" })).status).toBe("queued");
      expect((await ask(tx, seeded, { packageId: second!, channel: "chat", conversationId: "not-a-conversation", callId: "not-a-call", email: "kim@example.com" })).status).toBe("queued");
      await as(tx, null);
      const saved = await tx.select({ packageId: infoPackageDeliveries.packageId, callId: infoPackageDeliveries.callId, conversationId: infoPackageDeliveries.conversationId, contactId: infoPackageDeliveries.contactId }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, seeded.businessId));
      expect(saved.find((row) => row.packageId === first)).toEqual({ packageId: first, callId: call.callId, conversationId: call.conversationId, contactId: call.contactId });
      expect(saved.filter((row) => row.packageId === second)).toEqual([{ packageId: second, callId: null, conversationId: null, contactId: null }, { packageId: second, callId: null, conversationId: null, contactId: null }]);
    });
  });

  it("refuses while the switch is off, and never reaches another business's call", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Cedar Strata");
      const packageId = await activePackage(tx, seeded);
      const theirs = await phoneCall(tx, other);

      vi.stubEnv("PACKAGES_ENABLED", "false");
      expect(await ask(tx, seeded, { packageId, callId: randomUUID() })).toEqual({ status: "refused", reason: "packages_off" });
      vi.stubEnv("PACKAGES_ENABLED", "true");

      // Another business's call names no contact or conversation here, so the send goes ahead without them.
      expect((await ask(tx, seeded, { packageId, callId: theirs.callId })).status).toBe("queued");
      await as(tx, null);
      const [delivery] = await tx.select({ callId: infoPackageDeliveries.callId, contactId: infoPackageDeliveries.contactId, conversationId: infoPackageDeliveries.conversationId }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, seeded.businessId));
      expect(delivery).toEqual({ callId: null, contactId: null, conversationId: null });
    });
  });
});
