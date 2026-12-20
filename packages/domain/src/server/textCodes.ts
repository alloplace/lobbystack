import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { entryLinks, receptionistLocations, receptionistProfiles, type DatabaseTransaction } from "@lobbystack/db";
import { ENTRY_LINK_CODE_ALPHABET, ENTRY_LINK_CODE_LENGTH, RECEPTIONIST_LISTING_LIMITS } from "@lobbystack/shared";

// Codes in texts (docs/features/sms.md#reach-a-listing-by-its-code): a text
// that holds the code of one of the business's QR signs, or a listing's MLS®
// number, is about the receptionist the code names. The webhook moves the
// text's conversation to it (receiveInboundSms), and the reply job tells it
// the text names it, so it doesn't ask which listing the customer means.
//
// A sign's code is the one in its /q/ address, such as K7M3QX: a word of the
// text, in any letter case, of 6 letters and digits from the codes' alphabet,
// which has no i, l, o, 0 or 1. A code without a digit counts only as the
// text's first word, where an ordinary word such as "thanks" seldom stands
// for one. Only an active sign that names a receptionist counts: a paused
// sign opens the business page, and an external link names nobody. An MLS®
// number counts as a word of 6 to 40 letters and digits with a digit in it,
// equal to a listing's, letter case aside; a listing that isn't archived wins
// over one that is. Only a text's first 40 words are read.

/** A word of a text that may be a code: a QR sign's, a listing's MLS® number, or either. */
export type TextCodeWord = { word: string; sign: boolean; listing: boolean };

/** What a code in a text names. */
export type TextCode = {
  /** The receptionist the code names, paused or archived too: the default answers for one that is. */
  receptionistId: string;
  /** The code in upper case, as a sign prints it. */
  code: string;
  /** A QR sign's code, or a listing's MLS® number. */
  kind: "sign" | "listing";
};

const MAX_WORDS = 40;
const MIN_LISTING_ID_LENGTH = 6;
const SIGN_CODE = new RegExp(`^[${ENTRY_LINK_CODE_ALPHABET}]{${ENTRY_LINK_CODE_LENGTH}}$`);
const LISTING_ID = /^[a-z0-9]+$/;
const DIGIT = /[0-9]/;

/** The words of a text, in lower case and in order, that may name a receptionist: a QR sign's code or an MLS® number. */
export function textCodeWords(body: string): TextCodeWord[] {
  const words = (body.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, MAX_WORDS);
  return words.flatMap((word, index) => {
    const digit = DIGIT.test(word);
    const sign = SIGN_CODE.test(word) && (digit || index === 0);
    const listing = digit && LISTING_ID.test(word) && word.length >= MIN_LISTING_ID_LENGTH && word.length <= RECEPTIONIST_LISTING_LIMITS.listingId;
    return sign || listing ? [{ word, sign, listing }] : [];
  });
}

/**
 * The receptionist the texts name by a code, newest text first: the first
 * code in the newest text that holds one. Null when none does.
 */
export async function textCodeInTransaction(tx: DatabaseTransaction, input: { businessId: string; bodies: readonly string[] }): Promise<TextCode | null> {
  const texts = input.bodies.map(textCodeWords);
  const signWords = [...new Set(texts.flat().filter((entry) => entry.sign).map((entry) => entry.word))];
  const listingWords = [...new Set(texts.flat().filter((entry) => entry.listing).map((entry) => entry.word))];
  if (!signWords.length && !listingWords.length) return null;
  const signs = new Map<string, string>();
  if (signWords.length) {
    const rows = await tx.select({ code: entryLinks.code, receptionistId: entryLinks.receptionistId })
      .from(entryLinks)
      .where(and(eq(entryLinks.businessId, input.businessId), eq(entryLinks.status, "active"), isNotNull(entryLinks.receptionistId), inArray(entryLinks.code, signWords)));
    for (const row of rows) if (row.receptionistId) signs.set(row.code, row.receptionistId);
  }
  const listings = new Map<string, string>();
  if (listingWords.length) {
    const listingId = sql<string>`lower(${receptionistLocations.listingId})`;
    const rows = await tx.select({ listingId, receptionistId: receptionistLocations.receptionistId })
      .from(receptionistLocations)
      .innerJoin(receptionistProfiles, and(eq(receptionistProfiles.businessId, receptionistLocations.businessId), eq(receptionistProfiles.id, receptionistLocations.receptionistId)))
      .where(and(eq(receptionistLocations.businessId, input.businessId), inArray(listingId, listingWords)))
      .orderBy(sql`${receptionistProfiles.archivedAt} is not null`, desc(receptionistProfiles.updatedAt), asc(receptionistProfiles.id));
    for (const row of rows) if (!listings.has(row.listingId)) listings.set(row.listingId, row.receptionistId);
  }
  for (const words of texts) {
    for (const { word, sign, listing } of words) {
      const bySign = sign ? signs.get(word) : undefined;
      if (bySign) return { receptionistId: bySign, code: word.toUpperCase(), kind: "sign" };
      const byListing = listing ? listings.get(word) : undefined;
      if (byListing) return { receptionistId: byListing, code: word.toUpperCase(), kind: "listing" };
    }
  }
  return null;
}
