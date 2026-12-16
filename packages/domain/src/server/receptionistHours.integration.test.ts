import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { afterAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  billingAccounts,
  businessContextSnapshots,
  businessHours,
  createDatabaseClient,
  outboxMessages,
  receptionistHours,
  receptionistProfiles,
  rlsContextStatement,
  services,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import type { BusinessContextSnapshot, HoursWindow } from "@lobbystack/shared";

import { snapshotForReceptionist } from "../snapshot";
import { bookAppointment, checkAvailability, rescheduleAppointmentInTransaction } from "./booking";
import { refreshBusinessSnapshot } from "./knowledge";
import { findOpenings } from "./receptionistActions";
import { loadReceptionistHoursInTransaction, receptionistBookingHoursInTransaction, saveReceptionistHoursInTransaction } from "./receptionistHours";
import { archiveReceptionistInTransaction, createReceptionistInTransaction, makeDefaultReceptionistInTransaction, setReceptionistStatusInTransaction, updateReceptionistInTransaction } from "./receptionists";
import { createBusiness } from "./tenancy";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Receptionist hours integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

async function as(tx: DatabaseTransaction, role: "lobbystack_app" | "lobbystack_worker" | null) {
  await tx.execute(sql`reset role`);
  if (role) await tx.execute(sql.raw(`set local role ${role}`));
}

/** Acts as the business's owner in the dashboard: the app role under the business's row level security. */
async function asOwner(tx: DatabaseTransaction, input: { userId: string; businessId: string }) {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: input.userId, businessId: input.businessId, actorType: "operator" }));
}

/** Acts as the worker answering the business's calls and chats. */
async function asWorker(tx: DatabaseTransaction, businessId: string) {
  await as(tx, "lobbystack_worker");
  await tx.execute(rlsContextStatement({ businessId, actorType: "worker" }));
}

/** Runs a step that should fail in a savepoint, so the transaction goes on after it. */
async function refusal(tx: DatabaseTransaction, run: (inner: DatabaseTransaction) => Promise<unknown>): Promise<unknown> {
  return await tx.transaction(async (inner) => { await run(inner); }).then(() => null, (error: unknown) => error);
}

const TIMEZONE = "America/Vancouver";
/** The business: Monday to Friday, 9:00 to 17:00. */
const weekdays: HoursWindow[] = [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, openMinutes: 540, closeMinutes: 1020 }));
/** The store: Saturday, 10:00 to 14:00, when the business is closed. */
const saturday: HoursWindow[] = [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }];
const sundayNoon = { dayOfWeek: 0, openMinutes: 720, closeMinutes: 960 };

/** The first given weekday (Luxon's: 1 is Monday, 7 Sunday) at least two days ahead, at the hour in the business's time zone. */
function next(weekday: number, hour: number): string {
  let day = DateTime.now().setZone(TIMEZONE).plus({ days: 2 }).startOf("day");
  while (day.weekday !== weekday) day = day.plus({ days: 1 });
  return day.set({ hour }).toUTC().toISO()!;
}

/** A business on Pro, open on weekdays, with one 30-minute service its stand-in staff member takes. */
async function seedBusiness(tx: DatabaseTransaction, name = "Sample Realty") {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const { businessId } = await createBusiness({ db: tx as unknown as Database }, { userId, name, timezone: TIMEZONE, businessType: "real_estate", deploymentMode: "cloud" });
  await as(tx, null);
  // Pro, so a test can add receptionists.
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  await tx.delete(businessHours).where(eq(businessHours.businessId, businessId));
  await tx.insert(businessHours).values(weekdays.map((window) => ({ businessId, ...window })));
  const [service] = await tx.insert(services).values({ businessId, name: "Showing", slug: "showing", durationMinutes: 30 }).returning({ id: services.id });
  const [frontDesk] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  return { userId, businessId, frontDeskId: frontDesk!.id, serviceId: service!.id };
}

