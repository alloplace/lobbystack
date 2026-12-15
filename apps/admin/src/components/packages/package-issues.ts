import { INFO_PACKAGE_LINK_DAYS_MAX, normalizeEmailAddress, unknownInfoPackageVariables, type InfoPackageAudience } from "@lobbystack/shared";

import type { PackageDetail, PackageSettings } from "./package-queries";

// What keeps a package from going out, worked out on the page from the draft
// being edited and the business's saved sending settings, so a click of Save,
// Switch on or Send a test can mark in red what to fix before the server
// refuses it. Nothing is marked before such a click
// (docs/features/info-packages.md#know-what-keeps-a-package-from-sending).
// The server's rules are the same: the package's issues in
// packages/domain/src/server/infoPackages/library.ts, the send's checks in
// sending.ts and the inputs in input.ts.

export type PackageIssue = PackageDetail["issues"][number];

/** The editor's fields that a problem can point at, in the order they come on the page. */
export const PACKAGE_FIELDS = ["name", "items", "subject", "body", "translations", "linkDays", "receptionists"] as const;
export type PackageField = (typeof PACKAGE_FIELDS)[number];
/** Each field's red message, if it has one. */
export type PackageMarks = Record<PackageField, string | undefined>;

/** The sending settings no package email goes without (infoPackageSettingsComplete in settings.ts). */
export const REQUIRED_SETTINGS = ["senderName", "replyTo", "mailingAddress"] as const;
export type RequiredSetting = (typeof REQUIRED_SETTINGS)[number];
export type SettingsField = RequiredSetting | "contactLine" | "privacyUrl";

type SavedSettings = Pick<PackageSettings, RequiredSetting | "saved">;

/** The required settings the saved settings lack. Until they are saved once, all of them: the suggested values don't count. */
export function missingSettings(settings: SavedSettings): RequiredSetting[] {
  return settings.saved ? REQUIRED_SETTINGS.filter((name) => !settings[name].trim()) : [...REQUIRED_SETTINGS];
}

type DraftLike = { emailSubject: string; items: readonly unknown[]; audience: InfoPackageAudience; receptionistIds: readonly string[] };

const ORDER: readonly PackageIssue[] = ["no_items", "no_subject", "no_receptionists", "settings_incomplete"];

/**
 * What keeps the package as drafted from being switched on, in the order its
 * fields come on the page. The settings count once their query has answered;
 * until then, and for any reason the page doesn't know, the saved package's
 * own list says.
 */
export function draftIssues(draft: DraftLike, settings: SavedSettings | undefined, savedIssues: readonly PackageIssue[]): PackageIssue[] {
  const found = new Set<PackageIssue>(savedIssues.filter((issue) => !ORDER.includes(issue)));
  if (!draft.items.length) found.add("no_items");
  if (!draft.emailSubject.trim()) found.add("no_subject");
  if (draft.audience === "selected" && !draft.receptionistIds.length) found.add("no_receptionists");
  if (settings ? missingSettings(settings).length > 0 : savedIssues.includes("settings_incomplete")) found.add("settings_incomplete");
  return [...ORDER.filter((issue) => found.has(issue)), ...[...found].filter((issue) => !ORDER.includes(issue))];
}

/** Whether an issue stops a test email too: a test needs everything but the receptionists, and goes from a draft (sending.ts). */
export function blocksTest(issue: PackageIssue): boolean {
  return issue !== "no_receptionists";
}

/** The field each issue is fixed in; the settings are fixed on the Autoresponders page. */
export const ISSUE_FIELDS: Partial<Record<PackageIssue, PackageField>> = { no_items: "items", no_subject: "subject", no_receptionists: "receptionists" };

/** Whether a link's days are a whole number the server keeps: 1 to the most. */
export function validLinkDays(value: string): boolean {
  const days = Number(value);
  return /^\d+$/.test(value.trim()) && Number.isInteger(days) && days >= 1 && days <= INFO_PACKAGE_LINK_DAYS_MAX;
}

/** A text in another language the server would refuse: a text without a subject, or a variable it doesn't know (input.ts). */
export function translationProblems(entry: { subject: string; body: string }): { subject: boolean; body: boolean } {
  return {
    subject: (!entry.subject.trim() && Boolean(entry.body.trim())) || unknownInfoPackageVariables(entry.subject).length > 0,
    body: unknownInfoPackageVariables(entry.body).length > 0,
  };
}

