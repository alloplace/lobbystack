import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, businessHours, outboxMessages, receptionistHours, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { apiReceptionistHoursSchema, apiReceptionistProfileSchema } from "@lobbystack/shared";

import { infoPackageTestClient, owner, rollbackTest as rollback, seedBusiness, worker, type Seeded } from "../infoPackages/fixtures.testing";
import { archiveReceptionistInTransaction, makeDefaultReceptionistInTransaction } from "../receptionists";
import { PublicApiError } from "./errors";
import { getReceptionistProfileForApi, listReceptionistsForApi, type ApiKeyCaller } from "./operations";
import { deleteReceptionistHoursForApi, getReceptionistHoursForApi, replaceReceptionistHoursForApi } from "./receptionistHours";

// A receptionist's own opening hours through the v1 API
// (docs/features/receptionists.md#give-a-receptionist-its-own-opening-hours),
// on PostgreSQL as the API reads it: the worker's role, with only the caller
// to say whose business it is.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

const keyOf = (seeded: Seeded): ApiKeyCaller => ({ businessId: seeded.businessId, apiKeyId: randomUUID() });

async function api<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  return await worker(tx, run);
}

/** The v1 error an API call ends in, with the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<unknown>): Promise<{ status: number; code: string; message: string; details: unknown }> {
  const error = await api(tx, (context) => tx.transaction(async (inner) => { await run({ ...context, db: inner as unknown as Database }); }).then(() => null, (thrown: unknown) => thrown));
  if (!(error instanceof PublicApiError)) throw new Error(`Expected a v1 error, got ${String(error)}`);
  return { status: error.status, code: error.code, message: error.message, details: error.details };
}

const auditOf = async (tx: DatabaseTransaction, seeded: Seeded, eventType: string) =>
  await tx.select({ actorUserId: auditLogs.actorUserId, entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, seeded.businessId), eq(auditLogs.eventType, eventType)));

const refreshes = async (tx: DatabaseTransaction, seeded: Seeded) =>
  (await tx.select({ topic: outboxMessages.topic }).from(outboxMessages).where(and(eq(outboxMessages.businessId, seeded.businessId), eq(outboxMessages.topic, "snapshot.refresh")))).length;

const saturday = { day: "saturday" as const, open: "10:00", close: "14:00" };
const sunday = { day: "sunday" as const, open: "12:00", close: "16:00" };
const weekdays = (["monday", "tuesday", "wednesday", "thursday", "friday"] as const).map((day) => ({ day, open: "09:00", close: "17:00" }));

/** The business open Monday to Friday, 9:00 to 17:00. */
async function openWeekdays(tx: DatabaseTransaction, seeded: Seeded): Promise<void> {
  await tx.insert(businessHours).values([1, 2, 3, 4, 5].map((dayOfWeek) => ({ businessId: seeded.businessId, dayOfWeek, openMinutes: 540, closeMinutes: 1020 })));
}

