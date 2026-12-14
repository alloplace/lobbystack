import { INFO_PACKAGE_EMAIL_STATUSES, isUuid, type ApiInfoPackage, type ApiInfoPackageDetail, type ApiInfoPackageEmail, type ApiInfoPackageSend, type InfoPackageEmailStatus, type InfoPackageSendRefusal } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { listInfoPackageDeliveriesInTransaction } from "../infoPackages/deliveries";
import { readInfoPackageHandSendInput } from "../infoPackages/input";
import { getInfoPackageInTransaction, listInfoPackagesInTransaction } from "../infoPackages/library";
import { sendInfoPackageByHandInTransaction } from "../infoPackages/requests";
import { infoPackageRefusalMessage } from "../infoPackages/sending";
import { conflict, invalidRequest, notFound, PublicApiError } from "./errors";
import { audit, callerAudit, inBusiness, type ApiCaller } from "./operations";
import { loadInfoPackageEmailResource, serializeInfoPackage, serializeInfoPackageDetail, serializeInfoPackageEmail } from "./packageResources";
import { pageSize, type Page, type PageRequest } from "./resources";

// Info packages in the v1 API (docs/features/info-packages.md#the-api): a
// business's packages, its package emails as the Sent log lists them, and
// sending a package as the team does from a contact's or a call's page. The
// download links a website chat showed are no emails: the API leaves them out.
// Every read and the send go through the dashboard's own functions, so the
// API sees what the team sees and is refused where the team is. Whether the
// deployment has packages on at all is the admin's to say, before any of
// these run.

const given = (query: URLSearchParams, name: string): string | undefined => query.get(name)?.trim() || undefined;

function idOf(query: URLSearchParams, name: string): string | undefined {
  const value = given(query, name)?.toLowerCase();
  if (value !== undefined && !isUuid(value)) throw invalidRequest(`${name} must be a UUID.`, [{ path: name, message: "Must be a UUID." }]);
  return value;
}

/** Reads GET /packages' query: `archived=true` for the archived packages instead of the ones in use. */
export function readInfoPackagesApiQuery(query: URLSearchParams): { archived: boolean } {
  const value = given(query, "archived");
  if (value !== undefined && value !== "true" && value !== "false") throw invalidRequest("archived must be true or false.", [{ path: "archived", message: "Must be true or false." }]);
  return { archived: value === "true" };
}

export type InfoPackageEmailsApiFilter = { packageId?: string; callId?: string; contactId?: string; status?: InfoPackageEmailStatus };

/** Reads GET /package-emails' filters, the Sent log's: `package_id`, `call_id`, `contact_id` and `status`. A 400 for the first that is wrong. */
export function readInfoPackageEmailsApiFilter(query: URLSearchParams): InfoPackageEmailsApiFilter {
  const packageId = idOf(query, "package_id");
  const callId = idOf(query, "call_id");
  const contactId = idOf(query, "contact_id");
  const status = given(query, "status");
  if (status !== undefined && !(INFO_PACKAGE_EMAIL_STATUSES as readonly string[]).includes(status)) throw invalidRequest(`status must be one of: ${INFO_PACKAGE_EMAIL_STATUSES.join(", ")}.`, [{ path: "status", message: `Must be one of: ${INFO_PACKAGE_EMAIL_STATUSES.join(", ")}.` }]);
  return {
    ...(packageId ? { packageId } : {}),
    ...(callId ? { callId } : {}),
    ...(contactId ? { contactId } : {}),
    ...(status ? { status: status as InfoPackageEmailStatus } : {}),
  };
}

/** The packages in use, newest first, or the archived ones: as the Autoresponders page lists them, all in one page. */
export async function listInfoPackagesForApi(context: DomainContext, caller: ApiCaller, request: { archived?: boolean | undefined } = {}): Promise<ApiInfoPackage[]> {
  return await inBusiness(context, caller, async (tx) => (await listInfoPackagesInTransaction(tx, { businessId: caller.businessId, view: request.archived ? "archived" : "current" })).map(serializeInfoPackage));
}

/** One package with its email, its files and links, and what keeps it from being switched on. */
export async function getInfoPackageForApi(context: DomainContext, caller: ApiCaller, packageId: string): Promise<ApiInfoPackageDetail> {
  return await inBusiness(context, caller, async (tx) => {
    const found = await getInfoPackageInTransaction(tx, { businessId: caller.businessId, packageId: packageId.toLowerCase() });
    if (!found) throw notFound("Info package");
    return serializeInfoPackageDetail(found);
  });
}

