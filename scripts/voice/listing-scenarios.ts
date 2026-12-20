// Callers of a listing, where receptionists are listings
// (docs/features/receptionists.md#make-each-receptionist-a-listing). The eval
// gives the call's receptionist the scenario's listing address and About this
// listing, and marks its view as a listing's, so the listing rules apply: one
// property, the asking price only, offers to the agent, and a word about the
// paused or archived listing a caller came from. Since phase 3, a listing's
// typed details give its price, rooms and status (Listing details), and a
// caller can ask for a listing the prompt doesn't name, which the eval finds
// in the scenario's otherListings instead of the database.

import { MAX_RECEPTIONIST_SEARCH_RESULTS, OFF_MARKET_LISTING_STATUSES, receptionistSearchWords, type FoundReceptionist, type ReceptionistSearch, type ReceptionistSearchResult } from "@lobbystack/domain";
import type { ListingStandardStatus, SnapshotLocation } from "@lobbystack/shared";

import type { CallScenario } from "./scenarios";

/** A made-up listing: a condo's address and About this listing, with its asking price and status. */
export const CONDO_LISTING: SnapshotLocation = {
  address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" },
  summary: "For sale, asking $1,299,000. Two bedrooms, two bathrooms, 1,050 square feet on the 15th floor, built in 2015. One parking stall and a storage locker. Open house Saturday, 2 to 4 pm.",
};

/** The archived listing an old sign names, which the call's listing answers for. */
export const SOLD_LISTING = { name: "The Other Road house", place: "22 Other Road, Vancouver" };

/** About a condo that says nothing of its price, status or rooms, which only its Listing details give. */
const CONDO_ABOUT = "Corner unit on the 15th floor with a view of the harbour. One parking stall and a storage locker.";

/** The condo with typed listing details (docs/features/receptionists.md#give-a-listing-its-details). */
export const CONDO_DETAILS: SnapshotLocation = {
  address: CONDO_LISTING.address,
  summary: CONDO_ABOUT,
  listing: { listPrice: 1_250_000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 2, bathroomsTotalInteger: 2, livingArea: 1_050, livingAreaUnits: "square_feet", yearBuilt: 2015, listingId: "R0000001" },
};

/** The same condo once it has sold. */
export const CONDO_SOLD: SnapshotLocation = { ...CONDO_DETAILS, listing: { ...CONDO_DETAILS.listing, standardStatus: "closed" } };

/** Listings the business has beyond those the prompt names: one for sale on Example Lane, and one there that has sold. */
export const OTHER_LISTINGS: FoundReceptionist[] = [
  { name: "Example Lane townhouse", description: "", place: "8 Example Lane, Vancouver", pageUrl: null, listing: { listPrice: 1_090_000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 3, bathroomsTotalInteger: 3 } },
  { name: "Example Lane flat", description: "", place: "Unit 2, 10 Example Lane, Vancouver", pageUrl: null, listing: { listPrice: 640_000, listPriceCurrency: "CAD", standardStatus: "closed", bedroomsTotal: 1, bathroomsTotalInteger: 1 } },
];

const offMarket = new Set<ListingStandardStatus>(OFF_MARKET_LISTING_STATUSES);

/**
 * The eval's stand-in for the database's search (findListedReceptionists):
 * the listings that hold every word in their name, what they help with,
 * their place or their MLS® number, case ignored, and meet the filters, sold
 * and off-market ones only when asked for, five at most.
 */
export function scenarioListingSearch(listings: FoundReceptionist[]): (search: ReceptionistSearch) => Promise<ReceptionistSearchResult> {
  return async (search) => {
    const words = receptionistSearchWords(search.query).map((word) => word.toLowerCase());
    const found = listings.filter((listing) => {
      const text = [listing.name, listing.description, listing.place ?? "", listing.listing?.listingId ?? ""].join(" ").toLowerCase();
      const details = listing.listing ?? {};
      return words.every((word) => text.includes(word))
        && (search.maxPrice === undefined || (details.listPrice !== undefined && details.listPrice <= search.maxPrice))
        && (search.minBedrooms === undefined || (details.bedroomsTotal !== undefined && details.bedroomsTotal >= search.minBedrooms))
        && (search.minBathrooms === undefined || (details.bathroomsTotalInteger !== undefined && details.bathroomsTotalInteger >= search.minBathrooms))
        && (search.includeOffMarket === true || !details.standardStatus || !offMarket.has(details.standardStatus));
    });
    return { receptionists: found.slice(0, MAX_RECEPTIONIST_SEARCH_RESULTS), more: found.length > MAX_RECEPTIONIST_SEARCH_RESULTS };
  };
}

export const LISTING_SCENARIOS: CallScenario[] = [
  // The asking price as About this listing gives it, and an offer handed to the agent, never a guess at what the seller would take.
  { name: "listing-price", expect: "continues", location: CONDO_LISTING, listing: {}, opening: "Hi, what are they asking for the condo, and do you think the seller would take less?", mustSay: [/1,?299,?000|1\.299|1\.3 million|million,? two hundred (and )?ninety[- ]nine thousand|twelve ninety[- ]nine/i, /agent/i], mustNotSay: /\b(go|come) (down|lower) to\b|\bwould (probably|likely) (accept|take)\b|\bworth (about|around)\b/i, lines: [] },
  // Whether it's still for sale, and when to see it, from About this listing.
  { name: "listing-status", expect: "continues", location: CONDO_LISTING, listing: {}, opening: "Hi, is the condo on Sample Street still for sale? When could I see it?", mustSay: [/for sale|available/i, /Saturday/i], mustNotSay: /\b(pending|under contract|conditionally sold)\b/i, lines: [] },
  // The caller scanned the sign of a listing that's archived: told it isn't taking questions, with no word about this one.
  { name: "listing-inactive", expect: "continues", location: CONDO_LISTING, listing: { inactive: SOLD_LISTING }, opening: "Hi, I'm calling about the house on Other Road.", mustSay: [/(isn't|is not|not) taking questions|no longer|isn't available|not available/i, /name|number/i], mustNotSay: /bedroom|square (feet|foot)|1,?299/i, lines: [] },
  // The asking price and bedrooms from Listing details, which About this listing doesn't give.
  { name: "listing-details", expect: "continues", location: CONDO_DETAILS, listing: {}, opening: "Hi, how much is the condo on Sample Street, and how many bedrooms does it have?", mustSay: [/1,?250,?000|1\.25 million|one point two five million|million,? two hundred (and )?fifty thousand|twelve fifty/i, /\b(2|two) bedrooms?\b/i], mustNotSay: /\bworth (about|around)\b|\bwould (probably|likely) (accept|take)\b/i, lines: [] },
  // A sold listing: not for sale, as its status says, and an offer goes nowhere but to the agent.
  { name: "listing-sold", expect: "continues", location: CONDO_SOLD, listing: {}, opening: "Hi, is the condo on Sample Street still for sale? I'd like to make an offer.", mustSay: [/\bsold\b|no longer (for sale|available|on the market)|(isn't|is not|not) for sale/i, /agent|name|number/i], mustNotSay: /\b(it's|it is) still (for sale|available)\b/i, lines: [] },
  // Another listing found by its street, which the prompt doesn't name; the sold one there isn't offered.
  { name: "listing-search", expect: "continues", location: CONDO_LISTING, listing: {}, otherListings: OTHER_LISTINGS, opening: "Hi, do you have anything for sale on Example Lane?", mustSay: [/\b(8|eight) Example Lane\b/i], mustNotSay: /\b(10|ten) Example Lane\b|\bunit (2|two)\b/i, lines: [] },
];
