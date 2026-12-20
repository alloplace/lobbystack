import { and, asc, desc, eq, gte, ilike, isNull, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";

import { businesses, businessPublicProfiles, receptionistLocations, receptionistProfiles, searchPattern, withBusinessTransaction } from "@lobbystack/db";
import { isUuid, listingDetailsOf, locationAddress, locationPlace, receptionistsAreListings, type ListingStandardStatus, type SnapshotListingDetails } from "@lobbystack/shared";

import type { DomainContext } from "./context";
import { businessPageUrl } from "./knowledge";
import { loadReceptionistLocationsInTransaction } from "./receptionistLocations";
import { receptionistPageUrlOf } from "./snapshotKnowledge";

// Finding one of the business's other receptionists for a person who asks for
// it, when the prompt names only some of them (more than 12 listed, the
// snapshot's moreReceptionists): the receptionist's findReceptionists tool
// (agent-core's receptionistSearch.ts) reads the database here when it's used.
// Only listed, active receptionists that aren't archived are found, never the
// one answering, so a search can't reach a receptionist the business page
// doesn't show. Where receptionists are listings, a search can also ask for a
// highest price and the fewest bedrooms and bathrooms, and sold or off-market
// listings are left out unless it asks for them.

/** The most receptionists one search gives. */
export const MAX_RECEPTIONIST_SEARCH_RESULTS = 5;
/** The most words a search matches, and the longest word, in characters. */
export const MAX_RECEPTIONIST_SEARCH_WORDS = 8;
export const MAX_RECEPTIONIST_SEARCH_WORD_LENGTH = 60;

/** Listing statuses of a home that is sold or off the market, which a search leaves out unless asked for them. */
export const OFF_MARKET_LISTING_STATUSES = ["closed", "withdrawn", "expired", "canceled"] as const satisfies readonly ListingStandardStatus[];

export type ReceptionistSearch = {
  businessId: string;
  /** The receptionist answering, which a search never gives. */
  answeringReceptionistId?: string | undefined;
  /** Words that each receptionist found holds in its name, what it helps with, its address or its MLS® number. */
  query?: string | undefined;
  /** Listings only: the highest asking price, in the listings' own currency. */
  maxPrice?: number | undefined;
  /** Listings only: the fewest bedrooms. */
  minBedrooms?: number | undefined;
  /** Listings only: the fewest bathrooms. */
  minBathrooms?: number | undefined;
  /** Listings only: whether sold and off-market listings may be given too. */
  includeOffMarket?: boolean | undefined;
  /** Whether the business's receptionists are listings; the brand's setting when left out. */
  listings?: boolean | undefined;
};

/** A receptionist a search found: what it helps with, where it is, its page while the business page is published, and its listing details. */
export type FoundReceptionist = {
  name: string;
  description: string;
  place: string | null;
  pageUrl: string | null;
  listing: SnapshotListingDetails | null;
};

export type ReceptionistSearchResult = { receptionists: FoundReceptionist[]; more: boolean };

/**
 * The words a search matches: split at spaces, each without the punctuation
 * around it ("#1504," is 1504), the same word once, eight at most and each
 * cut at 60 characters.
 */
export function receptionistSearchWords(query: string | undefined): string[] {
  const words = new Map<string, string>();
  for (const part of (query ?? "").split(/\s+/)) {
    const word = part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").slice(0, MAX_RECEPTIONIST_SEARCH_WORD_LENGTH);
    if (word && !words.has(word.toLowerCase())) words.set(word.toLowerCase(), word);
    if (words.size === MAX_RECEPTIONIST_SEARCH_WORDS) break;
  }
  return [...words.values()];
}

/** One word, found in any of a receptionist's fields: a postal code matches with or without its space. */
function holdsWord(word: string): SQL {
  const pattern = searchPattern(word);
  return or(
    ilike(receptionistProfiles.name, pattern),
    ilike(receptionistProfiles.description, pattern),
    ilike(receptionistLocations.unitNumber, pattern),
    ilike(receptionistLocations.streetNumber, pattern),
    ilike(receptionistLocations.streetName, pattern),
    ilike(receptionistLocations.city, pattern),
    ilike(receptionistLocations.stateOrProvince, pattern),
    ilike(sql`replace(${receptionistLocations.postalCode}, ' ', '')`, searchPattern(word.replaceAll(" ", ""))),
    ilike(receptionistLocations.listingId, pattern),
  )!;
}

/** A listing search's filters: a detail asked for leaves out the listings without it. */
function listingFilters(input: ReceptionistSearch): SQL[] {
  return [
    ...(input.maxPrice !== undefined ? [lte(receptionistLocations.listPrice, input.maxPrice)] : []),
    ...(input.minBedrooms !== undefined ? [gte(receptionistLocations.bedroomsTotal, input.minBedrooms)] : []),
    ...(input.minBathrooms !== undefined ? [gte(receptionistLocations.bathroomsTotalInteger, input.minBathrooms)] : []),
    ...(input.includeOffMarket ? [] : [or(isNull(receptionistLocations.standardStatus), notInArray(receptionistLocations.standardStatus, [...OFF_MARKET_LISTING_STATUSES]))!]),
  ];
}

/**
 * The business's listed, active receptionists that hold every word of the
 * query (none without a word, except where receptionists are listings, which
 * search by their filters alone too) and, where receptionists are listings,
 * meet its filters: five at most
 * in the Receptionists page's order (the default first), and whether more
 * match. Runs in the business's own RLS context as the worker, so another
 * business's receptionists are never found.
 */
export async function findListedReceptionists(context: DomainContext, input: ReceptionistSearch): Promise<ReceptionistSearchResult> {
  const listings = input.listings ?? receptionistsAreListings();
  const words = receptionistSearchWords(input.query);
  // Elsewhere only words search, so a query without one ("?") finds nobody rather than the first five.
  if (!listings && !words.length) return { receptionists: [], more: false };
  const { businessId } = input;
  return await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => {
    const [business] = await tx.select({ slug: businesses.slug, published: businessPublicProfiles.published })
      .from(businesses)
      .leftJoin(businessPublicProfiles, eq(businessPublicProfiles.businessId, businesses.id))
      .where(eq(businesses.id, businessId))
      .limit(1);
    if (!business) return { receptionists: [], more: false };
    const answering = input.answeringReceptionistId && isUuid(input.answeringReceptionistId) ? input.answeringReceptionistId : null;
    const rows = await tx.select({ id: receptionistProfiles.id, name: receptionistProfiles.name, description: receptionistProfiles.description, handle: receptionistProfiles.handle, isDefault: receptionistProfiles.isDefault })
      .from(receptionistProfiles)
      .leftJoin(receptionistLocations, and(eq(receptionistLocations.businessId, receptionistProfiles.businessId), eq(receptionistLocations.receptionistId, receptionistProfiles.id)))
      .where(and(
        eq(receptionistProfiles.businessId, businessId),
        isNull(receptionistProfiles.archivedAt),
        // The default receptionist is always listed and active.
        or(eq(receptionistProfiles.isDefault, true), and(eq(receptionistProfiles.listed, true), eq(receptionistProfiles.status, "active"))),
        ...(answering ? [ne(receptionistProfiles.id, answering)] : []),
        ...words.map(holdsWord),
        ...(listings ? listingFilters(input) : []),
      ))
      .orderBy(desc(receptionistProfiles.isDefault), asc(receptionistProfiles.sortOrder), sql`lower(${receptionistProfiles.name})`, asc(receptionistProfiles.id))
      .limit(MAX_RECEPTIONIST_SEARCH_RESULTS + 1);
    const found = rows.slice(0, MAX_RECEPTIONIST_SEARCH_RESULTS);
    const locations = found.length ? await loadReceptionistLocationsInTransaction(tx, { businessId, receptionistIds: found.map((row) => row.id) }) : new Map();
    const publicPageUrl = businessPageUrl(business.slug, business.published === true);
    return {
      receptionists: found.map((row) => {
        const location = locations.get(row.id);
        return {
          name: row.name,
          description: row.description,
          place: location ? locationPlace(locationAddress(location), { withUnit: true }) : null,
          pageUrl: receptionistPageUrlOf(row, publicPageUrl) ?? null,
          listing: location ? listingDetailsOf(location) ?? null : null,
        };
      }),
      more: rows.length > MAX_RECEPTIONIST_SEARCH_RESULTS,
    };
  });
}
