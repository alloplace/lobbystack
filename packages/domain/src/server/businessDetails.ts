import { eq } from "drizzle-orm";

import { businesses, businessPublicProfiles, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { businessDetailsSchema, type BusinessDetails, type OnboardingAddress } from "@lobbystack/shared";

import { requireBusinessMembership } from "../authz";
import { saveOnboardingAddressInTransaction } from "./publicProfiles";
import { copySignUpAddressToFirstListingInTransaction } from "./receptionistLocations";

// What the first onboarding step asks for under the business name
// (docs/features/onboarding.md#name-the-business): the owner's name, kept on
// the business, and the street, the postal code and the country, kept as the
// business's address on its public page, which stays unpublished. Where
// receptionists are listings, the address is the first listing's too
// (docs/features/receptionists.md#make-each-receptionist-a-listing).

/** The details as a request sent them, checked; a refusal names the first one that's wrong (400 invalid_business_details). */
export function requireBusinessDetails(value: unknown): BusinessDetails {
  const parsed = businessDetailsSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".");
  throw Object.assign(new Error(field ? `${field}: ${issue?.message}` : issue?.message ?? "The business details aren't valid."), { status: 400, code: "invalid_business_details" });
}

/**
 * Saves the details that were sent and leaves the others as they are. Where
 * receptionists are listings (`listings`, the brand's by default), the
 * address becomes the default listing's own location too, while that listing
 * has none or still holds what the step copied before
 * (copySignUpAddressToFirstListingInTransaction), so a fix made on the step
 * reaches it. actorUserId is who the listing's audit row names. Callers
 * authorize first, in a transaction scoped to the business.
 */
export async function saveBusinessDetailsInTransaction(tx: DatabaseTransaction, input: { businessId: string; details: BusinessDetails; actorUserId: string | null; listings?: boolean | undefined }): Promise<void> {
  const { ownerName, address } = input.details;
  if (ownerName !== undefined) await tx.update(businesses).set({ ownerName, updatedAt: new Date() }).where(eq(businesses.id, input.businessId));
  if (!address) return;
  const previous = await saveOnboardingAddressInTransaction(tx, { businessId: input.businessId, address });
  await copySignUpAddressToFirstListingInTransaction(tx, { businessId: input.businessId, actorUserId: input.actorUserId, address, previous, ...(input.listings !== undefined ? { listings: input.listings } : {}) });
}

/** The first step's details as saved, for the step to show them again. Any member of the business may read them. */
export async function getBusinessDetails(db: Database, input: { userId: string; businessId: string }): Promise<{ ownerName: string | null; address: OnboardingAddress }> {
  return await withBusinessTransaction(db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessMembership(tx, input);
    const [business] = await tx.select({ ownerName: businesses.ownerName }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
    const [page] = await tx.select({ line1: businessPublicProfiles.addressLine1, postalCode: businessPublicProfiles.postalCode, countryCode: businessPublicProfiles.countryCode })
      .from(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, input.businessId)).limit(1);
    return { ownerName: business?.ownerName ?? null, address: { line1: page?.line1 ?? null, postalCode: page?.postalCode ?? null, countryCode: page?.countryCode ?? null } };
  });
}
