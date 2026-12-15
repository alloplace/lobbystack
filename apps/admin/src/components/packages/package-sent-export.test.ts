import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../public/locales/en/packages.json";
import type { PackageDelivery } from "./package-queries";
import { PACKAGE_SENT_EXPORT_MAX_ROWS, packageExportToday, packageSentExportColumns, packageSentExportFileName, packageSentExportRows, readPackageSentExport, type PackageSentExportWords } from "./package-sent-export";

afterEach(() => { vi.unstubAllGlobals(); });

const delivery = (values: Partial<PackageDelivery>): PackageDelivery => ({
  id: "d1", createdAt: "2026-12-06T18:30:00.000Z", sentAt: "2026-12-06T18:30:05.000Z", packageId: "p1", packageName: "Move-in package", recipientEmail: "jane@example.com", firstName: "Jane",
  channel: "call", request: "asked", status: "delivered", statusReason: null, callId: "c1", conversationId: null, downloads: 2, linkState: "on", linkExpiresAt: "2027-01-05T18:30:00.000Z", ...values,
});

/** The English words, looked up by key as the button's t does. */
const word = (key: string): string => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], en) as string;
const words: PackageSentExportWords = {
  columns: Object.fromEntries(packageSentExportColumns.map((column) => [column, en.sent.export.columns[column].replace("{{zone}}", "America/Vancouver")])) as PackageSentExportWords["columns"],
  word,
  moment: (value) => `at ${value}`,
};

describe("an export's rows", () => {
  it("has a heading for each column, in the dashboard's words", () => {
    expect(packageSentExportRows([], words)).toEqual([["Date (America/Vancouver)", "Date (UTC)", "Package", "Email", "First name", "From", "Request", "Status", "Reason", "Downloads", "Link", "Call ID", "Chat ID"]]);
  });

  it("gives each email the tab's date, its address, where it came from, what became of it and its downloads", () => {
    const [, row] = packageSentExportRows([delivery({})], words);
    expect(row).toEqual(["at 2026-12-06T18:30:05.000Z", "2026-12-06T18:30:05.000Z", "Move-in package", "jane@example.com", "Jane", "Call", "Asked for it", "Delivered", "", 2, "On", "c1", ""]);
  });

  it("says why an email bounced, and gives an email that wasn't sent the time it was made", () => {
    const [, bounced, held, queued] = packageSentExportRows([
      delivery({ status: "bounced", statusReason: "permanent", linkState: "expired" }),
      delivery({ status: "suppressed", statusReason: "provider_suppressed", downloads: 0, sentAt: null, channel: "chat", request: "accepted_offer", callId: null, conversationId: "v9" }),
      delivery({ status: "queued", sentAt: null, request: "team", channel: "dashboard", callId: null, linkState: "off" }),
    ], words);
    expect(bounced!.slice(7, 11)).toEqual(["Bounced", en.sent.bounce.permanent, 2, "Expired"]);
    expect(held).toEqual(["at 2026-12-06T18:30:00.000Z", "2026-12-06T18:30:00.000Z", "Move-in package", "jane@example.com", "Jane", "Chat", "Accepted the offer", "Not sent: bounced before", "provider_suppressed", 0, "On", "", "v9"]);
    expect(queued!.slice(5, 11)).toEqual(["Dashboard", "Sent by the team", "Queued", "", 2, "Off"]);
  });

  it("leaves a request's address, downloads and link empty when nothing went out", () => {
    const [, request] = packageSentExportRows([delivery({ status: "requested", sentAt: null, recipientEmail: null, firstName: null, downloads: 0 })], words);
    expect(request).toEqual(["at 2026-12-06T18:30:00.000Z", "2026-12-06T18:30:00.000Z", "Move-in package", "", "", "Call", "Asked for it", "Waiting for the team", "", "", "", "c1", ""]);
  });
});

describe("an export's file name", () => {
  it("says what it holds, with the day at the business", () => {
    expect(packageSentExportFileName("all", "2026-12-07")).toBe("package-emails-2026-12-07.csv");
    expect(packageSentExportFileName("requested", "2026-12-07")).toBe("package-requests-2026-12-07.csv");
  });

  it("takes the day from the business's clock, or the browser's for a zone it doesn't know", () => {
    // 05:30 UTC is still the evening before in Vancouver.
    const now = new Date("2026-12-07T05:30:00.000Z");
    expect(packageExportToday("America/Vancouver", now)).toBe("2026-12-06");
    expect(packageExportToday("Asia/Tokyo", now)).toBe("2026-12-07");
    expect(packageExportToday("Nowhere/Atlantis", now)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("reading the log to export", () => {
  /** Answers each request for a page with what `pages` gives for its cursor, and keeps the requests. */
  function list(pages: (cursor: string | null) => { deliveries: PackageDelivery[]; nextCursor: string | null }) {
    const asked: URLSearchParams[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const { searchParams } = new URL(url, "https://admin.example.invalid");
      asked.push(searchParams);
      return Response.json({ ...pages(searchParams.get("cursor")), retentionDays: 365, waiting: 0 });
    }));
    return asked;
  }

  it("reads the log under the tab's filter to its end, a full page at a time, and says how far it is", async () => {
    const asked = list((cursor) => (cursor === null ? { deliveries: [delivery({ id: "a1" }), delivery({ id: "a2" })], nextCursor: "second" } : { deliveries: [delivery({ id: "a3" })], nextCursor: null }));
    const progress: number[] = [];
    const read = await readPackageSentExport("maple", "requested", (count) => progress.push(count));
    expect(read.deliveries.map((row) => row.id)).toEqual(["a1", "a2", "a3"]);
    expect(read.complete).toBe(true);
    expect(progress).toEqual([2, 3]);
    expect(asked.map((query) => [query.get("businessId"), query.get("cursor"), query.get("limit"), query.get("status")])).toEqual([["maple", null, "100", "requested"], ["maple", "second", "100", "requested"]]);
  });

  it("stops at the most an export holds, and says the file isn't everything", async () => {
    const page = Array.from({ length: 100 }, (_, index) => delivery({ id: `r${index}` }));
    const asked = list(() => ({ deliveries: page, nextCursor: "more" }));
    const read = await readPackageSentExport("maple", "all");
    expect(read.deliveries).toHaveLength(PACKAGE_SENT_EXPORT_MAX_ROWS);
    expect(read.complete).toBe(false);
    expect(asked).toHaveLength(PACKAGE_SENT_EXPORT_MAX_ROWS / 100);
    expect(asked[0]!.get("status")).toBeNull();
  });

  it("is everything when the log ends exactly at the most an export holds", async () => {
    const page = Array.from({ length: 100 }, (_, index) => delivery({ id: `r${index}` }));
    let pages = 0;
    list(() => { pages += 1; return { deliveries: page, nextCursor: pages < PACKAGE_SENT_EXPORT_MAX_ROWS / 100 ? "more" : null }; });
    const read = await readPackageSentExport("maple", "all");
    expect(read.deliveries).toHaveLength(PACKAGE_SENT_EXPORT_MAX_ROWS);
    expect(read.complete).toBe(true);
  });

  it("fails when a page can't be read, so no file is made of part of the log", async () => {
    let pages = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      pages += 1;
      return pages === 1 ? Response.json({ deliveries: [delivery({})], nextCursor: "second", retentionDays: 365, waiting: 0 }) : Response.json({ error: "Try again." }, { status: 500 });
    }));
    await expect(readPackageSentExport("maple", "all")).rejects.toThrow();
  });
});
