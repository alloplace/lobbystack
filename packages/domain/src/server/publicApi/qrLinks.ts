import { hostnamesOf, type ApiQrLink, type ApiQrLinkCreate, type ApiQrLinkDetail, type ApiQrLinkUpdate } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { createEntryLinkInTransaction, getEntryLinkInTransaction, listEntryLinkScansInTransaction, listEntryLinksInTransaction, updateEntryLinkInTransaction, type EntryLink, type EntryLinkPatch } from "../entryLinks";
import { invalidRequest, notFound } from "./errors";
import { apiErrorOf, audit, callerAudit, inBusiness, type ApiCaller } from "./operations";

// QR links in the v1 API (GET and POST /qr-links, GET and PATCH /qr-links/{id}),
// with the QR code page's rules (entryLinks.ts): a link to a receptionist's
// page, or an external link to a web address on another website.

const QR_LINK_PAGE_SIZE = 50;

/**
 * The dashboard's addresses: `appOrigin`, where links live, and any other
 * host names the deployment answers on, which an external link may not open.
 */
type QrLinkOptions = { appOrigin: string; ownHosts?: readonly string[] | undefined };

const ownHostsOf = (options: QrLinkOptions): readonly string[] => options.ownHosts ?? hostnamesOf([options.appOrigin]);

async function asApiErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw apiErrorOf(error);
  }
}

function serializeQrLink(link: EntryLink, appOrigin: string): ApiQrLink {
  return {
    id: link.id,
    code: link.code,
    url: `${appOrigin}/q/${link.code}`,
    label: link.label,
    status: link.status,
    receptionist_id: link.receptionistId,
    external_url: link.externalUrl,
    opens_receptionist_id: link.opensReceptionistId,
    scans_last_30_days: link.scansLast30Days,
    scans_kept: link.scansKept,
    last_scanned_on: link.lastScannedOn,
    created_at: link.createdAt.toISOString(),
    updated_at: link.updatedAt.toISOString(),
  };
}

/** Every QR link, as the QR code page lists them, read a page at a time. */
export async function listQrLinksForApi(context: DomainContext, caller: ApiCaller, filters: { receptionistId?: string | undefined; status?: "active" | "paused" | undefined }, options: { appOrigin: string }): Promise<ApiQrLink[]> {
  return await inBusiness(context, caller, async (tx) => {
    const links: EntryLink[] = [];
    for (let page = 1; ; page += 1) {
      const result = await listEntryLinksInTransaction(tx, { businessId: caller.businessId, receptionistId: filters.receptionistId?.toLowerCase(), status: filters.status, page, pageSize: QR_LINK_PAGE_SIZE });
      links.push(...result.links);
      if (!result.links.length || links.length >= result.total) break;
    }
    return links.map((link) => serializeQrLink(link, options.appOrigin));
  });
}

/** A link with its scans per day: the last 30 days unless days says otherwise, up to the 13 months kept. */
export async function getQrLinkForApi(context: DomainContext, caller: ApiCaller, qrLinkId: string, options: { appOrigin: string; days?: number | undefined }): Promise<ApiQrLinkDetail> {
  return await inBusiness(context, caller, async (tx) => {
    const link = await getEntryLinkInTransaction(tx, { businessId: caller.businessId, linkId: qrLinkId.toLowerCase() });
    if (!link) throw notFound("QR link");
    const scans = await listEntryLinkScansInTransaction(tx, { businessId: caller.businessId, linkId: link.id, ...(options.days !== undefined ? { days: options.days } : {}) });
    return { ...serializeQrLink(link, options.appOrigin), scans: scans.map((scan) => ({ day: scan.day, scans: scan.scans })) };
  });
}

/**
 * Makes a link with the dashboard's rules: an unknown or archived receptionist
 * is a 404, a web address an external link can't open a 400, the business's
 * 1,000th link a 409.
 */
export async function createQrLinkForApi(context: DomainContext, caller: ApiCaller, input: ApiQrLinkCreate, options: QrLinkOptions): Promise<ApiQrLink> {
  const label = input.label ?? "";
  if ((input.receptionist_id === undefined) === (input.external_url === undefined)) throw invalidRequest("Send receptionist_id or external_url, one of them.");
  const link = input.external_url !== undefined ? { externalUrl: input.external_url, label } : { receptionistId: (input.receptionist_id ?? "").toLowerCase(), label };
  return await inBusiness(context, caller, async (tx) => {
    const created = await asApiErrors(() => createEntryLinkInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, link, ownHosts: ownHostsOf(options) }));
    await audit(tx, caller, { eventType: "api.qr_link.created", entityType: "entry_link", entityId: created.id });
    return serializeQrLink(created, options.appOrigin);
  });
}

/** Changes the fields sent; values the link already has change nothing. */
export async function updateQrLinkForApi(context: DomainContext, caller: ApiCaller, qrLinkId: string, input: ApiQrLinkUpdate, options: QrLinkOptions): Promise<ApiQrLink> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    const current = await getEntryLinkInTransaction(tx, { businessId: caller.businessId, linkId: qrLinkId.toLowerCase() });
    if (!current) throw notFound("QR link");
    const patch: EntryLinkPatch = {
      ...(input.receptionist_id !== undefined && input.receptionist_id.toLowerCase() !== current.receptionistId ? { receptionistId: input.receptionist_id.toLowerCase() } : {}),
      // The address is compared once it's tidied, which updateEntryLinkInTransaction does.
      ...(input.external_url !== undefined ? { externalUrl: input.external_url } : {}),
      ...(input.label !== undefined && input.label !== current.label ? { label: input.label } : {}),
      ...(input.status !== undefined && input.status !== current.status ? { status: input.status } : {}),
    };
    if (!Object.keys(patch).length) return serializeQrLink(current, options.appOrigin);
    const link = await asApiErrors(() => updateEntryLinkInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, linkId: current.id, patch, ownHosts: ownHostsOf(options) }));
    const fields = (["externalUrl", "label", "receptionistId", "status"] as const).filter((field) => link[field] !== current[field]);
    if (fields.length) await audit(tx, caller, { eventType: "api.qr_link.updated", entityType: "entry_link", entityId: link.id, payload: { fields } });
    return serializeQrLink(link, options.appOrigin);
  });
}
