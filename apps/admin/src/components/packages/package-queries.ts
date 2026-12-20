import type { InfoPackageAudience, InfoPackageStatus, InfoPackageTranslations } from "@lobbystack/shared";

import { requestJson } from "@/lib/request-json";

// What the Autoresponders pages read from /api/packages and
// /api/package-settings, the addresses they call and the keys their queries
// are cached under (docs/features/info-packages.md).

export type PackageFile = { id: string; fileName: string; contentType: string; sizeBytes: number | null };
export type PackageItem = { id: string; position: number; displayName: string; kind: "file" | "link"; url: string | null; file: PackageFile | null };
export type PackageIssue = "no_subject" | "no_items" | "no_receptionists" | "settings_incomplete";

/** A package as GET /api/packages lists it. */
export type PackageRow = {
  id: string;
  name: string;
  offerWhen: string;
  status: InfoPackageStatus;
  audience: InfoPackageAudience;
  receptionistIds: string[];
  itemCount: number;
  sentThisMonth: number;
  /** Sent at least once, tests aside: such a package is archived, never deleted. */
  everSent: boolean;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

/** A package with its files and links, as GET /api/packages/<id> gives it. */
export type PackageDetail = PackageRow & {
  emailSubject: string;
  emailBody: string;
  emailTranslations: InfoPackageTranslations;
  linkDays: number;
  attachFiles: boolean;
  /** Whether a website chat may show its download link instead of emailing it; off, it goes by email only. */
  chatLink: boolean;
  revision: number;
  items: PackageItem[];
  issues: PackageIssue[];
};

export type PackageUsage = {
  limits: { plan: string; packages: number | null; storageBytes: number | null; emailsPerMonth: number | null; retentionDays: number };
  packages: number;
  storageBytes: number;
  emailsThisMonth: number;
};

export type PackageSettings = {
  senderName: string;
  replyTo: string;
  mailingAddress: string;
  contactLine: string;
  privacyUrl: string | null;
  pausedAt: string | null;
  pausedReason: string | null;
  saved: boolean;
  suggested: { senderName: string; mailingAddress: string };
};

/** A package email as the Sent log lists it (GET /api/package-deliveries), a request that wasn't sent (status requested), or a download link a website chat showed (status shared). */
export type PackageDelivery = {
  id: string;
  createdAt: string;
  sentAt: string | null;
  packageId: string;
  packageName: string;
  /** Null for a request without an address and for a chat's link; a request's address was heard on the call and never checked. */
  recipientEmail: string | null;
  firstName: string | null;
  channel: "call" | "chat" | "text" | "dashboard";
  request: "asked" | "accepted_offer" | "team" | "test";
  status: "requested" | "queued" | "sent" | "delivered" | "bounced" | "complained" | "suppressed" | "failed" | "shared";
  statusReason: string | null;
  callId: string | null;
  conversationId: string | null;
  downloads: number;
  linkState: "on" | "off" | "expired";
  linkExpiresAt: string;
};

/** `waiting`: how many requests wait for the team, whatever the page holds. */
export type PackageDeliveryPage = { deliveries: PackageDelivery[]; nextCursor: string | null; retentionDays: number; waiting: number };

/** What the Sent log shows: every row, only the requests that wait for the team, or only the links shown in website chats. */
export type PackageSentFilter = "all" | "requested" | "shared";

/** How each status of a package email shows, in the Sent log and on a call's page. */
export const deliveryStatusVariants: Record<PackageDelivery["status"], "default" | "secondary" | "outline" | "destructive"> = {
  requested: "outline",
  queued: "outline",
  sent: "secondary",
  delivered: "default",
  bounced: "destructive",
  complained: "destructive",
  suppressed: "outline",
  failed: "destructive",
  shared: "secondary",
};

/** The words for an email's status: one the email service held back, as the address bounced before, reads apart from an unsubscribe; a request reads "Waiting for the team". */
export function deliveryStatusKey(delivery: Pick<PackageDelivery, "status" | "statusReason">): string {
  return delivery.status === "suppressed" && delivery.statusReason === "provider_suppressed" ? "sent.status.providerSuppressed" : `sent.status.${delivery.status}`;
}

/** What a bounce's kind means, for the status's tooltip, or null when there is no kind to name. */
export function deliveryBounceKey(delivery: Pick<PackageDelivery, "status" | "statusReason">): string | null {
  return delivery.status === "bounced" && (delivery.statusReason === "permanent" || delivery.statusReason === "transient" || delivery.statusReason === "undetermined") ? `sent.bounce.${delivery.statusReason}` : null;
}

export type PackageDeliveryAction = "resend" | "turnLinkOff" | "dismiss";

export type PackageListView = "current" | "archived";
export type PackageAction = "activate" | "pause" | "archive" | "restore";

const withBusiness = (path: string, businessId: string, extra: Record<string, string> = {}) => `${path}?${new URLSearchParams({ businessId, ...extra }).toString()}`;

export const packagesQueryKey = (businessId: string | undefined) => ["packages", businessId] as const;
export const packageListsQueryKey = (businessId: string | undefined) => [...packagesQueryKey(businessId), "list"] as const;
export const packageListQueryKey = (businessId: string | undefined, view: PackageListView) => [...packageListsQueryKey(businessId), view] as const;
export const packageQueryKey = (businessId: string | undefined, packageId: string) => [...packagesQueryKey(businessId), "package", packageId] as const;
export const packageSettingsQueryKey = (businessId: string | undefined) => [...packagesQueryKey(businessId), "settings"] as const;
export const packageDeliveriesQueryKey = (businessId: string | undefined) => [...packagesQueryKey(businessId), "sent"] as const;
export const packageSentLogQueryKey = (businessId: string | undefined, filter: PackageSentFilter) => [...packageDeliveriesQueryKey(businessId), "log", filter] as const;
export const packageRequestsWaitingQueryKey = (businessId: string | undefined) => [...packageDeliveriesQueryKey(businessId), "waiting"] as const;
export const callPackageDeliveriesQueryKey = (businessId: string | undefined, callId: string) => [...packageDeliveriesQueryKey(businessId), "call", callId] as const;

export const packagesUrl = (businessId: string, view?: PackageListView) => withBusiness("/api/packages", businessId, view === "archived" ? { view } : {});
export const packageUrl = (businessId: string, packageId: string) => withBusiness(`/api/packages/${encodeURIComponent(packageId)}`, businessId);
export const packageSettingsUrl = (businessId: string) => withBusiness("/api/package-settings", businessId);
/** The Sent log's address: a page after `cursor`, under the tab's filter, of `limit` rows (the route's own 50 when left out). */
export const packageDeliveriesUrl = (businessId: string, cursor?: string, filter: PackageSentFilter = "all", limit?: number) => withBusiness("/api/package-deliveries", businessId, { ...(cursor ? { cursor } : {}), ...(filter === "all" ? {} : { status: filter }), ...(limit ? { limit: String(limit) } : {}) });
/** Where the team's Send a package posts. */
export const sendPackageUrl = (businessId: string) => withBusiness("/api/package-deliveries", businessId);
export const callPackageDeliveriesUrl = (businessId: string, callId: string) => withBusiness("/api/package-deliveries", businessId, { callId });
export const packageDeliveryUrl = (businessId: string, deliveryId: string) => withBusiness(`/api/package-deliveries/${encodeURIComponent(deliveryId)}`, businessId);

/** The dashboard page of one package's editor. */
export const packageEditorPath = (packageId: string) => `/agent/packages/${encodeURIComponent(packageId)}`;
export const PACKAGES_PATH = "/agent/packages";
export const PACKAGES_SENT_PATH = "/agent/packages/sent";

export async function fetchPackages(businessId: string, view: PackageListView): Promise<{ packages: PackageRow[]; usage: PackageUsage }> {
  return await requestJson(packagesUrl(businessId, view));
}

export async function fetchPackage(businessId: string, packageId: string): Promise<{ package: PackageDetail }> {
  return await requestJson(packageUrl(businessId, packageId));
}

export async function fetchPackageDeliveries(businessId: string, cursor?: string, filter: PackageSentFilter = "all"): Promise<PackageDeliveryPage> {
  return await requestJson(packageDeliveriesUrl(businessId, cursor, filter));
}

/** How many requests wait for the team, for the Sent tab's count: one row is enough to read it. */
export async function fetchWaitingPackageRequests(businessId: string): Promise<number> {
  return (await requestJson<PackageDeliveryPage>(withBusiness("/api/package-deliveries", businessId, { status: "requested", limit: "1" }))).waiting;
}

export async function fetchPackageSettings(businessId: string): Promise<{ settings: PackageSettings }> {
  return await requestJson(packageSettingsUrl(businessId));
}

/** "2.4 MB", for file sizes and the plan's room. */
export function formatBytes(bytes: number, locale: string): string {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return new Intl.NumberFormat(locale, { style: "unit", unit: units[unit], unitDisplay: "short", maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value);
}
