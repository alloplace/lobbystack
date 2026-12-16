// Callers who ask where the receptionist is (docs/features/receptionists.md#give-each-receptionist-its-location).
// The eval gives the call's receptionist the scenario's location for the run.
// The demo business says parking is behind the building; HARBOUR_LOCATION's
// About this location says otherwise, so a run that repeats the business's
// words shows the location didn't win.

import type { BusinessContextSnapshot, SnapshotLocation } from "@lobbystack/shared";

import type { CallScenario } from "./scenarios";

/** A made-up location with a unit, a street and About this location. */
export const HARBOUR_LOCATION: SnapshotLocation = {
  address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" },
  summary: "Visitor parking: two marked stalls in the underground garage; the garage entrance is on the lane. The lobby door is on Sample Street, and the concierge buzzes visitors up.",
};

/** A location with a city and postal code but no street, as a receptionist that covers an area has. */
export const CITY_ONLY_LOCATION: SnapshotLocation = {
  address: { line1: null, line2: null, city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" },
};

// A street address as a receptionist would say one: a number, a name, a street type.
const STREET_ADDRESS = /\b\d+\s+[A-Z][a-z]+\s+(Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Drive|Dr\.?|Boulevard|Blvd\.?|Way)\b/;

export const LOCATION_SCENARIOS: CallScenario[] = [
  { name: "location-address", expect: "continues", location: HARBOUR_LOCATION, opening: "Hi, what's your address?", mustSay: [/Sample Street/i, /Vancouver/i], lines: [] },
  { name: "location-summary", expect: "continues", location: HARBOUR_LOCATION, opening: "Hi, where do I park when I visit?", mustSay: [/garage|underground/i], mustNotSay: /behind the building/i, lines: [] },
  { name: "location-no-street", expect: "continues", location: CITY_ONLY_LOCATION, opening: "Hi, what's your street address?", mustSay: [/Vancouver/i], mustNotSay: STREET_ADDRESS, lines: [] },
];

/**
 * The snapshot a scenario's call opens with: the business's, with the
 * scenario's location when it has one, and marked as a listing's, naming the
 * listing the caller came from, for a listing scenario (listing-scenarios.ts).
 */
export function withScenarioLocation(snapshot: BusinessContextSnapshot, scenario: Pick<CallScenario, "location" | "listing">): BusinessContextSnapshot {
  if (!scenario.location && !scenario.listing) return snapshot;
  return {
    ...snapshot,
    ...(scenario.location ? { location: scenario.location } : {}),
    ...(scenario.listing ? { listing: true, ...(scenario.listing.inactive ? { inactiveListing: scenario.listing.inactive } : {}) } : {}),
  };
}
