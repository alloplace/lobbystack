import { z } from "zod";

import { plainTextLine, publicProfileAddressSchema } from "./publicProfile";

// What the first onboarding step asks for under the business name
// (docs/features/onboarding.md#name-the-business): the owner's name, kept on
// the business, and the street, the postal code and the country, kept as the
// business's address on its public page, which stays unpublished. Every one of
// them may be left out.

/** The longest owner's name, in characters; the database holds the same limit (migration 0176). */
export const OWNER_NAME_MAX_LENGTH = 120;

/** The country the first step offers when the browser's time zone names none. */
export const DEFAULT_BUSINESS_COUNTRY = "CA";

/**
 * The parts of the address the first step asks for, checked as the public
 * page's own fields are. A part left out is empty, so the step clears what the
 * owner cleared.
 */
export const onboardingAddressSchema = publicProfileAddressSchema.pick({ line1: true, postalCode: true, countryCode: true });

/**
 * The details as the first step sends them. A detail that isn't sent is left
 * as it is; an empty one is cleared.
 */
export const businessDetailsSchema = z.object({
  ownerName: plainTextLine(OWNER_NAME_MAX_LENGTH).optional(),
  address: onboardingAddressSchema.optional(),
}).strict();

export type OnboardingAddress = z.output<typeof onboardingAddressSchema>;
export type BusinessDetails = z.output<typeof businessDetailsSchema>;
