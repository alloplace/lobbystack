import { and, asc, eq, inArray } from "drizzle-orm";

import { auditLogs, enqueueOutbox, receptionistHours, receptionistProfiles, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, type HoursWindow } from "@lobbystack/shared";

import { normalizeHoursWindows, sameHoursWindows } from "../hours";
import { failure } from "./requestHelpers";

// A receptionist's own opening hours (migration 0182), such as a store open on
// Saturdays that the office isn't. A receptionist without rows keeps the
// business's hours. The default receptionist always keeps the business's: it
// answers for the business, so it can't have hours of its own, and rows it had
// from before it became the default stay unused while it is. Closures stay the
// business's. The snapshot gives each other receptionist its hours, so its
// chats and calls follow them, and bookings from its calls are checked against
// them (receptionistBookingHoursInTransaction). Callers authorize: reading is
// for anyone on the team, every change for owners and admins.

const window = { receptionistId: receptionistHours.receptionistId, dayOfWeek: receptionistHours.dayOfWeek, openMinutes: receptionistHours.openMinutes, closeMinutes: receptionistHours.closeMinutes };

/** Each receptionist's own hours that it has, by its id, sorted by day and opening time. receptionistIds narrows them. */
export async function loadReceptionistHoursInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistIds?: readonly string[] }): Promise<Map<string, HoursWindow[]>> {
  if (input.receptionistIds && !input.receptionistIds.length) return new Map();
  const rows = await tx.select(window).from(receptionistHours)
    .where(and(eq(receptionistHours.businessId, input.businessId), input.receptionistIds ? inArray(receptionistHours.receptionistId, [...input.receptionistIds]) : undefined))
    .orderBy(asc(receptionistHours.receptionistId), asc(receptionistHours.dayOfWeek), asc(receptionistHours.openMinutes));
  const hours = new Map<string, HoursWindow[]>();
  for (const { receptionistId, ...rest } of rows) hours.set(receptionistId, [...(hours.get(receptionistId) ?? []), rest]);
  return hours;
}

/**
 * The hours a booking made by a receptionist's call or chat must fit: its own,
 * while it is active, not archived and not the default; null for the
 * business's, as for an id the business doesn't have.
 */
export async function receptionistBookingHoursInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string }): Promise<HoursWindow[] | null> {
  if (!isUuid(input.receptionistId)) return null;
  const [answering] = await tx.select({ isDefault: receptionistProfiles.isDefault, status: receptionistProfiles.status, archivedAt: receptionistProfiles.archivedAt }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, input.businessId), eq(receptionistProfiles.id, input.receptionistId.toLowerCase())))
    .limit(1);
  if (!answering || answering.isDefault || answering.status === "paused" || answering.archivedAt) return null;
  return (await loadReceptionistHoursInTransaction(tx, { businessId: input.businessId, receptionistIds: [input.receptionistId.toLowerCase()] })).get(input.receptionistId.toLowerCase()) ?? null;
}

const notFound = () => failure("Receptionist not found.", 404, "receptionist_not_found");

/** Holds the receptionist while its hours change, so two saves can't interleave. */
async function lockReceptionist(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string }): Promise<{ id: string; isDefault: boolean }> {
  if (!isUuid(input.receptionistId)) throw notFound();
  const [row] = await tx.select({ id: receptionistProfiles.id, isDefault: receptionistProfiles.isDefault, archivedAt: receptionistProfiles.archivedAt }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, input.businessId), eq(receptionistProfiles.id, input.receptionistId.toLowerCase())))
    .limit(1)
    .for("update");
  if (!row) throw notFound();
  if (row.archivedAt) throw failure("Restore the receptionist before changing its opening hours.", 409, "receptionist_archived");
  return { id: row.id, isDefault: row.isDefault };
}

export type ReceptionistHoursSave = {
  /** Its own hours as saved, sorted; null when it keeps the business's. */
  hours: HoursWindow[] | null;
  /** Whether the save changed them. */
  changed: boolean;
};

/**
 * Sets a receptionist's own weekly hours, replacing any it had, or with null
 * or an empty week clears them, so it keeps the business's hours again. A 400
 * coded invalid_hours for windows that aren't a week (a day outside 0 to 6, a
 * window that doesn't close after it opens by midnight, overlapping windows,
 * more than four a day), 404 for a receptionist the business doesn't have,
 * 409 for an archived one, and 409 coded receptionist_default_hours for hours
 * of the default's own. A save that changes nothing writes nothing.
 * snapshot: false leaves the snapshot refresh to a caller that queues its own.
 */
export async function saveReceptionistHoursInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; receptionistId: string; hours: ReadonlyArray<HoursWindow> | null; snapshot?: boolean },
): Promise<ReceptionistHoursSave> {
  const { businessId } = input;
  const receptionist = await lockReceptionist(tx, input);
  let hours: HoursWindow[] | null = null;
  if (input.hours?.length) {
    // First, so a client fixing a window it couldn't have isn't sent on to this.
    if (receptionist.isDefault) throw failure("The default receptionist answers for the business, so it keeps the business's opening hours. Change those in AI settings.", 409, "receptionist_default_hours");
    try {
      hours = normalizeHoursWindows(input.hours);
    } catch (error) {
      throw failure(error instanceof Error ? error.message : "Those opening hours aren't a week.", 400, "invalid_hours");
    }
  }
  const current = (await loadReceptionistHoursInTransaction(tx, { businessId, receptionistIds: [receptionist.id] })).get(receptionist.id) ?? [];
  if (sameHoursWindows(current, hours ?? [])) return { hours, changed: false };

  await tx.delete(receptionistHours).where(and(eq(receptionistHours.businessId, businessId), eq(receptionistHours.receptionistId, receptionist.id)));
  if (hours) await tx.insert(receptionistHours).values(hours.map((entry) => ({ businessId, receptionistId: receptionist.id, ...entry })));
  await tx.insert(auditLogs).values({
    businessId,
    ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
    eventType: hours ? "receptionist.hours_saved" : "receptionist.hours_removed",
    entityType: "receptionist",
    entityId: receptionist.id,
    payload: hours ? { hours } : {},
  });
  // The snapshot gives each receptionist its hours, so a change refreshes it, as any receptionist change does.
  if (input.snapshot !== false) {
    const reason = hours ? "receptionist_hours_saved" : "receptionist_hours_removed";
    await enqueueOutbox(tx, {
      topic: "snapshot.refresh",
      businessId,
      aggregateType: "receptionist_profile",
      aggregateId: receptionist.id,
      dedupeKey: `snapshot:${businessId}:receptionists:${reason}:${receptionist.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
      payload: { businessId, reason },
    });
  }
  return { hours, changed: true };
}
