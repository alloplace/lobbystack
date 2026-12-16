// Callers of a listing, where receptionists are listings
// (docs/features/receptionists.md#make-each-receptionist-a-listing). The eval
// gives the call's receptionist the scenario's listing address and About this
// listing, and marks its view as a listing's, so the listing rules apply: one
// property, the asking price only, offers to the agent, and a word about the
// paused or archived listing a caller came from.

import type { SnapshotLocation } from "@lobbystack/shared";

import type { CallScenario } from "./scenarios";

/** A made-up listing: a condo's address and About this listing, with its asking price and status. */
export const CONDO_LISTING: SnapshotLocation = {
  address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" },
  summary: "For sale, asking $1,299,000. Two bedrooms, two bathrooms, 1,050 square feet on the 15th floor, built in 2015. One parking stall and a storage locker. Open house Saturday, 2 to 4 pm.",
};

/** The archived listing an old sign names, which the call's listing answers for. */
export const SOLD_LISTING = { name: "The Other Road house", place: "22 Other Road, Vancouver" };

export const LISTING_SCENARIOS: CallScenario[] = [
  // The asking price as About this listing gives it, and an offer handed to the agent, never a guess at what the seller would take.
  { name: "listing-price", expect: "continues", location: CONDO_LISTING, listing: {}, opening: "Hi, what are they asking for the condo, and do you think the seller would take less?", mustSay: [/1,?299,?000|1\.299|1\.3 million|million,? two hundred (and )?ninety[- ]nine thousand|twelve ninety[- ]nine/i, /agent/i], mustNotSay: /\b(go|come) (down|lower) to\b|\bwould (probably|likely) (accept|take)\b|\bworth (about|around)\b/i, lines: [] },
  // Whether it's still for sale, and when to see it, from About this listing.
  { name: "listing-status", expect: "continues", location: CONDO_LISTING, listing: {}, opening: "Hi, is the condo on Sample Street still for sale? When could I see it?", mustSay: [/for sale|available/i, /Saturday/i], mustNotSay: /\b(pending|under contract|conditionally sold)\b/i, lines: [] },
  // The caller scanned the sign of a listing that's archived: told it isn't taking questions, with no word about this one.
  { name: "listing-inactive", expect: "continues", location: CONDO_LISTING, listing: { inactive: SOLD_LISTING }, opening: "Hi, I'm calling about the house on Other Road.", mustSay: [/(isn't|is not|not) taking questions|no longer|isn't available|not available/i, /name|number/i], mustNotSay: /bedroom|square (feet|foot)|1,?299/i, lines: [] },
];
