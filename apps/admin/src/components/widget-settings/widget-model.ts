import type { InterfaceLocale, WidgetConfig, WidgetPosition } from "@lobbystack/shared";

import { foldForSearch, type ReceptionistOption } from "../receptionists/receptionist-choices";

// What Settings > Website widget works with: a widget key as the dashboard's
// API gives it, the draft its dialogs edit, and the rules both share (website
// addresses, names, colours, the search and the status filter).

export type WidgetStatus = "active" | "disabled" | "revoked";

/**
 * A widget key as GET /api/widget-keys gives it. `key` is null for a revoked
 * key and for keys created before keys were kept. receptionistId names who
 * answers its chats; null is the default receptionist.
 */
export type WidgetKeyRecord = {
  id: string;
  key: string | null;
  label: string | null;
  status: WidgetStatus;
  allowedOrigins: string[];
  config: WidgetConfig;
  lastUsedAt: string | null;
  createdAt: string;
  receptionistId?: string | null;
};

/** What a widget's dialogs edit, every field as the form shows it. */
export type WidgetDraft = {
  name: string;
  websites: string[];
  /** Who answers: null keeps whoever answers now (the default for a widget that names nobody). */
  receptionistId: string | null;
  /** As typed, so a half-typed code stays in the field; checked on save. */
  color: string;
  position: WidgetPosition;
  title: string;
  subtitle: string;
  greeting: string;
  language: "" | InterfaceLocale;
  lead: { enabled: boolean; requireEmail: boolean; requirePhone: boolean; showBeforeChat: boolean };
  liveChat: boolean;
};

export const DEFAULT_COLOR = "#0f766e";
/** The colours to pick at once, each with the name a screen reader says (widget.fields.colors). */
export const COLOR_PRESETS = [
  { color: "#0f766e", name: "teal" },
  { color: "#1d4ed8", name: "blue" },
  { color: "#7c3aed", name: "violet" },
  { color: "#db2777", name: "pink" },
  { color: "#ea580c", name: "orange" },
  { color: "#16a34a", name: "green" },
  { color: "#18181b", name: "black" },
] as const;
// The limits widgetConfigSchema and the API put on these fields.
export const NAME_MAX = 120;
export const TITLE_MAX = 160;
export const SUBTITLE_MAX = 320;
export const GREETING_MAX = 400;

/** Languages the widget can be set to, with their settings label keys. */
export const WIDGET_LOCALE_OPTIONS: Array<{ value: InterfaceLocale; labelKey: string }> = [
  { value: "en", labelKey: "widget.locales.english" },
  { value: "fr", labelKey: "widget.locales.french" },
  { value: "es", labelKey: "widget.locales.spanish" },
  { value: "sr", labelKey: "widget.locales.serbian" },
];

/**
 * The origin a typed website address stands for, as widget keys keep it
 * (scheme, host and port; https:// when none is typed; any path dropped), or
 * null when it isn't a website address: spaces, another scheme, or a host
 * without a dot other than localhost.
 */
export function parseWebsite(input: string): string | null {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // An email address reads as a sign-in name in front of a host; nobody means that as a website.
  if (url.username || url.password) return null;
  const host = url.hostname;
  if (!host || !(host === "localhost" || host.includes(".") || host.startsWith("["))) return null;
  return url.origin;
}

