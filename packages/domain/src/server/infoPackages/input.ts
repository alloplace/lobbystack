import {
  cleanInfoPackageFirstName,
  isInterfaceLocale,
  isUuid,
  normalizeEmailAddress,
  unknownInfoPackageVariables,
  INFO_PACKAGE_AUDIENCES,
  INFO_PACKAGE_BODY_MAX_LENGTH,
  INFO_PACKAGE_CONTACT_LINE_MAX_LENGTH,
  INFO_PACKAGE_FIRST_NAME_MAX_LENGTH,
  INFO_PACKAGE_ITEM_NAME_MAX_LENGTH,
  INFO_PACKAGE_LINK_DAYS_MAX,
  INFO_PACKAGE_MAILING_ADDRESS_MAX_LENGTH,
  INFO_PACKAGE_MAX_ITEMS,
  INFO_PACKAGE_NAME_MAX_LENGTH,
  INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH,
  INFO_PACKAGE_SENDER_NAME_MAX_LENGTH,
  INFO_PACKAGE_SUBJECT_MAX_LENGTH,
  INFO_PACKAGE_URL_MAX_LENGTH,
  MAX_RECEPTIONISTS_PER_REQUEST,
  type InfoPackageAudience,
  type InfoPackageTranslations,
} from "@lobbystack/shared";

import { failure, isRecord } from "../requestHelpers";

// What the dashboard sends to add and change a package and the sending
// settings, read into this module's types (docs/features/info-packages.md).
// A draft is saved whatever it still lacks, so its owner can stop halfway:
// only switching a package on asks for a complete one.

/** A file or a link as the editor sends it: an item it already has, by id, or a new one. */
export type InfoPackageItemInput = { id?: string; storageObjectId?: string; url?: string; displayName: string };

export type InfoPackageCreateInput = { name: string; offerWhen?: string };

/** What the editor saves, with the revision it read; `items` and `receptionistIds` replace the package's own when given. */
export type InfoPackagePatch = {
  revision: number;
  name?: string;
  offerWhen?: string;
  audience?: InfoPackageAudience;
  receptionistIds?: string[];
  emailSubject?: string;
  emailBody?: string;
  /** Replaces the subject and text in other languages; a language left empty is dropped. */
  emailTranslations?: InfoPackageTranslations;
  linkDays?: number;
  attachFiles?: boolean;
  /** Whether a website chat may show the package's download link instead of emailing it (migration 0173). */
  chatLink?: boolean;
  items?: InfoPackageItemInput[];
};

export type InfoPackageSettingsInput = { senderName: string; replyTo: string; mailingAddress: string; contactLine: string; privacyUrl: string | null };

/**
 * What the team's Send a package sends (docs/features/info-packages.md#sending-by-hand):
 * the address it checked with the person, a first name or null for none, and
 * a package or a request that wasn't sent, from a contact or a call.
 */
export type InfoPackageHandSendInput = { email: string; firstName?: string | null; packageId?: string; requestId?: string; contactId?: string; callId?: string };

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * Lines as the business wrote them, without the spaces and tabs at their
 * ends. A loop, not /[ \t]+$/gm: that pattern goes back over every long run
 * of spaces, and the dashboard reads a package's text before it knows who
 * sent it and before its length is checked.
 */
function linesWithoutEndSpaces(value: string): string {
  return value.replace(/\r\n?/g, "\n").split("\n").map((line) => {
    let end = line.length;
    while (end > 0 && (line[end - 1] === " " || line[end - 1] === "\t")) end -= 1;
    return line.slice(0, end);
  }).join("\n");
}

function readText(value: unknown, field: string, max: number, options: { required?: string; multiline?: boolean } = {}): string {
  if (typeof value !== "string") throw failure(`${field} must be text.`, 400, `invalid_${field}`);
  const text = options.multiline ? linesWithoutEndSpaces(value).trim() : oneLine(value);
  if (!text && options.required) throw failure(options.required, 400, `invalid_${field}`);
  if (text.length > max) throw failure(`${field} can be up to ${max} characters.`, 400, `invalid_${field}`);
  return text;
}

function readName(value: unknown): string {
  return readText(value, "name", INFO_PACKAGE_NAME_MAX_LENGTH, { required: "Give the package a name." });
}

/** An https address with no spaces, or null when the value is empty. */
export function readHttpsUrl(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") throw failure(`${field} must be an https:// address.`, 400, `invalid_${field}`);
  const text = value.trim();
  let url: URL;
  try { url = new URL(text); } catch { throw failure(`${field} must be an https:// address.`, 400, `invalid_${field}`); }
  if (url.protocol !== "https:" || /\s/.test(text) || text.length > INFO_PACKAGE_URL_MAX_LENGTH || url.username || url.password) throw failure(`${field} must be an https:// address.`, 400, `invalid_${field}`);
  return url.toString();
}

