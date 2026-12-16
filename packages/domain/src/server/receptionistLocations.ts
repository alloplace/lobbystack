import { and, eq, inArray } from "drizzle-orm";

import { auditLogs, businessPublicProfiles, enqueueOutbox, receptionistLocations, receptionistProfiles, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, locationAddress, RECEPTIONIST_LOCATION_FIELDS, type ReceptionistLocationFields, type ReceptionistLocationPatch } from "@lobbystack/shared";

import { receptionistLocationIssues, receptionistLocationRefusal } from "./receptionistInput";
import { failure } from "./requestHelpers";
import { snapshotBusinessAddress } from "./snapshotKnowledge";

// Where each receptionist is: one receptionist_locations row per receptionist
// that has a location (migration 0178), with the address fields a listing uses
// and "About this location", which its chats and calls read before any
// knowledge. The dialog on the AI agents page, the v1 API, MCP, the CLI and
// onboard manifests all write through here. Callers authorize: reading is for
// anyone on the team, every change for owners and admins.

/** A receptionist's location as the dashboard, the API and the snapshot read it. */
export type ReceptionistLocation = ReceptionistLocationFields & { updatedAt: Date };

/** A location's fields as an owner changed them, in the order the dialog shows them. */
export type ReceptionistLocationField = keyof ReceptionistLocationFields;

const columns = {
  receptionistId: receptionistLocations.receptionistId,
  unitNumber: receptionistLocations.unitNumber,
  streetNumber: receptionistLocations.streetNumber,
  streetName: receptionistLocations.streetName,
  city: receptionistLocations.city,
  stateOrProvince: receptionistLocations.stateOrProvince,
  postalCode: receptionistLocations.postalCode,
  countryCode: receptionistLocations.countryCode,
  summary: receptionistLocations.summary,
  updatedAt: receptionistLocations.updatedAt,
};

function locationOf(row: ReceptionistLocation): ReceptionistLocation {
  return {
    unitNumber: row.unitNumber,
    streetNumber: row.streetNumber,
    streetName: row.streetName,
    city: row.city,
    stateOrProvince: row.stateOrProvince,
    postalCode: row.postalCode,
    countryCode: row.countryCode,
    summary: row.summary,
    updatedAt: row.updatedAt,
  };
}

/** The locations of the business's receptionists, or of the ones named, by receptionist id. Receptionists without one aren't in it. */
export async function loadReceptionistLocationsInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistIds?: readonly string[] }): Promise<Map<string, ReceptionistLocation>> {
  if (input.receptionistIds && !input.receptionistIds.length) return new Map();
  const rows = await tx.select(columns).from(receptionistLocations)
    .where(and(eq(receptionistLocations.businessId, input.businessId), input.receptionistIds ? inArray(receptionistLocations.receptionistId, [...input.receptionistIds]) : undefined));
  return new Map(rows.map((row) => [row.receptionistId, locationOf(row)]));
}

/** Each receptionist's own street with its number, for the QR signs that name it; only locations with a street. */
export async function receptionistStreetsInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<Map<string, string>> {
  const streets = new Map<string, string>();
  for (const [receptionistId, location] of await loadReceptionistLocationsInTransaction(tx, input)) {
    const street = locationAddress(location).line1;
    if (street) streets.set(receptionistId, street);
  }
  return streets;
}

/** One receptionist's location, or null when it has none. */
export async function loadReceptionistLocationInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string }): Promise<ReceptionistLocation | null> {
  if (!isUuid(input.receptionistId)) return null;
  return (await loadReceptionistLocationsInTransaction(tx, { businessId: input.businessId, receptionistIds: [input.receptionistId.toLowerCase()] })).get(input.receptionistId.toLowerCase()) ?? null;
}

const notFound = () => failure("Receptionist not found.", 404, "receptionist_not_found");

/** Holds the receptionist while its location changes, so two saves can't interleave. Archived receptionists are restored first. */
async function lockReceptionist(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string }): Promise<{ id: string }> {
  if (!isUuid(input.receptionistId)) throw notFound();
  const [row] = await tx.select({ id: receptionistProfiles.id, archivedAt: receptionistProfiles.archivedAt }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, input.businessId), eq(receptionistProfiles.id, input.receptionistId.toLowerCase())))
    .limit(1)
    .for("update");
  if (!row) throw notFound();
  if (row.archivedAt) throw failure("Restore the receptionist before changing its location.", 409, "receptionist_archived");
  return { id: row.id };
}

/** The country a receptionist's first location takes when none is sent: the business page's, if it has one. */
/**
 * The business page's address as the receptionists without a location of
 * their own see it: its country, where a new location starts, and whether
 * they give the address, which they do only while the page is published with
 * some of it set.
 */
export type BusinessPageAddress = { countryCode: string | null; published: boolean };