/** Whether a file or link's name is missing, which the server refuses. */
export const itemNameMissing = (item: { displayName: string }) => !item.displayName.trim();

type ProblemDraft = { name: string; linkDays: string; emailSubject: string; emailBody: string; items: readonly { displayName: string }[]; translations: readonly { subject: string; body: string }[] };

/** What a save of the draft would be refused for, by field, as keys in the packages namespace (the server's checks in input.ts). */
export function draftProblems(draft: ProblemDraft): Partial<Record<PackageField, string>> {
  const problems: Partial<Record<PackageField, string>> = {};
  if (!draft.name.trim()) problems.name = "fields.nameMissing";
  if (draft.items.some(itemNameMissing)) problems.items = "fields.itemName";
  if (unknownInfoPackageVariables(draft.emailSubject).length) problems.subject = "errors.variables";
  if (unknownInfoPackageVariables(draft.emailBody).length) problems.body = "errors.variables";
  if (draft.translations.some((entry) => [entry.subject, entry.body].some((text) => unknownInfoPackageVariables(text).length))) problems.translations = "errors.variables";
  else if (draft.translations.some((entry) => translationProblems(entry).subject)) problems.translations = "errors.translations";
  if (!validLinkDays(draft.linkDays)) problems.linkDays = "fields.linkDays";
  return problems;
}

/** The sending settings' fields, in the order they come on their card. */
export const SETTINGS_FIELDS = ["senderName", "replyTo", "mailingAddress", "contactLine", "privacyUrl"] as const satisfies readonly SettingsField[];

/**
 * What keeps the sending settings from being saved, by field, as keys in the
 * packages namespace: a required one left empty, which the card asks for
 * before it saves though the server would keep it empty, and a value the
 * server would refuse (readInfoPackageSettingsInput in input.ts).
 */
export function settingsProblems(form: Record<SettingsField, string>): Partial<Record<SettingsField, string>> {
  const problems: Partial<Record<SettingsField, string>> = {};
  for (const name of REQUIRED_SETTINGS) if (!form[name].trim()) problems[name] = "settings.required";
  if (form.replyTo.trim() && !normalizeEmailAddress(form.replyTo)) problems.replyTo = "errors.replyTo";
  const privacyUrl = form.privacyUrl.trim();
  if (privacyUrl && !/^https:\/\/\S+$/.test(privacyUrl)) problems.privacyUrl = "errors.privacyUrl";
  return problems;
}

const FIELDS_BY_CODE: Record<string, PackageField> = {
  invalid_name: "name",
  info_package_name_taken: "name",
  invalid_items: "items",
  invalid_displayName: "items",
  invalid_url: "items",
  invalid_emailSubject: "subject",
  invalid_emailBody: "body",
  invalid_emailTranslations: "translations",
  invalid_linkDays: "linkDays",
  invalid_receptionists: "receptionists",
};

const SETTINGS_BY_CODE: Record<string, SettingsField> = {
  invalid_senderName: "senderName",
  invalid_replyTo: "replyTo",
  invalid_mailingAddress: "mailingAddress",
  invalid_contactLine: "contactLine",
  invalid_privacyUrl: "privacyUrl",
};

function codeOf(error: unknown): string | undefined {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code : undefined;
}

/** The package field a refused save points at, by the code the server sent. */
export function packageFieldOfError(error: unknown): PackageField | undefined {
  const code = codeOf(error);
  return code && Object.hasOwn(FIELDS_BY_CODE, code) ? FIELDS_BY_CODE[code] : undefined;
}

/** The settings field a refused save of the sending settings points at. */
export function settingsFieldOfError(error: unknown): SettingsField | undefined {
  const code = codeOf(error);
  return code && Object.hasOwn(SETTINGS_BY_CODE, code) ? SETTINGS_BY_CODE[code] : undefined;
}

/** Whether a refused switch-on or send says the package or the settings lack something, which the page then marks. */
export function isNotReady(error: unknown): boolean {
  const code = codeOf(error);
  return code === "info_package_not_ready" || code === "info_package_incomplete";
}

/** Where the sending settings are, on the Autoresponders page. */
export const SENDING_SETTINGS_ANCHOR = "sending-settings";