function readTemplate(value: unknown, field: "emailSubject" | "emailBody"): string {
  const text = field === "emailSubject"
    ? readText(value, field, INFO_PACKAGE_SUBJECT_MAX_LENGTH)
    : readText(value, field, INFO_PACKAGE_BODY_MAX_LENGTH, { multiline: true });
  const unknown = unknownInfoPackageVariables(text);
  if (unknown.length) throw failure(`Use only {{first_name}}, {{business_name}} and {{package_name}}; not {{${unknown[0]}}}.`, 400, `invalid_${field}`);
  return text;
}

/** The subject and text in other languages (docs/features/info-packages.md#the-text-in-other-languages): by interface language, each with a subject once it has any words. */
function readTranslations(value: unknown): InfoPackageTranslations {
  if (!isRecord(value)) throw failure("emailTranslations must give a subject and a text for each language.", 400, "invalid_emailTranslations");
  const translations: InfoPackageTranslations = {};
  for (const [language, raw] of Object.entries(value)) {
    if (!isInterfaceLocale(language)) throw failure("A translation's language must be en, fr, es or sr.", 400, "invalid_emailTranslations");
    if (!isRecord(raw)) throw failure("Each language needs a subject and a text.", 400, "invalid_emailTranslations");
    const subject = readTemplate(raw.subject ?? "", "emailSubject");
    const text = readTemplate(raw.body ?? "", "emailBody");
    if (!subject && !text) continue;
    if (!subject) throw failure(`Give the text in ${language} a subject.`, 400, "invalid_emailTranslations");
    translations[language] = { subject, body: text };
  }
  return translations;
}

function readItems(value: unknown): InfoPackageItemInput[] {
  if (!Array.isArray(value)) throw failure("items must be a list.", 400, "invalid_items");
  if (value.length > INFO_PACKAGE_MAX_ITEMS) throw failure(`A package holds up to ${INFO_PACKAGE_MAX_ITEMS} files and links.`, 400, "invalid_items");
  return value.map((raw): InfoPackageItemInput => {
    if (!isRecord(raw)) throw failure("Each item must be a file or a link.", 400, "invalid_items");
    const displayName = readText(raw.displayName, "displayName", INFO_PACKAGE_ITEM_NAME_MAX_LENGTH, { required: "Give each file and link a name." });
    const id = raw.id === undefined ? undefined : String(raw.id);
    if (id !== undefined && !isUuid(id)) throw failure("An item's id must be a UUID.", 400, "invalid_items");
    const storageObjectId = raw.storageObjectId === undefined || raw.storageObjectId === null ? undefined : String(raw.storageObjectId);
    const url = readHttpsUrl(raw.url, "url") ?? undefined;
    if (storageObjectId !== undefined && !isUuid(storageObjectId)) throw failure("A file's storageObjectId must be a UUID.", 400, "invalid_items");
    if (storageObjectId !== undefined && url !== undefined) throw failure("Each item is a file or a link, not both.", 400, "invalid_items");
    // An item the package has keeps its file or link, so the editor sends it by its id alone (replaceItems in library.ts).
    if (id === undefined && storageObjectId === undefined && url === undefined) throw failure("Each new item is a file or a link.", 400, "invalid_items");
    return { ...(id ? { id } : {}), ...(storageObjectId ? { storageObjectId } : {}), ...(url ? { url } : {}), displayName };
  });
}

function readReceptionistIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_RECEPTIONISTS_PER_REQUEST || !value.every((id) => typeof id === "string" && isUuid(id))) {
    throw failure("receptionistIds must be a list of receptionist ids.", 400, "invalid_receptionists");
  }
  return [...new Set(value as string[])];
}

export function readInfoPackageCreateInput(body: unknown): InfoPackageCreateInput {
  if (!isRecord(body)) throw failure("Send the package's name.", 400, "invalid_body");
  return { name: readName(body.name), ...(body.offerWhen !== undefined ? { offerWhen: readText(body.offerWhen, "offerWhen", INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH) } : {}) };
}

