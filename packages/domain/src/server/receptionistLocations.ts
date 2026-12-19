import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { MAX_ARCHIVED_RECEPTIONISTS_IN_SNAPSHOT } from "@lobbystack/contracts";
import { auditLogs, businessPublicProfiles, enqueueOutbox, receptionistLocations, receptionistProfiles, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, listingAddressIssue, locationAddress, locationAddressKey, locationFromSignUpAddress, locationPlace, NO_LISTING_DETAILS, RECEPTIONIST_LOCATION_FIELDS, receptionistsAreListings, type ArchivedReceptionist, type ListingStandardStatus, type LivingAreaUnits, type ReceptionistLocationFields, type ReceptionistLocationPatch } from "@lobbystack/shared";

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
  listPrice: receptionistLocations.listPrice,
  listPriceCurrency: receptionistLocations.listPriceCurrency,
  standardStatus: receptionistLocations.standardStatus,
  bedroomsTotal: receptionistLocations.bedroomsTotal,
  bathroomsTotalInteger: receptionistLocations.bathroomsTotalInteger,
  livingArea: receptionistLocations.livingArea,
  livingAreaUnits: receptionistLocations.livingAreaUnits,
  yearBuilt: receptionistLocations.yearBuilt,
  listingId: receptionistLocations.listingId,
  updatedAt: receptionistLocations.updatedAt,
};

/** A row as the table gives it: the database checks the status and units, so they read as the shared types. */
type LocationRow = Omit<ReceptionistLocation, "standardStatus" | "livingAreaUnits"> & { standardStatus: string | null; livingAreaUnits: string | null };

