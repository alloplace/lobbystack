import { describe, expect, it } from "vitest";

import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import { configFromDraft, displayWebsite, draftFromRecord, filterCounts, inFilter, longColor, mainWebsite, matchesSearch, nameToSave, parseColor, parseWebsite, sameDraft, websitesToShow, widgetName, type WidgetKeyRecord } from "./widget-model";

function record(values: Partial<WidgetKeyRecord> = {}): WidgetKeyRecord {
  return { id: "w1", key: "wk_live_1", label: "Main website", status: "active", allowedOrigins: ["https://shop.example"], config: {}, lastUsedAt: null, createdAt: "2026-12-01T00:00:00.000Z", receptionistId: null, ...values };
}

const receptionist = (id: string, isDefault = false): ReceptionistOption => ({ id, name: id, description: "", handle: null, isDefault, status: "active", listed: true, sortOrder: 0, locale: null, knowledgeScope: "all" });

describe("website addresses", () => {
  it("keeps the origin of what people type, with https:// when they leave it out", () => {
    expect(parseWebsite("shop.example")).toBe("https://shop.example");
    expect(parseWebsite(" https://www.shop.example/contact/ ")).toBe("https://www.shop.example");
    expect(parseWebsite("http://localhost:18090")).toBe("http://localhost:18090");
    expect(parseWebsite("HTTPS://Shop.Example:8443")).toBe("https://shop.example:8443");
  });

  it("refuses what isn't a website address", () => {
    for (const value of ["", "shop", "two words.example", "ftp://shop.example", "mailto:owner@shop.example", "https://"]) expect(parseWebsite(value), value).toBeNull();
  });

  it("shows a website without https://, and any other scheme as it is", () => {
    expect(displayWebsite("https://shop.example")).toBe("shop.example");
    expect(displayWebsite("http://localhost:18090")).toBe("http://localhost:18090");
  });
});

describe("names", () => {
  it("names a widget by its label, else by its first website", () => {
    expect(widgetName(record())).toBe("Main website");
    expect(widgetName(record({ label: null }))).toBe("shop.example");
    expect(widgetName(record({ label: "  ", allowedOrigins: [] }))).toBe("");
  });

  it("saves an empty name as the first website's, and keeps the old one when there's no website", () => {
    expect(nameToSave({ name: " Store ", websites: [] })).toBe("Store");
    expect(nameToSave({ name: "", websites: ["https://shop.example", "https://b.example"] })).toBe("shop.example");
    expect(nameToSave({ name: "", websites: [] }, "Old name")).toBe("Old name");
    expect(nameToSave({ name: "", websites: [] })).toBeUndefined();
  });

  it("names a widget after its own website rather than the dashboard's address it starts with", () => {
    const own = "https://dev2.dashboard.example";
    expect(mainWebsite([own, "https://shop.example"], own)).toBe("https://shop.example");
    expect(nameToSave({ name: "", websites: [own, "https://shop.example"] }, null, own)).toBe("shop.example");
    // With only the dashboard's address, that is the website.
    expect(nameToSave({ name: "", websites: [own] }, null, own)).toBe("dev2.dashboard.example");
    expect(widgetName(record({ label: null, allowedOrigins: [own, "https://shop.example"] }), own)).toBe("shop.example");
  });

  it("lists a widget's own websites first, in their order, and the dashboard's address last", () => {
    const own = "https://dev2.dashboard.example";
    expect(websitesToShow([own, "https://shop.example", "https://blog.example"], own)).toEqual(["https://shop.example", "https://blog.example", own]);
    expect(websitesToShow(["https://shop.example", own], own)).toEqual(["https://shop.example", own]);
    expect(websitesToShow(["https://shop.example", own], "")).toEqual(["https://shop.example", own]);
  });
});

