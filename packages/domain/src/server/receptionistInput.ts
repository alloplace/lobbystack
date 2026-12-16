import {
  checkReceptionistLocation,
  isEmptyLocation,
  isReceptionistHandle,
  isRuntimeLocale,
  isUuid,
  receptionistKnowledgeScopes,
  receptionistLocationPatchSchema,
  receptionistStatuses,
  MAX_RECEPTIONISTS_PER_REQUEST,
  RECEPTIONIST_DESCRIPTION_MAX_LENGTH,
  RECEPTIONIST_HANDLE_MAX_LENGTH,
  RECEPTIONIST_LOCATION_FIELDS,
  RECEPTIONIST_LOCATION_SUMMARY_MAX_TOKENS,
  RECEPTIONIST_NAME_MAX_LENGTH,
  type HoursWindow,
  type ReceptionistKnowledgeScope,
  type ReceptionistLocationFields,
  type ReceptionistLocationIssue,
  type ReceptionistLocationPatch,
  type ReceptionistStatus,
  type RuntimeLocale,
} from "@lobbystack/shared";

import { normalizeHoursWindows } from "../hours";
import { countKnowledgeTokens } from "../knowledgeRanking";
import { failure, isRecord } from "./requestHelpers";

// What the Receptionists page and its routes send, read before any database
// work. Each reader throws a 400 failure naming the first field that is wrong,
// and the admin routes return it as it is. The rules live apart from
// receptionists.ts so their tests need no database (receptionistInput.test.ts).

/** A new receptionist's fields. Settings it doesn't name come from copyFromId's receptionist, else the default one. */
export type ReceptionistCreateInput = {
  name: string;
  description?: string | undefined;
  /** Its page address, /profile/<slug>/<handle>; made from the name when left out. */
  handle?: string | undefined;
  /** The language its calls open in; null or left out uses the business's. */
  locale?: RuntimeLocale | null | undefined;
  /** New receptionists answer from articles for everyone plus their own unless told otherwise. */
  knowledgeScope?: ReceptionistKnowledgeScope | undefined;
  listed?: boolean | undefined;
  copyFromId?: string | null | undefined;
  /** Where it is (readReceptionistLocation); left out or null gives it none. */
  location?: ReceptionistLocationPatch | null | undefined;
  /** Its own weekly opening hours (readReceptionistHours); left out or null keeps the business's. */
  hours?: HoursWindow[] | null | undefined;
};

/** Fields the Receptionists page changes; AI settings change the rest (saveReceptionistProfileInTransaction). */
export type ReceptionistIdentityPatch = {
  name?: string;
  description?: string;
  handle?: string;
  locale?: RuntimeLocale | null;
  knowledgeScope?: ReceptionistKnowledgeScope;
  listed?: boolean;
  /** The location fields to change, merged into the stored ones (saveReceptionistLocationInTransaction), each null to clear it; null removes the location. */
  location?: ReceptionistLocationPatch | null;
  /** Its own weekly opening hours, which replace any it had; null gives it the business's again. */
  hours?: HoursWindow[] | null;
};

function readName(value: unknown): string {
  if (typeof value !== "string") throw failure("name must be a string.", 400, "invalid_name");
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) throw failure("Give the receptionist a name.", 400, "invalid_name");
  if (name.length > RECEPTIONIST_NAME_MAX_LENGTH) throw failure(`Names can be up to ${RECEPTIONIST_NAME_MAX_LENGTH} characters.`, 400, "invalid_name");
  return name;
}

function readDescription(value: unknown): string {
  if (value === null) return "";
  if (typeof value !== "string") throw failure("description must be a string.", 400, "invalid_description");
  const description = value.replace(/\s+/g, " ").trim();
  if (description.length > RECEPTIONIST_DESCRIPTION_MAX_LENGTH) throw failure(`"What it helps with" can be up to ${RECEPTIONIST_DESCRIPTION_MAX_LENGTH} characters.`, 400, "invalid_description");
  return description;
}

function readHandle(value: unknown): string {
  if (typeof value !== "string") throw failure("handle must be a string.", 400, "invalid_handle");
  const handle = value.trim().toLowerCase();
  if (!isReceptionistHandle(handle)) throw failure(`A page address is up to ${RECEPTIONIST_HANDLE_MAX_LENGTH} lower-case letters and digits, joined by single dashes.`, 400, "invalid_handle");
  return handle;
}