function locationOf(row: LocationRow): ReceptionistLocation {
  return {
    unitNumber: row.unitNumber,
    streetNumber: row.streetNumber,
    streetName: row.streetName,
    city: row.city,
    stateOrProvince: row.stateOrProvince,
    postalCode: row.postalCode,
    countryCode: row.countryCode,
    summary: row.summary,
    listPrice: row.listPrice,
    listPriceCurrency: row.listPriceCurrency,
    standardStatus: row.standardStatus as ListingStandardStatus | null,
    bedroomsTotal: row.bedroomsTotal,
    bathroomsTotalInteger: row.bathroomsTotalInteger,
    livingArea: row.livingArea,
    livingAreaUnits: row.livingAreaUnits as LivingAreaUnits | null,
    yearBuilt: row.yearBuilt,
    listingId: row.listingId,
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

/**
 * Each receptionist's own street with its number, which QR signs name, and
 * its address key (locationAddressKey), which the receptionist dialog
 * compares to warn about two at the same address; only locations with a
 * street.
 */
export async function receptionistPlacesInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<Map<string, { street: string; addressKey: string }>> {
  const places = new Map<string, { street: string; addressKey: string }>();
  for (const [receptionistId, location] of await loadReceptionistLocationsInTransaction(tx, input)) {
    const street = locationAddress(location).line1;
    const addressKey = locationAddressKey(location);
    if (street && addressKey) places.set(receptionistId, { street, addressKey });
  }
  return places;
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

const emptyLocation = (countryCode: string): ReceptionistLocationFields => ({ unitNumber: null, streetNumber: null, streetName: null, city: null, stateOrProvince: null, postalCode: null, countryCode, summary: null, ...NO_LISTING_DETAILS });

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
  if (!country) throw receptionistLocationRefusal({ field: "countryCode", code: "country", message: "Choose the country the receptionist is in." });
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
 * a receptionist the business doesn't have, 409 for an archived one. Where
 * receptionists are listings (`listings`, the brand's by default), a listing
 * keeps its address: a 409 coded location_listing_address when it has one,
 * and nothing to remove when it has none.
 */
export async function deleteReceptionistLocationInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; receptionistId: string; snapshot?: boolean; listings?: boolean },
): Promise<boolean> {
  const { businessId } = input;
  const receptionist = await lockReceptionist(tx, input);
  if (input.listings ?? receptionistsAreListings()) {
    const [kept] = await tx.select({ receptionistId: receptionistLocations.receptionistId }).from(receptionistLocations)
      .where(and(eq(receptionistLocations.businessId, businessId), eq(receptionistLocations.receptionistId, receptionist.id)))
      .limit(1);
    if (!kept) return false;
    const issue = listingAddressIssue(null)!;
    throw Object.assign(failure(issue.message, 409, `location_${issue.code}`), { field: issue.field });
  }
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

/** The address the first sign-up step saves (fork PR #311): a street line, a postal code and a country. */
export type SignUpAddress = { line1?: string | null; postalCode?: string | null; countryCode?: string | null };

/**
 * Whether a location is still just what the sign-up copy made of an address
 * (locationFromSignUpAddress): no part of it changed since, and nothing was
 * added to it, such as a city, a summary or a listing's details.
 */
function isSignUpCopy(location: ReceptionistLocationFields, address: SignUpAddress | null | undefined): boolean {
  const copy = address ? locationFromSignUpAddress(address) : null;
  return copy !== null && RECEPTIONIST_LOCATION_FIELDS.every((field) => (location[field] ?? null) === (copy[field] ?? null));
}

/**
 * Where receptionists are listings (`listings`, the brand's by default), the
 * address typed on the first sign-up step, which fork PR #311 saves as the
 * business page's (a street line, a postal code and a country), becomes the
 * first listing's own location too (decision 4), so no listing borrows the
 * business address; from then on each is edited on its own. Only into the
 * default receptionist, and only while it has no location, or while its
 * location is still the copy of the address the step saved before
 * (`previous`), so going back to the step to fix the address fixes the
 * listing's too; a location someone changed since stays as it is. Parts the
 * location rules refuse are left out, and an address with no place left
 * copies nothing, so the step never fails on it (locationFromSignUpAddress):
 * clearing the step's address leaves the listing's, since a listing keeps
 * its address. Whether it saved a change. The first step calls it after
 * saving the address (saveBusinessDetailsInTransaction).
 */
export async function copySignUpAddressToFirstListingInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; address: SignUpAddress; previous?: SignUpAddress | null | undefined; listings?: boolean },
): Promise<boolean> {
  if (!(input.listings ?? receptionistsAreListings())) return false;
  const location = locationFromSignUpAddress(input.address);
  if (!location) return false;
  // Held until the save, so a location saved meanwhile isn't overwritten.
  const [first] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, input.businessId), eq(receptionistProfiles.isDefault, true), isNull(receptionistProfiles.archivedAt)))
    .limit(1)
    .for("update");
  if (!first) return false;
  const kept = await loadReceptionistLocationInTransaction(tx, { businessId: input.businessId, receptionistId: first.id });
  if (kept && !isSignUpCopy(kept, input.previous)) return false;
  const saved = await saveReceptionistLocationInTransaction(tx, { businessId: input.businessId, actorUserId: input.actorUserId, receptionistId: first.id, patch: location });
  return saved.created || saved.fields.length > 0;
}

/**
 * The business's archived receptionists, newest first, by name and where they
 * were, for a view to name the listing an old sign, page or number brought
 * someone from (snapshotForReceptionist). Only where receptionists are
 * listings.
 */
export async function loadArchivedListings(tx: DatabaseTransaction, businessId: string): Promise<ArchivedReceptionist[]> {
  const rows = await tx.select({ id: receptionistProfiles.id, name: receptionistProfiles.name }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, businessId), isNotNull(receptionistProfiles.archivedAt)))
    .orderBy(desc(receptionistProfiles.archivedAt), asc(receptionistProfiles.id))
    .limit(MAX_ARCHIVED_RECEPTIONISTS_IN_SNAPSHOT);
  const locations = await loadReceptionistLocationsInTransaction(tx, { businessId, receptionistIds: rows.map((row) => row.id) });
  return rows.map((row) => {
    const location = locations.get(row.id);
    const place = location ? locationPlace(locationAddress(location), { withUnit: true }) : null;
    return { id: row.id, name: row.name, ...(place ? { place } : {}) };
  });
}
