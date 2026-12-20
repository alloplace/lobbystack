import { and, asc, desc, eq, sql } from "drizzle-orm";
import { parsePhoneNumberFromString } from "libphonenumber-js/min";

import { businessPublicProfiles, businesses, infoPackageSettings, phoneNumbers, type DatabaseTransaction } from "@lobbystack/db";

// Who an appointment text is from. Canada's anti-spam law (CASL s. 6(2) and
// the CRTC's regulations, SOR/2012-36 s. 2) asks every commercial text, a
// reminder or a confirmation included, to say who sent it, with a mailing
// address and a phone number, email or website that reaches them. Each
// appointment text carries the line before its opt-out line
// (docs/features/sms.md#put-the-address-and-phone-in-appointment-texts).

/** The address and the ways to reach the business that the line is made from. */
export type SenderIdentificationParts = {
  address: string | null;
  /** The business's own number, in E.164. */
  phone: string | null;
  email: string | null;
  website: string | null;
};

// The GSM-7 alphabet's letters and signs, its escaped ones included. A text
// with any other character goes in UCS-2, at 70 characters a segment instead
// of 160, so the line keeps to these where it can.
const GSM7 = new Set(Array.from("@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€"));

/**
 * The line in GSM-7 where a letter allows it: a letter GSM-7 lacks loses its
 * accent (Côte, Château and L'Île become Cote, Chateau and L'Ile, as Canada
 * Post accepts them), and curly quotes and long dashes become plain ones.
 * Letters GSM-7 has stay, so Montréal and Lévis keep theirs. A character with
 * no plain form stays as it is.
 */
function inGsm7(text: string): string {
  const plain = text
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g, "\"")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ");
  return Array.from(plain, (character) => {
    if (GSM7.has(character)) return character;
    const bare = character.normalize("NFD").replace(/\p{M}/gu, "");
    return bare && Array.from(bare).every((part) => GSM7.has(part)) ? bare : character;
  }).join("");
}

/** A number as a text writes it: (604) 555-0100 in North America, +44 20 7946 0958 elsewhere. */
export function formatPhoneForText(e164: string): string {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed?.isValid()) return e164;
  return parsed.countryCallingCode === "1" ? parsed.formatNational() : parsed.formatInternational();
}

/** The address on the business's public page, on one line: its lines, then the city with the region and postal code. */
export function publicProfileAddress(profile: { line1: string | null; line2: string | null; city: string | null; region: string | null; postalCode: string | null }): string {
  const part = (value: string | null) => value?.trim() ?? "";
  const regionLine = [part(profile.region), part(profile.postalCode)].filter(Boolean).join(" ");
  const cityLine = [part(profile.city), regionLine].filter(Boolean).join(", ");
  return [part(profile.line1), part(profile.line2), cityLine].filter(Boolean).join(", ");
}

/** An address typed on several lines, on one. */
function oneLine(address: string): string {
  return address
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\s+/g, " ").trim().replace(/[\s,;]+$/, ""))
    .filter(Boolean)
    .join(", ");
}

/**
 * The line: the mailing address and one way to reach the business, its own
 * phone number first, then its public email, then its website, such as
 * "123 Main St, Vancouver, BC V6B 1A1, (604) 555-0100." Whatever of the two
 * there is when one is missing, and null with neither.
 */
export function senderIdentification(parts: SenderIdentificationParts): string | null {
  const address = parts.address ? oneLine(parts.address) : "";
  const website = parts.website?.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "") ?? "";
  const contact = parts.phone?.trim() ? formatPhoneForText(parts.phone.trim()) : parts.email?.trim() || website;
  const line = [address, contact].filter(Boolean).join(", ").replace(/[\s.,;:]+$/, "");
  return line ? `${inGsm7(line)}.` : null;
}

/**
 * A business's own number that answers calls, as the line gives it: its
 * newest active voice number, one that isn't being released first, as
 * businessSmsNumber picks the number it texts from. Null when it has none.
 */
async function businessVoiceNumber(tx: DatabaseTransaction, businessId: string): Promise<string | null> {
  return (await tx.select({ e164: phoneNumbers.e164 }).from(phoneNumbers)
    .where(and(eq(phoneNumbers.businessId, businessId), eq(phoneNumbers.status, "active"), eq(phoneNumbers.voiceEnabled, true)))
    .orderBy(sql`${phoneNumbers.reclaimScheduledAt} is not null`, desc(phoneNumbers.createdAt), asc(phoneNumbers.id))
    .limit(1))[0]?.e164 ?? null;
}

/**
 * The line for a business's appointment texts. The address is the mailing
 * address saved in its sending settings for packages, which it typed for the
 * same law, or else its public page's address, published or not. The phone
 * is its own number; without one, its public email or website.
 */
export async function loadSenderIdentificationInTransaction(tx: DatabaseTransaction, businessId: string): Promise<string | null> {
  const [settings] = await tx.select({ mailingAddress: infoPackageSettings.mailingAddress }).from(infoPackageSettings).where(eq(infoPackageSettings.businessId, businessId)).limit(1);
  const [profile] = await tx.select({ line1: businessPublicProfiles.addressLine1, line2: businessPublicProfiles.addressLine2, city: businessPublicProfiles.city, region: businessPublicProfiles.region, postalCode: businessPublicProfiles.postalCode, publicEmail: businessPublicProfiles.publicEmail })
    .from(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, businessId)).limit(1);
  const [business] = await tx.select({ websiteUrl: businesses.websiteUrl }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return senderIdentification({
    address: settings?.mailingAddress.trim() ? settings.mailingAddress : profile ? publicProfileAddress(profile) : null,
    phone: await businessVoiceNumber(tx, businessId),
    email: profile?.publicEmail ?? null,
    website: business?.websiteUrl ?? null,
  });
}
