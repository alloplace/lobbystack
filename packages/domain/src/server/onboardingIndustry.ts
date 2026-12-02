import { eq } from "drizzle-orm";

import { businesses } from "@lobbystack/db";
import { findStarterIndustry } from "@lobbystack/starter-knowledge";

import type { DomainContext } from "./context";
import { submitOnboardingAttribution } from "./onboarding";
import { isStarterIndustryOffered, requestStarterKnowledgeInTransaction, unknownStarterIndustryError } from "./starterKnowledge";

export type OnboardingIndustryInput = {
  userId: string;
  businessId: string;
  /** The industry picked, or null for Skip. */
  industry: string | null;
  /** False when the owner picked an industry but left its starter answers out. */
  starterKnowledge: boolean;
  referralCode?: string | null;
};

/**
 * Finishes onboarding from the industry step (docs/features/starter-knowledge.md),
 * which takes the attribution step's place: it credits a referral and
 * completes the business as that step does, and in the same transaction saves
 * the industry and, unless the owner left them out, queues its starter
 * knowledge for the worker. Skip saves no industry. An industry the
 * deployment doesn't offer is refused like one that doesn't exist. Only an
 * owner or admin may finish, which submitOnboardingAttribution checks. The
 * step doesn't ask how the owner heard about the app, so it leaves the answer
 * a business already has as it is.
 */
export async function submitOnboardingIndustry(context: DomainContext, input: OnboardingIndustryInput): Promise<{ industry: string | null; starterKnowledge: boolean }> {
  const industry = input.industry === null ? null : findStarterIndustry(input.industry);
  if (input.industry !== null && (!industry || !isStarterIndustryOffered(industry.key))) throw unknownStarterIndustryError();
  const starterKnowledge = Boolean(industry) && input.starterKnowledge;
  await submitOnboardingAttribution(context, { userId: input.userId, businessId: input.businessId, referralCode: input.referralCode ?? null }, {
    keepSavedSource: true,
    alsoInTransaction: async (tx) => {
      if (!industry) return;
      if (starterKnowledge) {
        await requestStarterKnowledgeInTransaction(tx, { businessId: input.businessId, industry: industry.key, origin: "onboarding", requestedByUserId: input.userId });
        return;
      }
      // The Knowledge page offers this industry's starter knowledge later.
      await tx.update(businesses).set({ industry: industry.key, updatedAt: new Date() }).where(eq(businesses.id, input.businessId));
    },
  });
  return { industry: industry?.key ?? null, starterKnowledge };
}