describe.skipIf(!client)("a receptionist's own opening hours in the v1 API", () => {
  it("gives a receptionist a week of its own, reads it on the receptionist, and takes it away again, recording the key", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      await openWeekdays(tx, maple);
      const caller = keyOf(maple);
      expect(await api(tx, (context) => getReceptionistHoursForApi(context, caller, maple.leasingId))).toEqual({ own: false, hours: weekdays });
      const before = await refreshes(tx, maple);

      // Saved in the week's order, whatever order they came in and however the id is spelled.
      const saved = await api(tx, (context) => replaceReceptionistHoursForApi(context, caller, maple.leasingId.toUpperCase(), { hours: [saturday, sunday] }));
      expect(apiReceptionistHoursSchema.parse(saved)).toEqual({ own: true, hours: [sunday, saturday] });
      expect(await refreshes(tx, maple)).toBe(before + 1);
      expect(await auditOf(tx, maple, "api.receptionist_hours.saved")).toEqual([{ actorUserId: null, entityId: maple.leasingId, payload: { actor: "api_key", apiKeyId: caller.apiKeyId, windows: 2 } }]);
      expect(await api(tx, (context) => getReceptionistHoursForApi(context, caller, maple.leasingId))).toEqual(saved);

      // The same week again changes nothing: no row, no refresh.
      expect(await api(tx, (context) => replaceReceptionistHoursForApi(context, caller, maple.leasingId, { hours: [sunday, saturday] }))).toEqual(saved);
      expect(await auditOf(tx, maple, "api.receptionist_hours.saved")).toHaveLength(1);
      expect(await refreshes(tx, maple)).toBe(before + 1);

      // Each receptionist shows its own week, and the default none, which keeps the business's.
      const listed = await api(tx, (context) => listReceptionistsForApi(context, caller));
      expect(listed.map((row) => apiReceptionistProfileSchema.parse(row).hours)).toEqual([null, [sunday, saturday]]);
      expect((await api(tx, (context) => getReceptionistProfileForApi(context, caller, maple.leasingId))).hours).toEqual([sunday, saturday]);

      expect(await api(tx, (context) => deleteReceptionistHoursForApi(context, caller, maple.leasingId.toUpperCase()))).toEqual({ id: maple.leasingId, deleted: true });
      expect(await api(tx, (context) => getReceptionistHoursForApi(context, caller, maple.leasingId))).toEqual({ own: false, hours: weekdays });
      expect(await auditOf(tx, maple, "api.receptionist_hours.removed")).toEqual([{ actorUserId: null, entityId: maple.leasingId, payload: { actor: "api_key", apiKeyId: caller.apiKeyId } }]);
      // Removing hours it doesn't have is answered the same, and writes nothing.
      expect(await api(tx, (context) => deleteReceptionistHoursForApi(context, caller, maple.leasingId))).toEqual({ id: maple.leasingId, deleted: true });
      expect(await auditOf(tx, maple, "api.receptionist_hours.removed")).toHaveLength(1);
      expect(await refreshes(tx, maple)).toBe(before + 2);
    });
  });

  it("refuses the default receptionist's own week, windows that aren't a week, another business's receptionist and an archived one", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Other Strata");
      const caller = keyOf(maple);

      expect(await refused(tx, (context) => replaceReceptionistHoursForApi(context, caller, maple.mainId, { hours: [saturday] }))).toEqual({
        status: 409, code: "conflict", message: "The default receptionist answers for the business, so it keeps the business's opening hours. Change those in AI settings.", details: undefined,
      });
      // The default keeps the business's hours, so it never says it has its own.
      expect(await api(tx, (context) => getReceptionistHoursForApi(context, caller, maple.mainId))).toEqual({ own: false, hours: [] });
      expect(await refused(tx, (context) => replaceReceptionistHoursForApi(context, caller, maple.leasingId, { hours: [saturday, { ...saturday, open: "13:00", close: "15:00" }] }))).toEqual({
        status: 400, code: "invalid_request", message: "Opening windows on the same day can't overlap.", details: [{ path: "hours", message: "Opening windows on the same day can't overlap." }],
      });
      expect(await refused(tx, (context) => replaceReceptionistHoursForApi(context, caller, maple.leasingId, { hours: [{ ...saturday, open: "14:00", close: "10:00" }] }))).toMatchObject({ status: 400, details: [{ path: "hours" }] });
      for (const run of [
        (context: { db: Database }) => getReceptionistHoursForApi(context, caller, other.leasingId),
        (context: { db: Database }) => replaceReceptionistHoursForApi(context, caller, other.leasingId, { hours: [saturday] }),
        (context: { db: Database }) => deleteReceptionistHoursForApi(context, caller, other.leasingId),
        (context: { db: Database }) => getReceptionistHoursForApi(context, caller, "not-a-receptionist"),
      ]) {
        expect(await refused(tx, run)).toMatchObject({ status: 404, code: "not_found" });
      }

      await owner(tx, maple, (actor) => archiveReceptionistInTransaction(tx, { ...actor, receptionistId: maple.leasingId }));
      expect(await refused(tx, (context) => replaceReceptionistHoursForApi(context, caller, maple.leasingId, { hours: [saturday] }))).toMatchObject({ status: 409, code: "conflict", message: "Restore the receptionist before changing its opening hours." });
      expect(await refused(tx, (context) => deleteReceptionistHoursForApi(context, caller, maple.leasingId))).toMatchObject({ status: 409, code: "conflict" });
      // An archived receptionist's hours can still be read.
      expect(await api(tx, (context) => getReceptionistHoursForApi(context, caller, maple.leasingId))).toEqual({ own: false, hours: [] });
      expect(await tx.select().from(receptionistHours).where(eq(receptionistHours.businessId, maple.businessId))).toEqual([]);
    });
  });

  it("keeps a receptionist's own week when it becomes the default, which answers with the business's hours meanwhile", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      await openWeekdays(tx, maple);
      const caller = keyOf(maple);
      await api(tx, (context) => replaceReceptionistHoursForApi(context, caller, maple.leasingId, { hours: [saturday, sunday] }));
      await owner(tx, maple, (actor) => makeDefaultReceptionistInTransaction(tx, { ...actor, receptionistId: maple.leasingId }));

      // The default answers for the business, so the API reads it the business's week, and shows no week of its own.
      expect(await api(tx, (context) => getReceptionistHoursForApi(context, caller, maple.leasingId))).toEqual({ own: false, hours: weekdays });
      expect((await api(tx, (context) => getReceptionistProfileForApi(context, caller, maple.leasingId))).hours).toBeNull();
      const listed = await api(tx, (context) => listReceptionistsForApi(context, caller));
      expect(listed.map((row) => apiReceptionistProfileSchema.parse(row).hours)).toEqual([null, null]);
      expect(await refused(tx, (context) => replaceReceptionistHoursForApi(context, caller, maple.leasingId, { hours: [saturday] }))).toMatchObject({ status: 409, code: "conflict" });
      // Its week stays saved, for when another receptionist becomes the default.
      expect(await tx.select({ dayOfWeek: receptionistHours.dayOfWeek }).from(receptionistHours).where(eq(receptionistHours.receptionistId, maple.leasingId)).orderBy(receptionistHours.dayOfWeek)).toEqual([{ dayOfWeek: 0 }, { dayOfWeek: 6 }]);
      await owner(tx, maple, (actor) => makeDefaultReceptionistInTransaction(tx, { ...actor, receptionistId: maple.mainId }));
      expect(await api(tx, (context) => getReceptionistHoursForApi(context, caller, maple.leasingId))).toEqual({ own: true, hours: [sunday, saturday] });
    });
  });
});