export async function businessPageAddressInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<BusinessPageAddress> {
  const [page] = await tx.select().from(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, input.businessId)).limit(1);
  return { countryCode: page?.countryCode ?? null, published: Boolean(snapshotBusinessAddress(page).businessAddress) };
}

async function queueSnapshotRefresh(tx: DatabaseTransaction, businessId: string, receptionistId: string, reason: string): Promise<void> {
  // The snapshot gives each receptionist its location, so a change refreshes it, as any receptionist change does.
  await enqueueOutbox(tx, {
    topic: "snapshot.refresh",
    businessId,
    aggregateType: "receptionist_profile",
    aggregateId: receptionistId,
    dedupeKey: `snapshot:${businessId}:receptionists:${reason}:${receptionistId}:${Date.now()}`,
    payload: { businessId, reason },
  });
}

const emptyLocation = (countryCode: string): ReceptionistLocationFields => ({ unitNumber: null, streetNumber: null, streetName: null, city: null, stateOrProvince: null, postalCode: null, countryCode, summary: null });

export type ReceptionistLocationSave = {
  location: ReceptionistLocation;
  /** Whether the receptionist had no location before. */
  created: boolean;
  /** The fields whose stored value changed; none when the save changed nothing. */
  fields: ReceptionistLocationField[];
};

/**
 * Saves a receptionist's location: creates it, or changes only the fields the
 * patch sends, so a summary update from Zapier leaves the address alone. A
 * first location without a country takes the business page's, else is
 * refused. A 400 coded location_<issue> for a location that can't be saved,
 * 404 for a receptionist the business doesn't have, 409 for an archived one.
 * A save that changes nothing writes nothing. snapshot: false leaves the
 * snapshot refresh to a caller that queues its own.
 */
export async function saveReceptionistLocationInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; receptionistId: string; patch: ReceptionistLocationPatch; snapshot?: boolean },
): Promise<ReceptionistLocationSave> {
  const { businessId } = input;
  const receptionist = await lockReceptionist(tx, input);
  const [current] = await tx.select(columns).from(receptionistLocations)
    .where(and(eq(receptionistLocations.businessId, businessId), eq(receptionistLocations.receptionistId, receptionist.id)))
    .limit(1);
  const country = input.patch.countryCode ?? current?.countryCode ?? (await businessPageAddressInTransaction(tx, { businessId })).countryCode;
  if (!country) throw failure("Choose the country the receptionist is in.", 400, "location_country");
  const before = current ? locationOf(current) : emptyLocation(country);
  const merged: ReceptionistLocationFields = { ...before, countryCode: country };
  for (const field of RECEPTIONIST_LOCATION_FIELDS) {
    const value = input.patch[field];
    if (value !== undefined) Object.assign(merged, { [field]: value });
  }
  const { location, issues } = receptionistLocationIssues(merged);
  if (issues[0]) throw receptionistLocationRefusal(issues[0]);
  const fields = RECEPTIONIST_LOCATION_FIELDS.filter((field) => (current ? location[field] !== before[field] : location[field] !== null));
  if (current && !fields.length) return { location: locationOf(current), created: false, fields: [] };

  const now = new Date();
  const values = Object.fromEntries(RECEPTIONIST_LOCATION_FIELDS.map((field) => [field, location[field]])) as ReceptionistLocationFields;
  const [saved] = await tx.insert(receptionistLocations).values({ receptionistId: receptionist.id, businessId, ...values, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: receptionistLocations.receptionistId, set: { ...values, updatedAt: now } })
    .returning(columns);
  if (!saved) throw new Error("The location could not be saved.");
  await tx.insert(auditLogs).values({
    businessId,
    ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
    eventType: "receptionist.location_saved",
    entityType: "receptionist",
    entityId: receptionist.id,
    payload: { fields: [...fields].sort(), created: !current },
  });
  if (input.snapshot !== false) await queueSnapshotRefresh(tx, businessId, receptionist.id, "receptionist_location_saved");
  return { location: locationOf(saved), created: !current, fields };
}

/**
 * Removes a receptionist's location: its chats, calls and page then use the
 * business page's address, as before it had one. Whether it had one. A 404 for
 * a receptionist the business doesn't have, 409 for an archived one.
 */
export async function deleteReceptionistLocationInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; receptionistId: string; snapshot?: boolean },
): Promise<boolean> {
  const { businessId } = input;
  const receptionist = await lockReceptionist(tx, input);
  const removed = await tx.delete(receptionistLocations)
    .where(and(eq(receptionistLocations.businessId, businessId), eq(receptionistLocations.receptionistId, receptionist.id)))
    .returning({ receptionistId: receptionistLocations.receptionistId });
  if (!removed.length) return false;
  await tx.insert(auditLogs).values({
    businessId,
    ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
    eventType: "receptionist.location_removed",
    entityType: "receptionist",
    entityId: receptionist.id,
    payload: {},
  });
  if (input.snapshot !== false) await queueSnapshotRefresh(tx, businessId, receptionist.id, "receptionist_location_removed");
  return true;
}
