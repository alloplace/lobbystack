import type { CsvCell } from "@lobbystack/shared";

import { formatDateTime } from "@/lib/locale";
import { requestJson } from "@/lib/request-json";
import { deliveryBounceKey, deliveryStatusKey, packageDeliveriesUrl, type PackageDelivery, type PackageDeliveryPage, type PackageSentFilter } from "./package-queries";

// The Sent log as the rows of a spreadsheet (docs/features/info-packages.md#the-sent-log):
// one row to a package email, a request or a chat's link, newest first, under the filter the
// tab shows. The log is read to its end, a page at a time, and the rows are
// built in the browser in the dashboard's language, so the file holds what
// the team member can open on the tab and nothing more.

/** The most rows one export holds: more than a year of the largest plan's package emails. */
export const PACKAGE_SENT_EXPORT_MAX_ROWS = 20_000;
/** The most rows the Sent log's address gives at a time. */
const PAGE_SIZE = 100;

export const packageSentExportColumns = ["date", "dateUtc", "package", "email", "firstName", "from", "request", "status", "reason", "downloads", "link", "callId", "chatId"] as const;
export type PackageSentExportColumn = (typeof packageSentExportColumns)[number];

/** The words an export is written in. */
export type PackageSentExportWords = {
  columns: Record<PackageSentExportColumn, string>;
  /** A word of the Sent log's own, by its key in packages.json. */
  word: (key: string) => string;
  /** A moment as the clock at the business shows it. */
  moment: (value: string) => string;
};

/**
 * Reads the log under the filter to its end, or up to the most an export
 * holds, in which case `complete` says no. `onProgress` hears how many rows
 * have been read after each page. A page that can't be read fails the whole
 * export, so no file is made of part of the log.
 */
export async function readPackageSentExport(businessId: string, filter: PackageSentFilter, onProgress?: (read: number) => void): Promise<{ deliveries: PackageDelivery[]; complete: boolean }> {
  const deliveries: PackageDelivery[] = [];
  let cursor: string | null = null;
  do {
    const page: PackageDeliveryPage = await requestJson(packageDeliveriesUrl(businessId, cursor ?? undefined, filter, PAGE_SIZE));
    deliveries.push(...page.deliveries);
    cursor = page.nextCursor;
    onProgress?.(deliveries.length);
  } while (cursor && deliveries.length < PACKAGE_SENT_EXPORT_MAX_ROWS);
  return { deliveries: deliveries.slice(0, PACKAGE_SENT_EXPORT_MAX_ROWS), complete: !cursor && deliveries.length <= PACKAGE_SENT_EXPORT_MAX_ROWS };
}

/**
 * The export's rows, headings first. The date is the one the tab shows: when
 * the email went out, or when a request or a queued email was made. A
 * request has no downloads and no link, as nothing went out.
 */
export function packageSentExportRows(deliveries: readonly PackageDelivery[], words: PackageSentExportWords): CsvCell[][] {
  const { columns, word } = words;
  return [
    packageSentExportColumns.map((column) => columns[column]),
    ...deliveries.map((row): CsvCell[] => {
      const when = row.sentAt ?? row.createdAt;
      const bounce = deliveryBounceKey(row);
      const requested = row.status === "requested";
      return [
        words.moment(when),
        when,
        row.packageName,
        row.recipientEmail ?? "",
        row.firstName ?? "",
        word(`sent.channel.${row.channel}`),
        word(`sent.request.${row.request}`),
        word(deliveryStatusKey(row)),
        bounce ? word(bounce) : row.statusReason ?? "",
        requested ? "" : row.downloads,
        requested ? "" : word(`sent.export.link.${row.linkState}`),
        row.callId ?? "",
        row.conversationId ?? "",
      ];
    }),
  ];
}

/** A moment as the clock at the business shows it, or the browser's when the zone isn't one it knows. */
export function formatPackageMoment(value: string, locale: string, timeZone: string | undefined): string {
  const options = { dateStyle: "medium", timeStyle: "short" } as const;
  try {
    return formatDateTime(value, locale, timeZone ? { ...options, timeZone } : options);
  } catch {
    return formatDateTime(value, locale, options);
  }
}

/** Today at the business as YYYY-MM-DD, or the browser's today when the zone isn't one it knows. */
export function packageExportToday(timeZone: string | undefined, now: Date = new Date()): string {
  const day = (zone: string | undefined) => {
    const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", ...(zone ? { timeZone: zone } : {}) }).formatToParts(now);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  };
  try {
    return day(timeZone);
  } catch {
    return day(undefined);
  }
}

/** The export's file name: what it holds, and the day at the business. */
export function packageSentExportFileName(filter: PackageSentFilter, today: string): string {
  const holds: Record<PackageSentFilter, string> = { all: "package-emails", requested: "package-requests", shared: "package-chat-links" };
  return `${holds[filter]}-${today}.csv`;
}