function readLocale(value: unknown): RuntimeLocale | null {
  if (value === null || value === "") return null;
  if (!isRuntimeLocale(value)) throw failure("locale is not a language calls support.", 400, "invalid_locale");
  return value;
}

function readScope(value: unknown): ReceptionistKnowledgeScope {
  if (!(receptionistKnowledgeScopes as readonly unknown[]).includes(value)) throw failure("knowledgeScope must be all or audience.", 400, "invalid_knowledge_scope");
  return value as ReceptionistKnowledgeScope;
}

/**
 * What keeps a location from being saved: the shared checks
 * (checkReceptionistLocation), and a summary over 1,000 tokens by the
 * knowledge search's estimate, which bounds its room in a call's instructions
 * in every language. The location comes back in its stored spelling.
 */
export function receptionistLocationIssues(fields: ReceptionistLocationFields): { location: ReceptionistLocationFields; issues: ReceptionistLocationIssue[] } {
  const checked = checkReceptionistLocation(fields);
  if (checked.location.summary && countKnowledgeTokens(checked.location.summary) > RECEPTIONIST_LOCATION_SUMMARY_MAX_TOKENS) {
    checked.issues.push({ field: "summary", code: "summary_tokens", message: "About this location is too long for calls. Shorten it: it fits about 2,000 characters of English, fewer in some languages." });
  }
  return checked;
}

/** The refusal for a location's issue, coded location_<issue> and naming the field, so the dialog can mark it and the API name it. */
export function receptionistLocationRefusal(issue: Pick<ReceptionistLocationIssue, "field" | "code" | "message">): Error {
  return Object.assign(failure(issue.message, 400, `location_${issue.code}`), { field: issue.field });
}

/**
 * Reads a location change, the v1 API's or the dialog's: each field sent
 * replaces the stored one and null clears it. Throws a 400 coded
 * invalid_location naming the first field that isn't text within its length.
 */
export function readReceptionistLocationPatch(value: unknown): ReceptionistLocationPatch {
  if (!isRecord(value)) throw failure("location must be an object.", 400, "invalid_location");
  const parsed = receptionistLocationPatchSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  throw failure(`location${issue?.path.length ? `.${issue.path.join(".")}` : ""}: ${issue?.message ?? "Check the location."}`, 400, "invalid_location");
}

/**
 * Reads the Location section of Add a receptionist: every field, or null for
 * none. A field left out is none, and an empty section, or one with only its
 * country, is no location. Throws a 400 coded location_<issue> for a location
 * that can't be saved; one without a country is checked again on save, with
 * the business page's. A change to a receptionist sends only the fields it
 * changes (readReceptionistIdentityPatch).
 */
export function readReceptionistLocation(value: unknown): ReceptionistLocationPatch | null {
  if (value === null) return null;
  const patch = readReceptionistLocationPatch(value);
  const whole = Object.fromEntries(RECEPTIONIST_LOCATION_FIELDS.map((field) => [field, patch[field] ?? null])) as Omit<ReceptionistLocationFields, "countryCode"> & { countryCode: string | null };
  if (isEmptyLocation(whole)) return null;
  const { countryCode, ...rest } = whole;
  if (!countryCode) return rest;
  const { location, issues } = receptionistLocationIssues({ ...rest, countryCode });
  if (issues[0]) throw receptionistLocationRefusal(issues[0]);
  return location;
}

/** The most opening windows a week can have: four a day. */
const MAX_HOURS_WINDOWS = 28;

/**
 * Reads the dialog's Opening hours section: a receptionist's own weekly
 * hours, sorted by day and opening time, or null when it keeps the
 * business's, which an empty week means too. Throws a 400 coded invalid_hours
 * for a week that isn't one: not a list of up to 28 windows, a window without
 * whole minutes, or windows the business's hours couldn't have either
 * (normalizeHoursWindows).
 */
export function readReceptionistHours(value: unknown): HoursWindow[] | null {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length > MAX_HOURS_WINDOWS) throw failure(`hours must be a list of up to ${MAX_HOURS_WINDOWS} opening windows.`, 400, "invalid_hours");
  const windows = value.map((entry: unknown) => {
    const { dayOfWeek, openMinutes, closeMinutes } = isRecord(entry) ? entry : {};
    if (![dayOfWeek, openMinutes, closeMinutes].every(Number.isInteger)) throw failure("Each opening window needs dayOfWeek, openMinutes and closeMinutes as whole numbers.", 400, "invalid_hours");
    return { dayOfWeek: dayOfWeek as number, openMinutes: openMinutes as number, closeMinutes: closeMinutes as number };
  });
  if (!windows.length) return null;
  try {
    return normalizeHoursWindows(windows);
  } catch (error) {
    throw failure(error instanceof Error ? error.message : "Those opening hours aren't a week.", 400, "invalid_hours");
  }
}

function readBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw failure(`${field} must be true or false.`, 400, `invalid_${field}`);
  return value;
}

/** Reads the body that adds a receptionist. Throws a 400 error naming the first field that is wrong. */
export function readReceptionistCreateInput(body: unknown): ReceptionistCreateInput {
  if (!isRecord(body)) throw failure("A receptionist object is required.", 400, "invalid_body");
  const input: ReceptionistCreateInput = { name: readName(body.name) };
  if (body.description !== undefined) input.description = readDescription(body.description);
  if (body.handle !== undefined && body.handle !== null && body.handle !== "") input.handle = readHandle(body.handle);
  if (body.locale !== undefined) input.locale = readLocale(body.locale);
  if (body.knowledgeScope !== undefined) input.knowledgeScope = readScope(body.knowledgeScope);
  if (body.listed !== undefined) input.listed = readBoolean(body.listed, "listed");
  if (body.copyFromId !== undefined && body.copyFromId !== null) {
    if (!isUuid(body.copyFromId)) throw failure("copyFromId must be a receptionist id.", 400, "invalid_copy_from");
    input.copyFromId = body.copyFromId.toLowerCase();
  }
  if (body.location !== undefined) input.location = readReceptionistLocation(body.location);
  if (body.hours !== undefined) input.hours = readReceptionistHours(body.hours);
  return input;
}

/** Reads the body that changes a receptionist's name, page address, language, knowledge, listing, location or opening hours. */
export function readReceptionistIdentityPatch(body: unknown): ReceptionistIdentityPatch {
  if (!isRecord(body)) throw failure("A receptionist object is required.", 400, "invalid_body");
  const patch: ReceptionistIdentityPatch = {};
  if (body.name !== undefined) patch.name = readName(body.name);
  if (body.description !== undefined) patch.description = readDescription(body.description);
  if (body.handle !== undefined) patch.handle = readHandle(body.handle);
  if (body.locale !== undefined) patch.locale = readLocale(body.locale);
  if (body.knowledgeScope !== undefined) patch.knowledgeScope = readScope(body.knowledgeScope);
  if (body.listed !== undefined) patch.listed = readBoolean(body.listed, "listed");
  // Only the fields sent, which the save merges and checks, so a field changed elsewhere since the dialog opened keeps its value.
  if (body.location !== undefined) patch.location = body.location === null ? null : readReceptionistLocationPatch(body.location);
  if (body.hours !== undefined) patch.hours = readReceptionistHours(body.hours);
  if (!Object.keys(patch).length) throw failure("Send at least one field to change.", 400, "invalid_body");
  return patch;
}

/** Reads a status change: active resumes a paused receptionist, paused pauses it. */
export function readReceptionistStatus(value: unknown): ReceptionistStatus {
  if (!(receptionistStatuses as readonly unknown[]).includes(value)) throw failure("status must be active or paused.", 400, "invalid_status");
  return value as ReceptionistStatus;
}

/** Reads a listing order: every receptionist that isn't archived, once each. */
export function readReceptionistOrder(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_RECEPTIONISTS_PER_REQUEST) throw failure("receptionistIds must list the receptionists in order.", 400, "invalid_order");
  const ids = value.map((id) => {
    if (!isUuid(id)) throw failure("receptionistIds must list receptionist ids.", 400, "invalid_order");
    return id.toLowerCase();
  });
  if (new Set(ids).size !== ids.length) throw failure("A receptionist appears twice in the order.", 400, "invalid_order");
  return ids;
}

/** Reads the receptionists the business page lists besides the default: receptionist ids, once each, none at all allowed. */
export function readListedReceptionists(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_RECEPTIONISTS_PER_REQUEST) throw failure("receptionistIds must list the receptionists the business page shows.", 400, "invalid_listed");
  const ids = value.map((id) => {
    if (!isUuid(id)) throw failure("receptionistIds must list receptionist ids.", 400, "invalid_listed");
    return id.toLowerCase();
  });
  if (new Set(ids).size !== ids.length) throw failure("A receptionist appears twice.", 400, "invalid_listed");
  return ids;
}