async function auditRows(tx: DatabaseTransaction, businessId: string, eventType: string) {
  await as(tx, null);
  return await tx.select({ actorUserId: auditLogs.actorUserId, entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs)
    .where(and(eq(auditLogs.businessId, businessId), eq(auditLogs.eventType, eventType)));
}

async function snapshotRefreshes(tx: DatabaseTransaction, businessId: string, prefix = "receptionist_hours") {
  await as(tx, null);
  return (await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "snapshot.refresh"))))
    .map((row) => (row.payload as { reason?: string }).reason)
    .filter((reason) => reason?.startsWith(prefix));
}

describe.skipIf(!testUrl)("receptionist hours against PostgreSQL under RLS", () => {
  it("saves a receptionist's own hours in order, replaces them, writes nothing for the same week, and clears them back to the business's", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const store = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store" } });

      const first = await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, hours: [...saturday, sundayNoon] });
      expect(first).toEqual({ hours: [sundayNoon, ...saturday], changed: true });
      // The same week again, in another order and from the API's spelling of the id, changes nothing.
      expect(await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: null, receptionistId: store.id.toUpperCase(), hours: [sundayNoon, ...saturday] })).toEqual({ hours: [sundayNoon, ...saturday], changed: false });
      expect(await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, hours: saturday })).toEqual({ hours: saturday, changed: true });
      expect((await loadReceptionistHoursInTransaction(tx, { businessId })).get(store.id)).toEqual(saturday);

      expect(await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, hours: null })).toEqual({ hours: null, changed: true });
      expect((await loadReceptionistHoursInTransaction(tx, { businessId })).has(store.id)).toBe(false);
      // An empty week is no hours of its own either, and there's nothing left to clear.
      expect(await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, hours: [] })).toEqual({ hours: null, changed: false });

      const saved = await auditRows(tx, businessId, "receptionist.hours_saved");
      expect(saved.map((row) => row.payload)).toEqual(expect.arrayContaining([{ hours: [sundayNoon, ...saturday] }, { hours: saturday }]));
      expect(saved).toHaveLength(2);
      expect(saved.every((row) => row.entityId === store.id && row.actorUserId === userId)).toBe(true);
      expect(await auditRows(tx, businessId, "receptionist.hours_removed")).toEqual([{ actorUserId: userId, entityId: store.id, payload: {} }]);
      expect((await snapshotRefreshes(tx, businessId)).sort()).toEqual(["receptionist_hours_removed", "receptionist_hours_saved", "receptionist_hours_saved"]);
    });
  });

  it("saves hours with the dialog's add and change, refreshing once with the rest, clears them with null, and refuses the default's", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const store = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Harbour desk", hours: saturday } });
      expect((await loadReceptionistHoursInTransaction(tx, { businessId })).get(store.id)).toEqual(saturday);
      expect(await auditRows(tx, businessId, "receptionist.hours_saved")).toEqual([expect.objectContaining({ actorUserId: userId, entityId: store.id })]);

      await asOwner(tx, { userId, businessId });
      const week = [sundayNoon, ...saturday];
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, patch: { hours: week } });
      expect((await loadReceptionistHoursInTransaction(tx, { businessId })).get(store.id)).toEqual(week);
      // Hours alone are a change the snapshot hears of, as the save's own refresh, never a second one.
      expect(await snapshotRefreshes(tx, businessId, "receptionist_updated")).toHaveLength(1);
      expect(await snapshotRefreshes(tx, businessId)).toEqual([]);

      // The same week writes nothing.
      await asOwner(tx, { userId, businessId });
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, patch: { hours: [...week] } });
      expect(await auditRows(tx, businessId, "receptionist.hours_saved")).toHaveLength(2);

      await asOwner(tx, { userId, businessId });
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, patch: { hours: null } });
      expect((await loadReceptionistHoursInTransaction(tx, { businessId })).has(store.id)).toBe(false);
      expect(await auditRows(tx, businessId, "receptionist.hours_removed")).toHaveLength(1);

      // The default answers for the business: its own hours are refused, and the rest of the save with them.
      await asOwner(tx, { userId, businessId });
      expect(await refusal(tx, async (inner) => await updateReceptionistInTransaction(inner, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { name: "Main desk", hours: saturday } })))
        .toMatchObject({ status: 409, code: "receptionist_default_hours" });
      await as(tx, null);
      expect((await tx.select({ name: receptionistProfiles.name }).from(receptionistProfiles).where(eq(receptionistProfiles.id, frontDeskId)))[0]?.name).not.toBe("Main desk");
      // Null, which the dialog never sends for it, changes nothing.
      await asOwner(tx, { userId, businessId });
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { hours: null } });
      expect((await loadReceptionistHoursInTransaction(tx, { businessId })).has(frontDeskId)).toBe(false);
    });
  });

  it("refuses the default receptionist's own hours, an archived receptionist, another business's, and a week that isn't one", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      const other = await seedBusiness(tx, "Other Realty");
      await asOwner(tx, { userId, businessId });
      const store = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store" } });
      const save = async (receptionistId: string, hours: HoursWindow[] | null) => await refusal(tx, (inner) => saveReceptionistHoursInTransaction(inner, { businessId, actorUserId: userId, receptionistId, hours }));

      // The default answers for the business, so it keeps the business's hours; it has none of its own to clear.
      expect(await save(frontDeskId, saturday)).toMatchObject({ status: 409, code: "receptionist_default_hours" });
      // Even a week it couldn't have: fixing the window would only meet the 409.
      expect(await save(frontDeskId, [{ dayOfWeek: 1, openMinutes: 600, closeMinutes: 500 }])).toMatchObject({ status: 409, code: "receptionist_default_hours" });
      expect(await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, hours: null })).toEqual({ hours: null, changed: false });
      expect(await save(other.frontDeskId, saturday)).toMatchObject({ status: 404, code: "receptionist_not_found" });
      expect(await save("not-a-receptionist", saturday)).toMatchObject({ status: 404, code: "receptionist_not_found" });
      expect(await save(store.id, [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 540 }])).toMatchObject({ status: 400, code: "invalid_hours", message: "Closing time must be after opening time." });
      expect(await save(store.id, [...saturday, { dayOfWeek: 6, openMinutes: 700, closeMinutes: 900 }])).toMatchObject({ status: 400, code: "invalid_hours" });
      expect(await save(store.id, [{ dayOfWeek: 7, openMinutes: 600, closeMinutes: 840 }])).toMatchObject({ status: 400, code: "invalid_hours" });
      await archiveReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id });
      expect(await save(store.id, saturday)).toMatchObject({ status: 409, code: "receptionist_archived" });

      await as(tx, null);
      expect(await tx.select().from(receptionistHours).where(eq(receptionistHours.businessId, businessId))).toEqual([]);
    });
  });

  // The policy's WITH CHECK, not only the domain's lookups, keeps the dashboard's role to its own business's rows.
  it("lets the dashboard's role write only its own business's hours, by row security's check", async () => {
    await rollbackTest(async (tx) => {
      const owner = await seedBusiness(tx);
      const other = await seedBusiness(tx, "Other Realty");
      await asOwner(tx, owner);
      const store = await createReceptionistInTransaction(tx, { businessId: owner.businessId, actorUserId: owner.userId, receptionist: { name: "Gastown store" } });
      await asOwner(tx, other);
      const theirs = await createReceptionistInTransaction(tx, { businessId: other.businessId, actorUserId: other.userId, receptionist: { name: "Kitsilano store" } });
      const rowSecurity = expect.objectContaining({ cause: expect.objectContaining({ code: "42501" }) });
      await asOwner(tx, owner);
      const insert = async (values: { businessId: string; receptionistId: string }) => await refusal(tx, (inner) => inner.insert(receptionistHours).values({ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840, ...values }));
      expect(await insert({ businessId: owner.businessId, receptionistId: store.id })).toBeNull();
      expect(await insert({ businessId: other.businessId, receptionistId: theirs.id })).toEqual(rowSecurity);
      expect(await refusal(tx, (inner) => inner.update(receptionistHours).set({ businessId: other.businessId, receptionistId: theirs.id }).where(eq(receptionistHours.receptionistId, store.id)))).toEqual(rowSecurity);
      await as(tx, null);
      await tx.insert(receptionistHours).values({ businessId: other.businessId, receptionistId: theirs.id, dayOfWeek: 0, openMinutes: 600, closeMinutes: 840 });
      await asOwner(tx, owner);
      expect(await tx.update(receptionistHours).set({ closeMinutes: 900 }).where(eq(receptionistHours.businessId, other.businessId)).returning()).toEqual([]);
      expect(await tx.delete(receptionistHours).where(eq(receptionistHours.businessId, other.businessId)).returning()).toEqual([]);
      await as(tx, null);
      expect(await tx.select({ closeMinutes: receptionistHours.closeMinutes }).from(receptionistHours).where(eq(receptionistHours.businessId, other.businessId))).toEqual([{ closeMinutes: 840 }]);
    });
  });

  it("keeps rows the database can't use out of the table: a window that isn't one, and another business's receptionist", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId } = await seedBusiness(tx);
      const other = await seedBusiness(tx, "Other Realty");
      await asOwner(tx, { userId, businessId });
      const store = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store" } });
      await as(tx, null);
      const insert = async (values: Partial<typeof receptionistHours.$inferInsert>) => await refusal(tx, (inner) => inner.insert(receptionistHours).values({ businessId, receptionistId: store.id, dayOfWeek: 6, openMinutes: 600, closeMinutes: 840, ...values }));
      expect(await insert({})).toBeNull();
      // Two windows can't open at the same time on a day, a day is 0 to 6, and a window closes after it opens, by midnight.
      for (const values of [{ closeMinutes: 900 }, { dayOfWeek: 7 }, { openMinutes: 1440, closeMinutes: 1440 }, { openMinutes: 840, closeMinutes: 600 }, { openMinutes: 0, closeMinutes: 1441 }, { openMinutes: 60, businessId: other.businessId }]) {
        expect(await insert(values)).toBeInstanceOf(Error);
      }
    });
  });

  it("gives the snapshot each receptionist's own hours, which its view uses, and never the default's or a paused one's", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const store = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store" } });
      const paused = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Kitsilano store" } });
      await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, hours: saturday });
      await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: paused.id, hours: saturday });
      await setReceptionistStatusInTransaction(tx, { businessId, actorUserId: userId, receptionistId: paused.id, status: "paused" });
      const snapshot = async () => {
        await as(tx, "lobbystack_worker");
        const version = await refreshBusinessSnapshot({ db: tx as unknown as Database }, { businessId });
        await as(tx, null);
        const [row] = await tx.select({ snapshot: businessContextSnapshots.snapshot }).from(businessContextSnapshots).where(and(eq(businessContextSnapshots.businessId, businessId), eq(businessContextSnapshots.version, version)));
        return row!.snapshot as unknown as BusinessContextSnapshot;
      };

      const stored = await snapshot();
      expect(stored.hours).toEqual(weekdays);
      expect(stored.receptionists?.find((entry) => entry.id === store.id)?.hours).toEqual(saturday);
      expect(stored.receptionists?.find((entry) => entry.id === frontDeskId)).not.toHaveProperty("hours");
      expect(snapshotForReceptionist(stored, store.id).hours).toEqual(saturday);
      expect(snapshotForReceptionist(stored, frontDeskId).hours).toEqual(weekdays);
      // A paused receptionist's number and widget answer as the default, by the business's hours.
      expect(snapshotForReceptionist(stored, paused.id).hours).toEqual(weekdays);

      // Made the default, the store keeps its rows, unused while it answers for the business.
      await asOwner(tx, { userId, businessId });
      await makeDefaultReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id });
      const after = await snapshot();
      expect(after.receptionists?.find((entry) => entry.id === store.id)).not.toHaveProperty("hours");
      expect(snapshotForReceptionist(after, store.id).hours).toEqual(weekdays);
      expect(await tx.select({ id: receptionistHours.receptionistId }).from(receptionistHours).where(eq(receptionistHours.receptionistId, store.id))).toHaveLength(1);
    });
  });

  it("books by the answering receptionist's own hours: inside them while the business is closed, never outside them while it is open", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, serviceId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const store = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store" } });
      await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, hours: saturday });
      const db = tx as unknown as Database;
      const saturdayEleven = next(6, 11);
      const mondayTen = next(1, 10);
      const check = async (startsAt: string, receptionistId?: string) => await checkAvailability({ db }, { businessId, serviceId, startsAt, timezone: TIMEZONE, ...(receptionistId ? { receptionistId } : {}) });

      await asWorker(tx, businessId);
      expect(await receptionistBookingHoursInTransaction(tx, { businessId, receptionistId: store.id })).toEqual(saturday);
      expect((await check(saturdayEleven, store.id)).slots.length).toBeGreaterThan(0);
      expect(await check(saturdayEleven)).toMatchObject({ slots: [], reason: "closed_day" });
      expect(await check(mondayTen, store.id)).toMatchObject({ slots: [], reason: "closed_day" });
      expect((await check(mondayTen)).slots.length).toBeGreaterThan(0);
      expect(await check(next(6, 15), store.id)).toMatchObject({ slots: [], reason: "outside_hours" });

      // The day's openings: the view's hours pick the times, and the receptionist's own hours approve them.
      const date = DateTime.fromISO(saturdayEleven).setZone(TIMEZONE).toISODate()!;
      const found = await findOpenings({ db }, { businessId, serviceName: "Showing", date, timezone: TIMEZONE, hours: saturday, receptionistId: store.id, limit: 2 });
      expect(found).toMatchObject({ ok: true, openings: [{ startsAt: expect.any(String) }, { startsAt: expect.any(String) }] });
      expect(await findOpenings({ db }, { businessId, serviceName: "Showing", date, timezone: TIMEZONE, hours: saturday })).toMatchObject({ ok: true, openings: [], reason: "closed_day" });

      const booked = await bookAppointment({ db }, { businessId, serviceId, startsAt: saturdayEleven, timezone: TIMEZONE, contactPhone: "+16045550100", contactName: "Sam Caller", sourceChannel: "voice", receptionistId: store.id });
      expect(booked.appointmentId).toEqual(expect.any(String));
      await expect(bookAppointment({ db }, { businessId, serviceId, startsAt: mondayTen, timezone: TIMEZONE, contactPhone: "+16045550101", sourceChannel: "voice", receptionistId: store.id })).rejects.toMatchObject({ reason: "closed_day" });

      // A caller on the store's line moves it only inside the store's hours; the team moves it by the business's.
      await asWorker(tx, businessId);
      const move = async (startsAt: string, receptionistId?: string) => await refusal(tx, (inner) => rescheduleAppointmentInTransaction(inner, { businessId, appointmentId: booked.appointmentId, startsAt, change: { source: "caller" }, ...(receptionistId ? { receptionistId } : {}) }));
      expect(await move(mondayTen, store.id)).toMatchObject({ reason: "closed_day" });
      expect(await move(next(6, 12), store.id)).toBeNull();
      expect(await move(mondayTen)).toBeNull();
    });
  });

  it("keeps the business's hours for a paused, archived or default receptionist's bookings", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, serviceId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const store = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store" } });
      const archived = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Old store" } });
      await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, hours: saturday });
      await saveReceptionistHoursInTransaction(tx, { businessId, actorUserId: userId, receptionistId: archived.id, hours: saturday });
      await archiveReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: archived.id });
      await setReceptionistStatusInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, status: "paused" });
      const db = tx as unknown as Database;
      const saturdayEleven = next(6, 11);
      const check = async (receptionistId: string) => await checkAvailability({ db }, { businessId, serviceId, startsAt: saturdayEleven, timezone: TIMEZONE, receptionistId });

      await asWorker(tx, businessId);
      expect(await receptionistBookingHoursInTransaction(tx, { businessId, receptionistId: store.id })).toBeNull();
      expect(await check(store.id)).toMatchObject({ slots: [], reason: "closed_day" });
      expect(await check(archived.id)).toMatchObject({ slots: [], reason: "closed_day" });
      // An id the business doesn't have, or that isn't one, books by the business's hours too.
      expect(await check(randomUUID())).toMatchObject({ slots: [], reason: "closed_day" });
      expect(await check("not-a-receptionist")).toMatchObject({ slots: [], reason: "closed_day" });

      await asOwner(tx, { userId, businessId });
      await setReceptionistStatusInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id, status: "active" });
      await makeDefaultReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: store.id });
      await asWorker(tx, businessId);
      expect(await receptionistBookingHoursInTransaction(tx, { businessId, receptionistId: store.id })).toBeNull();
      expect(await check(store.id)).toMatchObject({ slots: [], reason: "closed_day" });
    });
  });
});
