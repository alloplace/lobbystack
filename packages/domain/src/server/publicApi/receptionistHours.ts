import { and, asc, eq } from "drizzle-orm";

import { businessHours, receptionistProfiles, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, type ApiReceptionistHours, type ApiReceptionistHoursUpdate } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { loadReceptionistHoursInTransaction, saveReceptionistHoursInTransaction } from "../receptionistHours";
import { conflict, invalidRequest, notFound } from "./errors";
import { audit, callerAudit, inBusiness, type ApiCaller } from "./operations";
import { hoursWindowsFromApi, serializeHoursWindows } from "./hoursResources";

// A receptionist's own opening hours in the v1 API
// (docs/features/receptionists.md#give-a-receptionist-its-own-opening-hours):
// GET, PATCH and DELETE /receptionists/{receptionist_id}/hours, and MCP's
// update_receptionist_hours. PATCH replaces the whole week, as PATCH /business
// does with the business's hours. Every change goes through the dashboard's
// own function, so the API is refused where the dialog is.

/** The receptionist the path names, archived ones too, or a 404 when the business has none by that id. */
async function receptionistOf(tx: DatabaseTransaction, businessId: string, receptionistId: string): Promise<{ id: string; isDefault: boolean }> {
  const id = receptionistId.toLowerCase();
  if (!isUuid(id)) throw notFound("Receptionist");
  const [row] = await tx.select({ id: receptionistProfiles.id, isDefault: receptionistProfiles.isDefault }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.id, id)))
    .limit(1);
  if (!row) throw notFound("Receptionist");
  return row;
}

/** The dashboard's refusals as the v1 API words them: windows that aren't a week a 400 on hours, the default's own week and an archived receptionist a 409. */
async function asApiErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const { status } = error as { status?: unknown };
    if (status === 400) throw invalidRequest(error.message, [{ path: "hours", message: error.message }]);
    if (status === 404) throw notFound("Receptionist");
    if (status === 409) throw conflict(error.message);
    throw error;
  }
}

/**
 * The week the receptionist answers by: its own hours, with own true, or the
 * business's, with own false, as for the default receptionist, which always
 * keeps the business's. Archived receptionists' too.
 */
export async function getReceptionistHoursForApi(context: DomainContext, caller: ApiCaller, receptionistId: string): Promise<ApiReceptionistHours> {
  return await inBusiness(context, caller, async (tx) => {
    const receptionist = await receptionistOf(tx, caller.businessId, receptionistId);
    const own = receptionist.isDefault ? undefined : (await loadReceptionistHoursInTransaction(tx, { businessId: caller.businessId, receptionistIds: [receptionist.id] })).get(receptionist.id);
    if (own?.length) return { own: true, hours: serializeHoursWindows(own) };
    const business = await tx.select({ dayOfWeek: businessHours.dayOfWeek, openMinutes: businessHours.openMinutes, closeMinutes: businessHours.closeMinutes }).from(businessHours)
      .where(eq(businessHours.businessId, caller.businessId))
      .orderBy(asc(businessHours.dayOfWeek), asc(businessHours.openMinutes));
    return { own: false, hours: serializeHoursWindows(business) };
  });
}

/**
 * Gives the receptionist a week of its own, replacing any it had. The same
 * week again writes nothing, so a retry is safe. The default receptionist
 * keeps the business's hours: a 409.
 */
export async function replaceReceptionistHoursForApi(context: DomainContext, caller: ApiCaller, receptionistId: string, input: ApiReceptionistHoursUpdate): Promise<ApiReceptionistHours> {
  return await inBusiness(context, caller, async (tx) => {
    const { id } = await receptionistOf(tx, caller.businessId, receptionistId);
    const saved = await asApiErrors(() => saveReceptionistHoursInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, receptionistId: id, hours: hoursWindowsFromApi(input.hours) }));
    if (saved.changed) await audit(tx, caller, { eventType: "api.receptionist_hours.saved", entityType: "receptionist", entityId: id, payload: { windows: saved.hours?.length ?? 0 } });
    return { own: true, hours: serializeHoursWindows(saved.hours ?? []) };
  });
}

/**
 * Takes the receptionist's own week away, so it keeps the business's hours
 * again; one without its own is answered the same, so a retry is safe.
 */
export async function deleteReceptionistHoursForApi(context: DomainContext, caller: ApiCaller, receptionistId: string): Promise<{ id: string; deleted: true }> {
  return await inBusiness(context, caller, async (tx) => {
    const { id } = await receptionistOf(tx, caller.businessId, receptionistId);
    const removed = await asApiErrors(() => saveReceptionistHoursInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, receptionistId: id, hours: null }));
    if (removed.changed) await audit(tx, caller, { eventType: "api.receptionist_hours.removed", entityType: "receptionist", entityId: id });
    return { id, deleted: true };
  });
}