describe("colours", () => {
  it("takes three- and six-digit codes, adding a missing #", () => {
    expect(parseColor("#1D4ED8")).toBe("#1D4ED8");
    expect(parseColor("1d4ed8")).toBe("#1d4ed8");
    expect(parseColor("#abc")).toBe("#abc");
    for (const value of ["#1d4ed", "#12345678", "blue", ""]) expect(parseColor(value), value).toBeNull();
  });

  it("writes a three-digit code out for the colour picker", () => {
    expect(longColor("#abc")).toBe("#aabbcc");
    expect(longColor("#1d4ed8")).toBe("#1d4ed8");
  });
});

describe("the config a draft saves", () => {
  it("leaves empty words out, so the chat shows its own", () => {
    const draft = draftFromRecord(record({ config: { color: "#1d4ed8", position: "bottom-left", title: "Ask us", subtitle: "", greeting: "  ", localeOverride: "fr", leadForm: { enabled: true, requireEmail: true }, liveChat: { enabled: true } } }));
    expect(configFromDraft(draft)).toEqual({ color: "#1d4ed8", position: "bottom-left", title: "Ask us", localeOverride: "fr", leadForm: { enabled: true, requireEmail: true, requirePhone: false, showBeforeChat: false }, liveChat: { enabled: true } });
  });

  it("saves a colour in six digits, whatever was typed", () => {
    const draft = draftFromRecord(record());
    expect(configFromDraft({ ...draft, color: "ABC" }).color).toBe("#aabbcc");
    expect(configFromDraft({ ...draft, color: " #DB2777 " }).color).toBe("#db2777");
  });

  it("starts a widget with no config at the defaults", () => {
    expect(configFromDraft(draftFromRecord(record()))).toEqual({ color: "#0f766e", position: "bottom-right", leadForm: { enabled: false, requireEmail: false, requirePhone: false, showBeforeChat: false }, liveChat: { enabled: false } });
  });
});

describe("unsaved changes", () => {
  const receptionists = [receptionist("front", true), receptionist("sales")];

  it("sees no change in what saves the same widget", () => {
    const draft = draftFromRecord(record({ config: { title: "Ask us" } }));
    expect(sameDraft(draft, { ...draft, title: " Ask us ", name: "Main website " }, receptionists)).toBe(true);
    // Picking the default receptionist for a widget that names nobody changes nothing.
    expect(sameDraft(draft, { ...draft, receptionistId: "front" }, receptionists)).toBe(true);
  });

  it("sees a change in a field, the websites, the receptionist and a half-typed colour", () => {
    const draft = draftFromRecord(record());
    expect(sameDraft(draft, { ...draft, title: "Hello" }, receptionists)).toBe(false);
    expect(sameDraft(draft, { ...draft, websites: [] }, receptionists)).toBe(false);
    expect(sameDraft(draft, { ...draft, receptionistId: "sales" }, receptionists)).toBe(false);
    expect(sameDraft(draft, { ...draft, color: "#0f76" }, receptionists)).toBe(false);
  });
});

describe("search and filters", () => {
  const rows = [record({ id: "a", status: "active" }), record({ id: "b", status: "disabled", label: "Blog", allowedOrigins: ["https://blog.example"] }), record({ id: "c", status: "revoked", label: "Old site" })];

  it("counts every widget that isn't revoked as All", () => {
    expect(filterCounts(rows)).toEqual({ all: 2, active: 1, disabled: 1, revoked: 1 });
    expect(rows.filter((row) => inFilter(row, "all")).map((row) => row.id)).toEqual(["a", "b"]);
    expect(rows.filter((row) => inFilter(row, "revoked")).map((row) => row.id)).toEqual(["c"]);
  });

  it("finds a widget by its name or a website, ignoring case and accents", () => {
    expect(matchesSearch(rows[1]!, "BLOG.example")).toBe(true);
    expect(matchesSearch(record({ label: "Café menu" }), "cafe")).toBe(true);
    expect(matchesSearch(rows[0]!, "blog")).toBe(false);
    expect(matchesSearch(rows[0]!, "  ")).toBe(true);
  });
});