/** The package emails, newest first, a page at a time, as the Sent log lists them. */
export async function listInfoPackageEmailsForApi(context: DomainContext, caller: ApiCaller, request: PageRequest & { filter?: InfoPackageEmailsApiFilter | undefined } = {}): Promise<Page<ApiInfoPackageEmail>> {
  const limit = pageSize(request.limit);
  return await inBusiness(context, caller, async (tx) => {
    const page = await listInfoPackageDeliveriesInTransaction(tx, { businessId: caller.businessId, cursor: request.cursor, limit, ...request.filter, emailsOnly: true }).catch((error: unknown) => {
      throw (error as { code?: unknown } | null)?.code === "invalid_cursor" ? invalidRequest("cursor is invalid. Pass the next_cursor value from the previous page.") : error;
    });
    return { data: page.deliveries.map(serializeInfoPackageEmail), next_cursor: page.nextCursor, has_more: page.nextCursor !== null };
  });
}

/** One package email. */
export async function getInfoPackageEmailForApi(context: DomainContext, caller: ApiCaller, emailId: string): Promise<ApiInfoPackageEmail> {
  return await inBusiness(context, caller, async (tx) => {
    const found = await loadInfoPackageEmailResource(tx, caller.businessId, emailId.toLowerCase());
    if (!found) throw notFound("Package email");
    return found;
  });
}

const dailyLimit = new Set<InfoPackageSendRefusal>(["already_sent", "just_sent", "conversation_limit", "recipient_limit", "daily_limit", "deployment_limit", "test_limit"]);

/**
 * A refused send as the v1 API gives it. The reason goes in the details'
 * code, as the contract's error codes are the API's own: a daily limit is
 * 429 rate_limited, the month's emails used up is plan_limit_reached, a bad
 * address is invalid_request, and the rest are a 409 conflict.
 */
function refusal(reason: InfoPackageSendRefusal): PublicApiError {
  const message = infoPackageRefusalMessage(reason);
  const details = [{ path: reason === "invalid_email" ? "email" : "package_id", message, code: reason }];
  if (reason === "invalid_email") return new PublicApiError(400, "invalid_request", message, details);
  if (reason === "monthly_limit") return new PublicApiError(409, "plan_limit_reached", message, details);
  if (dailyLimit.has(reason)) return new PublicApiError(429, "rate_limited", message, details);
  if (reason === "packages_off") return notFound("Info package");
  return new PublicApiError(409, "conflict", message, details);
}

/** The dashboard's own refusal of what was sent, such as a first name that isn't one, or a call the business doesn't have, in the API's words. */
function asApiRefusal(error: unknown): unknown {
  if (error instanceof PublicApiError || !(error instanceof Error)) return error;
  const { status, code } = error as Error & { status?: unknown; code?: unknown };
  const field = typeof code === "string" && code.startsWith("invalid_") ? code.slice("invalid_".length) : null;
  if (status === 404) return new PublicApiError(404, "not_found", error.message);
  if (status === 400) return invalidRequest(error.message, field ? [{ path: field === "firstName" ? "first_name" : field, message: error.message }] : undefined);
  if (status === 409) return conflict(error.message);
  return error;
}

/**
 * Emails a package that is on to an address, as the team does by hand: the
 * same checks and limits, the same email, which says it came at the person's
 * request. It is queued, and the email answered has the status queued; its
 * own record says which key sent it.
 */
export async function sendInfoPackageForApi(context: DomainContext, caller: ApiCaller, packageId: string, input: ApiInfoPackageSend): Promise<ApiInfoPackageEmail> {
  let read;
  try {
    read = readInfoPackageHandSendInput({ email: input.email, firstName: input.first_name ?? null, packageId: packageId.toLowerCase(), contactId: input.contact_id, callId: input.call_id });
  } catch (error) {
    throw asApiRefusal(error);
  }
  const sending = read;
  return await inBusiness(context, caller, async (tx) => {
    if (!(await getInfoPackageInTransaction(tx, { businessId: caller.businessId, packageId: packageId.toLowerCase() }))) throw notFound("Info package");
    const outcome = await sendInfoPackageByHandInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, ...sending }).catch((error: unknown) => { throw asApiRefusal(error); });
    if (outcome.status === "refused") throw refusal(outcome.reason);
    await audit(tx, caller, { eventType: "api.info_package.sent", entityType: "info_package", entityId: packageId.toLowerCase(), payload: { deliveryId: outcome.deliveryId } });
    const sent = await loadInfoPackageEmailResource(tx, caller.businessId, outcome.deliveryId);
    if (!sent) throw new Error("The package email just queued wasn't found.");
    return sent;
  });
}
