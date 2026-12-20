import { randomInt } from "node:crypto";

import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";

import { auditLogs, businesses, businessPublicProfiles, entryLinkDailyScans, entryLinks, receptionistProfiles, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import {
  entryLinkCode,
  entryLinkStatuses,
  isUuid,
  normalizeEntryLinkCode,
  readExternalLinkUrl,
  receptionistPagePath,
  receptionistsAreListings,
  ENTRY_LINK_CHART_DAYS,
  ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH,
  ENTRY_LINK_LABEL_MAX_LENGTH,
  ENTRY_LINK_SCAN_RETENTION_MONTHS,
  MAX_ENTRY_LINKS_PER_BUSINESS,
  type EntryLinkStatus,
  type ExternalLinkUrlProblem,
} from "@lobbystack/shared";

import type { DomainContext } from "./context";
import { receptionistSearchPattern } from "./receptionists";
import { failure, isRecord } from "./requestHelpers";
import { receptionistRunsSurveyInTransaction } from "./surveys/surveySnapshot";

// QR short links, /q/<code> (migration 0140). A printed sign carries one: it
// opens one receptionist's page, or the business page when the link or its
// receptionist is paused or archived, so a sign always reaches someone. Since
// migration 0184 a link can open a web address on another website instead, an
// external link, which names no receptionist and opens the business page while
// it's paused. Links are paused, never deleted, for the same reason. Scans are
// counted per link and UTC day, with nothing about the visitor, and kept 13
// months. Callers authorize: reading is for anyone on the team, every change
// for owners and admins.

/** A QR link as the dashboard lists it. */
export type EntryLink = {
  id: string;
  code: string;
  label: string;
  status: EntryLinkStatus;
  /** The receptionist the link names; null for an external link. */
  receptionistId: string | null;
  /** The web address an external link opens; null for a link to a receptionist's page. */
  externalUrl: string | null;
  /**
   * The receptionist it opens now: the one it names, or the default one when
   * the link or that receptionist is paused or archived, or when an external
   * link is paused. Null while an external link is active: it opens its web
   * address then.
   */
  opensReceptionistId: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Scans in the last 30 UTC days, today included. */
  scansLast30Days: number;
  /** Scans in the 13 months kept. */
  scansKept: number;
  /** The last UTC day it was scanned, as YYYY-MM-DD. */
  lastScannedOn: string | null;
  /** Its scans on each of those 30 days, for the dashboard's chart: from is the first day (YYYY-MM-DD), and today is the last count. */
  recentScans: EntryLinkRecentScans;
};

/** A link's scans per UTC day, a count for every day from `from` to today, days without scans as 0. */
export type EntryLinkRecentScans = { from: string; counts: number[] };

type EntryLinkRow = Omit<EntryLink, "recentScans">;

export type EntryLinkPage = { links: EntryLink[]; total: number; page: number; pageSize: number };

/** A new link: where its sign hangs, and who it opens or, for an external link, the web address it opens. */
export type EntryLinkCreateInput =
  | { label: string; receptionistId: string; externalUrl?: undefined }
  | { label: string; externalUrl: string; receptionistId?: undefined };

/** What the dashboard changes on a link: a receptionist link's receptionist, or an external link's web address. */
export type EntryLinkPatch = { receptionistId?: string; externalUrl?: string; label?: string; status?: EntryLinkStatus };

/** One UTC day of a link's scan chart. Days without scans are left out. */
export type EntryLinkScanDay = { day: string; scans: number };

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;
// A clash among 887 million codes is rare; a few tries make one unlikely ever to show.
const CODE_ATTEMPTS = 8;

const notFound = () => failure("QR link not found.", 404, "entry_link_not_found");

function readReceptionistId(value: unknown): string {
  if (typeof value !== "string" || !isUuid(value)) throw failure("receptionistId must name a receptionist.", 400, "invalid_receptionist");
  return value.toLowerCase();
}

function readLabel(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") throw failure("label must be a string.", 400, "invalid_label");
  const label = value.replace(/\s+/g, " ").trim();
  if (label.length > ENTRY_LINK_LABEL_MAX_LENGTH) throw failure(`Labels can be up to ${ENTRY_LINK_LABEL_MAX_LENGTH} characters.`, 400, "invalid_label");
  return label;
}

function readStatus(value: unknown): EntryLinkStatus {
  if (!(entryLinkStatuses as readonly unknown[]).includes(value)) throw failure("status must be active or paused.", 400, "invalid_status");
  return value as EntryLinkStatus;
}

/** An external link's web address as sent; whether it can be used is for externalLinkUrl to say. */
function readExternalUrlText(value: unknown): string {
  if (typeof value !== "string") throw failure("externalUrl must be a web address.", 400, "invalid_external_url");
  return value;
}

const EXTERNAL_URL_PROBLEMS: Record<Exclude<ExternalLinkUrlProblem, "ownSite">, string> = {
  missing: "Give the web address the link opens.",
  invalid: "The web address isn't one, such as https://example.com/menu.",
  notHttps: "The web address must start with https://.",
  credentials: "The web address can't hold a user name or a password.",
  host: "The web address must be on a public domain name, not an IP address or a private name.",
  tooLong: `The web address can be up to ${ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH.toLocaleString("en-US")} characters.`,
};

/**
 * The web address an external link may open, tidied as it is stored
 * (readExternalLinkUrl), with `ownHosts` the host names the deployment answers
 * on. A 400 error says why one can't be used.
 */
export function externalLinkUrl(value: string, ownHosts: readonly string[] = []): string {
  const read = readExternalLinkUrl(value, { ownHosts });
  if (read.url !== undefined) return read.url;
  if (read.problem === "ownSite") throw failure("The web address is on this dashboard's own domain. Make a link to a receptionist's page instead.", 400, "external_url_own_site");
  throw failure(EXTERNAL_URL_PROBLEMS[read.problem], 400, "invalid_external_url");
}

/** Reads the body that adds a link: a label and either receptionistId or externalUrl. Throws a 400 error naming the first field that is wrong. */
export function readEntryLinkCreateInput(body: unknown): EntryLinkCreateInput {
  if (!isRecord(body)) throw failure("A QR link object is required.", 400, "invalid_body");
  if (body.externalUrl !== undefined) {
    if (body.receptionistId !== undefined) throw failure("Send receptionistId or externalUrl, not both.", 400, "invalid_body");
    return { externalUrl: readExternalUrlText(body.externalUrl), label: readLabel(body.label) };
  }
  return { receptionistId: readReceptionistId(body.receptionistId), label: readLabel(body.label) };
}

/** Reads the body that changes a link: at least one of its receptionist or web address, label and status. */
export function readEntryLinkPatch(body: unknown): EntryLinkPatch {
  if (!isRecord(body)) throw failure("A QR link object is required.", 400, "invalid_body");
  if (body.receptionistId !== undefined && body.externalUrl !== undefined) throw failure("Send receptionistId or externalUrl, not both.", 400, "invalid_body");
  const patch: EntryLinkPatch = {
    ...(body.receptionistId !== undefined ? { receptionistId: readReceptionistId(body.receptionistId) } : {}),
    ...(body.externalUrl !== undefined ? { externalUrl: readExternalUrlText(body.externalUrl) } : {}),
    ...(body.label !== undefined ? { label: readLabel(body.label) } : {}),
    ...(body.status !== undefined ? { status: readStatus(body.status) } : {}),
  };
  if (!Object.keys(patch).length) throw failure("Change the receptionist or the web address, the label or the status.", 400, "invalid_body");
  return patch;
}

/** Holds the business's links until the transaction ends, so two adds can't both take the last place. */
async function lockEntryLinks(tx: DatabaseTransaction, businessId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`entry_links:${businessId}`}, 0))`);
}

/** A receptionist a link may name: the business's own, not archived. Paused ones are allowed, and their links open the default one until they resume. */
async function requireLinkableReceptionist(tx: DatabaseTransaction, businessId: string, receptionistId: string): Promise<void> {
  const [row] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.id, receptionistId), sql`${receptionistProfiles.archivedAt} is null`))
    .limit(1);
  if (!row) throw failure("The receptionist was not found, or is archived.", 404, "receptionist_not_found");
}

const todayUtc = (now: Date) => now.toISOString().slice(0, 10);

const DAY_MS = 86_400_000;

/** A YYYY-MM-DD day moved by whole days. */
function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Each link's scans per day over the chart's days, today last, read in one query for all of them. */
async function withRecentScans(tx: DatabaseTransaction, businessId: string, rows: EntryLinkRow[], today: string): Promise<EntryLink[]> {
  const from = shiftDay(today, 1 - ENTRY_LINK_CHART_DAYS);
  const counts = new Map(rows.map((row) => [row.id, Array.from({ length: ENTRY_LINK_CHART_DAYS }, () => 0)]));
  if (rows.length) {
    const days = await tx.select({ entryLinkId: entryLinkDailyScans.entryLinkId, day: entryLinkDailyScans.day, scans: entryLinkDailyScans.scans }).from(entryLinkDailyScans)
      .where(and(eq(entryLinkDailyScans.businessId, businessId), inArray(entryLinkDailyScans.entryLinkId, rows.map((row) => row.id)), sql`${entryLinkDailyScans.day} between ${from}::date and ${today}::date`));
    for (const { entryLinkId, day, scans } of days) {
      const index = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
      const link = counts.get(entryLinkId);
      if (link && index >= 0 && index < ENTRY_LINK_CHART_DAYS) link[index] = scans;
    }
  }
  return rows.map((row) => ({ ...row, recentScans: { from, counts: counts.get(row.id)! } }));
}

/** The link columns every list reads, with its scan counts. */
function linkColumns(today: string) {
  return {
    id: entryLinks.id,
    code: entryLinks.code,
    label: entryLinks.label,
    status: entryLinks.status,
    receptionistId: entryLinks.receptionistId,
    externalUrl: entryLinks.externalUrl,
    // An active external link opens its web address; paused, it opens the default receptionist, as a link that names none.
    opensReceptionistId: sql<string | null>`case when ${entryLinks.externalUrl} is not null and ${entryLinks.status} = 'active' then null else app.effective_receptionist(${entryLinks.businessId}, case when ${entryLinks.status} = 'active' then ${entryLinks.receptionistId} end) end`,
    createdAt: entryLinks.createdAt,
    updatedAt: entryLinks.updatedAt,
    scansLast30Days: sql<number>`coalesce((select sum(scan.scans) from public.entry_link_daily_scans scan where scan.entry_link_id = ${entryLinks.id} and scan.day > ${today}::date - ${ENTRY_LINK_CHART_DAYS}::int), 0)::int`,
    scansKept: sql<number>`coalesce((select sum(scan.scans) from public.entry_link_daily_scans scan where scan.entry_link_id = ${entryLinks.id}), 0)::int`,
    lastScannedOn: sql<string | null>`(select max(scan.day)::text from public.entry_link_daily_scans scan where scan.entry_link_id = ${entryLinks.id})`,
  };
}

/**
 * A page of the business's QR links, newest first, optionally those of one
 * receptionist, by status and a search of the label, the code and an external
 * link's web address.
 */
export async function listEntryLinksInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; receptionistId?: string | undefined; status?: EntryLinkStatus | undefined; search?: string | undefined; page?: number | undefined; pageSize?: number | undefined; now?: Date },
): Promise<EntryLinkPage> {
  const pageSize = Math.min(Math.max(Math.trunc(input.pageSize ?? DEFAULT_PAGE_SIZE), 1), MAX_PAGE_SIZE);
  const page = Math.max(Math.trunc(input.page ?? 1), 1);
  const search = input.search?.trim();
  const filters: SQL[] = [eq(entryLinks.businessId, input.businessId)];
  if (input.receptionistId) filters.push(eq(entryLinks.receptionistId, input.receptionistId));
  if (input.status) filters.push(eq(entryLinks.status, input.status));
  if (search) {
    const pattern = receptionistSearchPattern(search);
    filters.push(sql`(${entryLinks.label} ilike ${pattern} or ${entryLinks.code} ilike ${pattern} or ${entryLinks.externalUrl} ilike ${pattern})`);
  }
  const where = and(...filters);
  const today = todayUtc(input.now ?? new Date());
  const [counted] = await tx.select({ total: sql<number>`count(*)::int` }).from(entryLinks).where(where);
  const rows = await tx.select(linkColumns(today)).from(entryLinks)
    .where(where)
    .orderBy(desc(entryLinks.createdAt), asc(entryLinks.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { links: await withRecentScans(tx, input.businessId, rows, today), total: counted?.total ?? 0, page, pageSize };
}

async function readEntryLink(tx: DatabaseTransaction, input: { businessId: string; linkId: string; now?: Date }): Promise<EntryLink | null> {
  if (!isUuid(input.linkId)) return null;
  const today = todayUtc(input.now ?? new Date());
  const [row] = await tx.select(linkColumns(today)).from(entryLinks)
    .where(and(eq(entryLinks.businessId, input.businessId), eq(entryLinks.id, input.linkId)))
    .limit(1);
  if (!row) return null;
  const [link] = await withRecentScans(tx, input.businessId, [row], today);
  return link ?? null;
}

/** One link, or null for one the business doesn't have. */
export async function getEntryLinkInTransaction(tx: DatabaseTransaction, input: { businessId: string; linkId: string; now?: Date }): Promise<EntryLink | null> {
  return await readEntryLink(tx, input);
}

async function writeAudit(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string | null; eventType: string; linkId: string; payload: Record<string, unknown> }): Promise<void> {
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}), eventType: input.eventType, entityType: "entry_link", entityId: input.linkId, payload: input.payload });
}

/**
 * Adds a link with a new code for a receptionist that isn't archived, or an
 * external link for a web address (externalLinkUrl, with `ownHosts` the host
 * names the deployment answers on). A 409 error once the business keeps the
 * most links it may; a 503 error in the unlikely case that every code tried
 * was taken.
 */
export async function createEntryLinkInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; link: EntryLinkCreateInput; ownHosts?: readonly string[]; randomIndex?: (size: number) => number },
): Promise<EntryLink> {
  const { businessId, link } = input;
  const opens = link.externalUrl !== undefined
    ? { receptionistId: null, externalUrl: externalLinkUrl(link.externalUrl, input.ownHosts) }
    : { receptionistId: link.receptionistId, externalUrl: null };
  await lockEntryLinks(tx, businessId);
  if (opens.receptionistId) await requireLinkableReceptionist(tx, businessId, opens.receptionistId);
  const [counted] = await tx.select({ total: sql<number>`count(*)::int` }).from(entryLinks).where(eq(entryLinks.businessId, businessId));
  if ((counted?.total ?? 0) >= MAX_ENTRY_LINKS_PER_BUSINESS) throw failure(`A business can keep up to ${MAX_ENTRY_LINKS_PER_BUSINESS} QR links. Change a paused one of the same kind instead.`, 409, "entry_link_limit");
  const randomIndex = input.randomIndex ?? ((size: number) => randomInt(size));
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const code = entryLinkCode(randomIndex);
    // Codes are unique across the deployment: one taken by any business is skipped without failing the transaction.
    const [created] = await tx.insert(entryLinks).values({
      businessId,
      ...opens,
      code,
      label: link.label,
      status: "active",
      ...(input.actorUserId ? { createdByUserId: input.actorUserId } : {}),
    }).onConflictDoNothing({ target: entryLinks.code }).returning({ id: entryLinks.id });
    if (!created) continue;
    await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "entry_link.created", linkId: created.id, payload: { code, ...(opens.externalUrl ? { externalUrl: opens.externalUrl } : { receptionistId: opens.receptionistId }), label: link.label } });
    const view = await readEntryLink(tx, { businessId, linkId: created.id });
    if (!view) throw new Error("QR link could not be read back.");
    return view;
  }
  throw failure("No free code was found. Try again.", 503, "entry_link_code_unavailable");
}

/**
 * Changes a link's label or status, and a receptionist link's receptionist or
 * an external link's web address; a link stays the kind it was made. Its code
 * never changes, so printed signs keep working.
 */
export async function updateEntryLinkInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; linkId: string; patch: EntryLinkPatch; ownHosts?: readonly string[] },
): Promise<EntryLink> {
  const { businessId } = input;
  if (!isUuid(input.linkId)) throw notFound();
  const [current] = await tx.select({ id: entryLinks.id, receptionistId: entryLinks.receptionistId, externalUrl: entryLinks.externalUrl, label: entryLinks.label, status: entryLinks.status })
    .from(entryLinks)
    .where(and(eq(entryLinks.businessId, businessId), eq(entryLinks.id, input.linkId)))
    .limit(1)
    .for("update");
  if (!current) throw notFound();
  if (current.externalUrl !== null && input.patch.receptionistId !== undefined) throw failure("This QR link opens a web address. Change its web address, or make a new link for a receptionist's page.", 400, "invalid_body");
  if (current.externalUrl === null && input.patch.externalUrl !== undefined) throw failure("This QR link opens a receptionist's page. Change its receptionist, or make a new external link for a web address.", 400, "invalid_body");
  const patch: EntryLinkPatch = input.patch.externalUrl !== undefined ? { ...input.patch, externalUrl: externalLinkUrl(input.patch.externalUrl, input.ownHosts) } : input.patch;
  if (patch.receptionistId !== undefined && patch.receptionistId !== current.receptionistId) await requireLinkableReceptionist(tx, businessId, patch.receptionistId);
  const changes = Object.fromEntries(Object.entries(patch).filter(([field, value]) => current[field as keyof typeof current] !== value)) as EntryLinkPatch;
  if (Object.keys(changes).length) {
    await tx.update(entryLinks).set({ ...changes, updatedAt: new Date() }).where(and(eq(entryLinks.businessId, businessId), eq(entryLinks.id, current.id)));
    await writeAudit(tx, {
      businessId,
      actorUserId: input.actorUserId,
      eventType: "entry_link.updated",
      linkId: current.id,
      payload: Object.fromEntries(Object.entries(changes).map(([field, value]) => [field, { from: current[field as keyof typeof current], to: value }])),
    });
  }
  const view = await readEntryLink(tx, { businessId, linkId: current.id });
  if (!view) throw notFound();
  return view;
}

/** A link's scans per UTC day over the chart's days, today included. */
export async function listEntryLinkScansInTransaction(tx: DatabaseTransaction, input: { businessId: string; linkId: string; days?: number; now?: Date }): Promise<EntryLinkScanDay[]> {
  if (!isUuid(input.linkId)) return [];
  const days = Math.min(Math.max(Math.trunc(input.days ?? ENTRY_LINK_CHART_DAYS), 1), 400);
  const today = todayUtc(input.now ?? new Date());
  return await tx.select({ day: entryLinkDailyScans.day, scans: entryLinkDailyScans.scans }).from(entryLinkDailyScans)
    .where(and(eq(entryLinkDailyScans.businessId, input.businessId), eq(entryLinkDailyScans.entryLinkId, input.linkId), sql`${entryLinkDailyScans.day} > ${today}::date - ${days}::int`))
    .orderBy(asc(entryLinkDailyScans.day));
}

/** What every destination of a scan says about the link. */
type EntryLinkScanned = {
  businessId: string;
  entryLinkId: string;
  /** The link's code as it is stored: what the scan sent, trimmed and lower-cased. */
  code: string;
};

/** Where a scan of a code goes: a page of the business, or the web address an active external link opens. */
export type EntryLinkDestination = EntryLinkPageDestination | EntryLinkExternalDestination;

/** An active external link's scan: the web address it opens, as it is stored. */
export type EntryLinkExternalDestination = EntryLinkScanned & { kind: "external"; url: string };

/** A scan that opens a page of the business. */
export type EntryLinkPageDestination = EntryLinkScanned & {
  kind: "page";
  /** The receptionist it opens now. */
  receptionistId: string;
  /** /profile/<slug>/<handle>, or /profile/<slug> for the default receptionist. */
  path: string;
  /** Whether that receptionist's conversations are a survey now, whose response can name the sign that brought its respondent (docs/features/surveys.md). */
  survey: boolean;
  /**
   * Where receptionists are listings: the listing a link names while that
   * listing is paused or archived and the default answers for it, whether the
   * link is paused too or not, so the page's chats and calls can say it isn't
   * taking questions. Null otherwise.
   */
  inactiveReceptionistId: string | null;
};

/**
 * Follows a scan of /q/<code>: finds the link without a business context
 * (app.resolve_entry_link, which leaves out inactive businesses), counts the
 * scan when asked, and gives the page to open, or the web address of an
 * active external link. Null for a code that isn't a link, and for a business
 * whose page isn't published: every page a link opens answers 404 then
 * (app.resolve_public_profile), so the scan opens nothing and counts nothing,
 * external links' scans included, so that each link belongs to a business
 * that shows itself. Where receptionists are listings (`listings`, the
 * brand's by default), it also names the paused or archived listing a link
 * was made for. Runs as the worker; context.db must be the worker database.
 */
export async function followEntryLink(context: DomainContext, input: { code: string; count?: boolean; now?: Date; listings?: boolean }): Promise<EntryLinkDestination | null> {
  const code = normalizeEntryLinkCode(input.code);
  if (!code) return null;
  const listings = input.listings ?? receptionistsAreListings();
  const resolved = await context.db.execute<{ business_id: string | null; entry_link_id: string | null; receptionist_id: string | null }>(sql`select business_id, entry_link_id, receptionist_id from app.resolve_entry_link(${code})`);
  const match = resolved.rows[0];
  if (!match?.business_id || !match.entry_link_id || !match.receptionist_id) return null;
  const { business_id: businessId, entry_link_id: entryLinkId, receptionist_id: receptionistId } = match;
  const day = todayUtc(input.now ?? new Date());
  const target = await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => {
    const [row] = await tx.select({ slug: businesses.slug, handle: receptionistProfiles.handle, isDefault: receptionistProfiles.isDefault, externalUrl: entryLinks.externalUrl, status: entryLinks.status })
      .from(businesses)
      .innerJoin(receptionistProfiles, and(eq(receptionistProfiles.businessId, businesses.id), eq(receptionistProfiles.id, receptionistId)))
      .innerJoin(businessPublicProfiles, and(eq(businessPublicProfiles.businessId, businesses.id), eq(businessPublicProfiles.published, true)))
      .innerJoin(entryLinks, and(eq(entryLinks.businessId, businesses.id), eq(entryLinks.id, entryLinkId)))
      .where(eq(businesses.id, businessId))
      .limit(1);
    if (!row) return null;
    if (input.count !== false) {
      await tx.insert(entryLinkDailyScans).values({ businessId, entryLinkId, day, scans: 1 })
        .onConflictDoUpdate({ target: [entryLinkDailyScans.entryLinkId, entryLinkDailyScans.day], set: { scans: sql`${entryLinkDailyScans.scans} + 1` } });
    }
    // An active external link opens its web address; paused, the business page like any paused link.
    if (row.externalUrl !== null && row.status === "active") return { kind: "external" as const, url: row.externalUrl };
    // A link whose listing answers no more, paused or not itself: the listing it names, for the page to name.
    const [link] = listings
      ? await tx.select({ receptionistId: entryLinks.receptionistId, status: receptionistProfiles.status, archivedAt: receptionistProfiles.archivedAt })
        .from(entryLinks)
        .innerJoin(receptionistProfiles, and(eq(receptionistProfiles.businessId, entryLinks.businessId), eq(receptionistProfiles.id, entryLinks.receptionistId)))
        .where(and(eq(entryLinks.businessId, businessId), eq(entryLinks.id, entryLinkId)))
        .limit(1)
      : [];
    const inactiveReceptionistId = link && link.receptionistId !== receptionistId && (link.status === "paused" || link.archivedAt !== null) ? link.receptionistId : null;
    // The default receptionist never runs a survey.
    return { kind: "page" as const, ...row, inactiveReceptionistId, survey: !row.isDefault && await receptionistRunsSurveyInTransaction(tx, { businessId, receptionistId }) };
  });
  if (!target) return null;
  if (target.kind === "external") return { kind: "external", businessId, entryLinkId, code, url: target.url };
  return { kind: "page", businessId, entryLinkId, code, receptionistId, path: receptionistPagePath(target.slug, target.isDefault ? null : target.handle), survey: target.survey, inactiveReceptionistId: target.inactiveReceptionistId };
}

/** Scan days older than the 13 months kept, for the privacy sweep. */
export async function deleteExpiredEntryLinkScansInTransaction(tx: DatabaseTransaction, input: { businessId: string; now: Date }): Promise<number> {
  const deleted = await tx.delete(entryLinkDailyScans)
    .where(and(eq(entryLinkDailyScans.businessId, input.businessId), sql`${entryLinkDailyScans.day} < (${todayUtc(input.now)}::date - make_interval(months => ${ENTRY_LINK_SCAN_RETENTION_MONTHS}))::date`))
    .returning({ day: entryLinkDailyScans.day });
  return deleted.length;
}