export function readInfoPackagePatch(body: unknown): InfoPackagePatch {
  if (!isRecord(body)) throw failure("Send the package's changes.", 400, "invalid_body");
  if (typeof body.revision !== "number" || !Number.isInteger(body.revision) || body.revision < 1) throw failure("revision must be the revision the editor read.", 400, "invalid_revision");
  const patch: InfoPackagePatch = { revision: body.revision };
  if (body.name !== undefined) patch.name = readName(body.name);
  if (body.offerWhen !== undefined) patch.offerWhen = readText(body.offerWhen, "offerWhen", INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH);
  if (body.audience !== undefined) {
    if (!(INFO_PACKAGE_AUDIENCES as readonly unknown[]).includes(body.audience)) throw failure("audience must be all or selected.", 400, "invalid_audience");
    patch.audience = body.audience as InfoPackageAudience;
  }
  if (body.receptionistIds !== undefined) patch.receptionistIds = readReceptionistIds(body.receptionistIds);
  if (body.emailSubject !== undefined) patch.emailSubject = readTemplate(body.emailSubject, "emailSubject");
  if (body.emailBody !== undefined) patch.emailBody = readTemplate(body.emailBody, "emailBody");
  if (body.emailTranslations !== undefined) patch.emailTranslations = readTranslations(body.emailTranslations);
  if (body.linkDays !== undefined) {
    if (typeof body.linkDays !== "number" || !Number.isInteger(body.linkDays) || body.linkDays < 1 || body.linkDays > INFO_PACKAGE_LINK_DAYS_MAX) throw failure(`Links can work for 1 to ${INFO_PACKAGE_LINK_DAYS_MAX} days.`, 400, "invalid_linkDays");
    patch.linkDays = body.linkDays;
  }
  if (body.attachFiles !== undefined) {
    if (typeof body.attachFiles !== "boolean") throw failure("attachFiles must be true or false.", 400, "invalid_attachFiles");
    patch.attachFiles = body.attachFiles;
  }
  if (body.chatLink !== undefined) {
    if (typeof body.chatLink !== "boolean") throw failure("chatLink must be true or false.", 400, "invalid_chatLink");
    patch.chatLink = body.chatLink;
  }
  if (body.items !== undefined) patch.items = readItems(body.items);
  return patch;
}

export function readInfoPackageSettingsInput(body: unknown): InfoPackageSettingsInput {
  if (!isRecord(body)) throw failure("Send the sending settings.", 400, "invalid_body");
  const replyTo = readText(body.replyTo ?? "", "replyTo", 320);
  if (replyTo && !normalizeEmailAddress(replyTo)) throw failure("The reply-to address isn't an email address.", 400, "invalid_replyTo");
  return {
    senderName: readText(body.senderName ?? "", "senderName", INFO_PACKAGE_SENDER_NAME_MAX_LENGTH),
    replyTo,
    mailingAddress: readText(body.mailingAddress ?? "", "mailingAddress", INFO_PACKAGE_MAILING_ADDRESS_MAX_LENGTH),
    contactLine: readText(body.contactLine ?? "", "contactLine", INFO_PACKAGE_CONTACT_LINE_MAX_LENGTH),
    privacyUrl: readHttpsUrl(body.privacyUrl, "privacyUrl"),
  };
}

function readOptionalId(value: unknown, field: "packageId" | "requestId" | "contactId" | "callId"): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !isUuid(value)) throw failure(`${field} must be an ID.`, 400, `invalid_${field}`);
  return value;
}

export function readInfoPackageHandSendInput(body: unknown): InfoPackageHandSendInput {
  if (!isRecord(body)) throw failure("Send the address and the package.", 400, "invalid_body");
  const email = readText(body.email ?? "", "email", 320);
  if (!normalizeEmailAddress(email)) throw failure("That isn't an email address.", 400, "invalid_email");
  const input: InfoPackageHandSendInput = { email };
  if (body.firstName === null) input.firstName = null;
  else if (body.firstName !== undefined) {
    const typed = readText(body.firstName, "firstName", INFO_PACKAGE_FIRST_NAME_MAX_LENGTH);
    // The email greets by this name, so one that isn't a name is refused rather than dropped.
    input.firstName = typed ? cleanInfoPackageFirstName(typed) : null;
    if (typed && !input.firstName) throw failure("A first name is letters, with spaces, hyphens or apostrophes between them.", 400, "invalid_firstName");
  }
  const ids = { packageId: readOptionalId(body.packageId, "packageId"), requestId: readOptionalId(body.requestId, "requestId"), contactId: readOptionalId(body.contactId, "contactId"), callId: readOptionalId(body.callId, "callId") };
  if (!ids.packageId && !ids.requestId) throw failure("Choose a package to send.", 400, "invalid_package");
  for (const [field, id] of Object.entries(ids)) if (id) input[field as keyof typeof ids] = id;
  return input;
}