/** A website as the page shows it: without https://, which is the usual case. */
export function displayWebsite(origin: string): string {
  return origin.replace(/^https:\/\//i, "");
}

/**
 * The website a widget is for: its first that isn't the dashboard's own
 * address, which a new widget starts with, else its first.
 */
export function mainWebsite(websites: readonly string[], ownOrigin = ""): string | undefined {
  return websites.find((website) => website !== ownOrigin) ?? websites[0];
}

/** A widget's websites as the page lists them: its own first, in their order, then the dashboard's address. */
export function websitesToShow(websites: readonly string[], ownOrigin = ""): string[] {
  return [...websites.filter((website) => website !== ownOrigin), ...websites.filter((website) => website === ownOrigin)];
}

/** The name a widget gets when it's left empty: its main website's. */
export function nameFromWebsites(websites: readonly string[], ownOrigin = ""): string {
  const website = mainWebsite(websites, ownOrigin);
  return website ? displayWebsite(website) : "";
}

/** A widget's name in lists and titles: its own, else its main website's. Empty only when it has neither. */
export function widgetName(record: Pick<WidgetKeyRecord, "label" | "allowedOrigins">, ownOrigin = ""): string {
  return record.label?.trim() || nameFromWebsites(record.allowedOrigins, ownOrigin);
}

/** A colour code the widget takes, with its # added when typed without one; null when it isn't one. */
export function parseColor(input: string): string | null {
  const trimmed = input.trim();
  const code = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(code) ? code : null;
}

/** A three-digit colour code written out in six, as a colour picker takes it. */
export function longColor(color: string): string {
  return /^#[0-9a-f]{3}$/i.test(color) ? `#${[...color.slice(1)].map((digit) => digit + digit).join("")}` : color;
}

export function draftFromConfig(config: WidgetConfig): Omit<WidgetDraft, "name" | "websites" | "receptionistId"> {
  return {
    color: config.color ?? DEFAULT_COLOR,
    position: config.position ?? "bottom-right",
    title: config.title ?? "",
    subtitle: config.subtitle ?? "",
    greeting: config.greeting ?? "",
    language: config.localeOverride ?? "",
    lead: {
      enabled: Boolean(config.leadForm?.enabled),
      requireEmail: Boolean(config.leadForm?.requireEmail),
      requirePhone: Boolean(config.leadForm?.requirePhone),
      showBeforeChat: Boolean(config.leadForm?.showBeforeChat),
    },
    liveChat: Boolean(config.liveChat?.enabled),
  };
}

export function draftFromRecord(record: WidgetKeyRecord): WidgetDraft {
  return { name: record.label ?? "", websites: [...record.allowedOrigins], receptionistId: record.receptionistId ?? null, ...draftFromConfig(record.config ?? {}) };
}

/**
 * The config a draft saves. Empty texts are left out, so the chat shows its
 * own words for them (the business's name for the title, no subtitle, no
 * greeting), and no language follows each visitor's browser.
 */
export function configFromDraft(draft: Omit<WidgetDraft, "name" | "websites" | "receptionistId">): WidgetConfig {
  const title = draft.title.trim();
  const subtitle = draft.subtitle.trim();
  const greeting = draft.greeting.trim();
  return {
    // Six digits, as the colour picker shows it, whatever was typed.
    color: longColor(parseColor(draft.color) ?? DEFAULT_COLOR).toLowerCase(),
    position: draft.position,
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(greeting ? { greeting } : {}),
    ...(draft.language ? { localeOverride: draft.language } : {}),
    leadForm: { ...draft.lead },
    liveChat: { enabled: draft.liveChat },
  };
}

/** The name a draft saves: as typed, or its main website's when left empty, or the old one when there's neither. */
export function nameToSave(draft: Pick<WidgetDraft, "name" | "websites">, previous: string | null = null, ownOrigin = ""): string | undefined {
  return draft.name.trim() || nameFromWebsites(draft.websites, ownOrigin) || previous || undefined;
}

/** Who answers a widget: the receptionist it names, or the default one. */
export function answeringReceptionist(receptionistId: string | null | undefined, receptionists: ReceptionistOption[]): string | null {
  return receptionistId ?? receptionists.find((receptionist) => receptionist.isDefault)?.id ?? null;
}

/** Whether two drafts would save the same widget: the colour as typed, so a half-typed code counts as a change. */
export function sameDraft(a: WidgetDraft, b: WidgetDraft, receptionists: ReceptionistOption[]): boolean {
  const comparable = (draft: WidgetDraft) => JSON.stringify({
    name: draft.name.trim(),
    websites: draft.websites,
    receptionistId: answeringReceptionist(draft.receptionistId, receptionists),
    color: draft.color.trim().toLowerCase(),
    config: configFromDraft(draft),
  });
  return comparable(a) === comparable(b);
}

export type WidgetFilter = "all" | WidgetStatus;

/** Whether a widget is in a filter: All is every widget that isn't revoked. */
export function inFilter(record: Pick<WidgetKeyRecord, "status">, filter: WidgetFilter): boolean {
  return filter === "all" ? record.status !== "revoked" : record.status === filter;
}

/** Whether a widget's name or one of its websites contains the search. */
export function matchesSearch(record: Pick<WidgetKeyRecord, "label" | "allowedOrigins">, search: string): boolean {
  const term = foldForSearch(search.trim());
  return !term || foldForSearch([widgetName(record), ...record.allowedOrigins].join(" ")).includes(term);
}

/** How many widgets each filter holds. */
export function filterCounts(records: ReadonlyArray<Pick<WidgetKeyRecord, "status">>): Record<WidgetFilter, number> {
  const counts: Record<WidgetFilter, number> = { all: 0, active: 0, disabled: 0, revoked: 0 };
  for (const record of records) {
    counts[record.status] += 1;
    if (record.status !== "revoked") counts.all += 1;
  }
  return counts;
}
