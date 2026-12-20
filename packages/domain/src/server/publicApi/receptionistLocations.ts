import { and, eq } from "drizzle-orm";

import { receptionistProfiles, type DatabaseTransaction } from "@lobbystack/db";
import { apiReceptionistLocationFieldOf, isUuid, receptionistLocationFromApi, receptionistsAreListings, type ApiReceptionistLocation, type ApiReceptionistLocationUpdate, type ReceptionistLocationFields } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { deleteReceptionistLocationInTransaction, loadReceptionistLocationInTransaction, saveReceptionistLocationInTransaction } from "../receptionistLocations";
import { conflict, invalidRequest, notFound, PublicApiError } from "./errors";
import { audit, callerAudit, inBusiness, type ApiCaller } from "./operations";
import { serializeReceptionistLocation } from "./receptionistLocationResources";

// A receptionist's location in the v1 API
// (docs/features/receptionists.md#give-each-receptionist-its-location): GET,
// PATCH and DELETE /receptionists/{receptionist_id}/location, and MCP's
// update_receptionist_location. Every change goes through the dashboard's own
// functions, so the API is refused where the dialog is, with the field named.

/** The receptionist the path names, archived ones too, or a 404 when the business has none by that id. */
async function requireReceptionist(tx: DatabaseTransaction, businessId: string, receptionistId: string): Promise<string> {
  const id = receptionistId.toLowerCase();
  if (!isUuid(id)) throw notFound("Receptionist");
  const [row] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.id, id)))
    .limit(1);
  if (!row) throw notFound("Receptionist");
  return row.id;
}

/**
 * A location the dashboard's functions refuse, as the v1 API words it: a 400
 * naming its field and the reason in details, or, for a listing's address,
 * which can't be removed, a 409 naming the street, with code listing_address.
 * prefix goes before the field where the location is part of a larger body,
 * such as location. on POST /receptionists. Null for any other error.
 */
export function locationApiError(error: unknown, prefix = ""): PublicApiError | null {
  if (!(error instanceof Error)) return null;
  const { status, code, field } = error as { status?: unknown; code?: unknown; field?: unknown };
  if ((status !== 400 && status !== 409) || typeof code !== "string" || !code.startsWith("location_")) return null;
  const path = typeof field === "string" ? apiReceptionistLocationFieldOf[field as keyof ReceptionistLocationFields] : undefined;
  const details = path ? [{ path: `${prefix}${path}`, message: error.message, code: code.slice("location_".length) }] : undefined;
  return status === 400 ? new PublicApiError(400, "invalid_request", error.message, details) : new PublicApiError(409, "conflict", error.message, details);
}

/** The dashboard's refusals as the v1 API words them: a location's as locationApiError, the receptionist missing a 404 and an archived one a 409. */
async function asApiErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const located = locationApiError(error);
    if (located) throw located;
    if (!(error instanceof Error)) throw error;
    const { status } = error as { status?: unknown };
    if (status === 404) throw notFound("Receptionist");
    if (status === 409) throw conflict(error.message);
    if (status === 400) throw invalidRequest(error.message);
    throw error;
  }
}

/**
 * The receptionist's own location, archived receptionists' too. A 404 when it
 * has none, saying what it gives instead: the business page's address, or,
 * where receptionists are listings (the brand's by default), nothing.
 */
export async function getReceptionistLocationForApi(context: DomainContext, caller: ApiCaller, receptionistId: string, options: { listings?: boolean } = {}): Promise<ApiReceptionistLocation> {
  return await inBusiness(context, caller, async (tx) => {
    const id = await requireReceptionist(tx, caller.businessId, receptionistId);
    const location = await loadReceptionistLocationInTransaction(tx, { businessId: caller.businessId, receptionistId: id });
    if (!location) {
      throw new PublicApiError(404, "not_found", (options.listings ?? receptionistsAreListings())
        ? "This listing has no location of its own, so it gives no address."
        : "This receptionist has no location of its own: it gives the business page's address while the page is published.");
    }
    return serializeReceptionistLocation(location);
  });
}

/**
 * Gives the receptionist a location, or changes the fields sent. A change that
 * leaves every value as it was writes nothing, so a retry is safe.
 */
export async function updateReceptionistLocationForApi(context: DomainContext, caller: ApiCaller, receptionistId: string, input: ApiReceptionistLocationUpdate): Promise<ApiReceptionistLocation> {
  const patch = receptionistLocationFromApi(input);
  if (!Object.keys(patch).length) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    const id = await requireReceptionist(tx, caller.businessId, receptionistId);
    const saved = await asApiErrors(() => saveReceptionistLocationInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, receptionistId: id, patch }));
    if (saved.fields.length) await audit(tx, caller, { eventType: "api.receptionist_location.saved", entityType: "receptionist", entityId: id, payload: { fields: [...saved.fields].sort(), created: saved.created } });
    return serializeReceptionistLocation(saved.location);
  });
}

/**
 * Removes the receptionist's location; one without a location is answered the
 * same, so a retry is safe. Where receptionists are listings, a listing's
 * location stays: a 409 (deleteReceptionistLocationInTransaction).
 */
export async function deleteReceptionistLocationForApi(context: DomainContext, caller: ApiCaller, receptionistId: string, options: { listings?: boolean } = {}): Promise<{ id: string; deleted: true }> {
  return await inBusiness(context, caller, async (tx) => {
    const id = await requireReceptionist(tx, caller.businessId, receptionistId);
    const removed = await asApiErrors(() => deleteReceptionistLocationInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, receptionistId: id, ...options }));
    if (removed) await audit(tx, caller, { eventType: "api.receptionist_location.removed", entityType: "receptionist", entityId: id });
    return { id, deleted: true };
  });
}
