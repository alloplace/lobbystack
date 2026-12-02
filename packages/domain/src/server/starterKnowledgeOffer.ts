import { brandStarterKnowledge, currentBrand, type BrandStarterKnowledge } from "@lobbystack/shared";
import { resolveStarterIndustryOffer, type StarterIndustry, type StarterIndustryOfferResult } from "@lobbystack/starter-knowledge";

// Which industries this deployment offers (docs/features/starter-knowledge.md).
// A brand's brand.json may name the ones to show or to leave out, as
// RealInfoBot's names the two real estate ones, and the admin's
// STARTER_KNOWLEDGE_INCLUDE and STARTER_KNOWLEDGE_EXCLUDE variables take the
// place of those lists on one deployment. Onboarding's industry step, the
// Knowledge page's card and the v1 API all offer the same ones, and refuse
// any other. A business keeps an industry it already has, and an operator's
// upgrade reaches it, whether or not it is still on offer.

type Environment = Readonly<Record<string, string | undefined>>;

/** What the deployment's settings come to: the industries on offer, the keys they name that no industry has, and whether they were ignored for offering nothing. */
export function starterIndustryOffer(source: Environment = process.env, brand: BrandStarterKnowledge | null = brandStarterKnowledge(currentBrand().id)): StarterIndustryOfferResult {
  return resolveStarterIndustryOffer({ include: source.STARTER_KNOWLEDGE_INCLUDE, exclude: source.STARTER_KNOWLEDGE_EXCLUDE, brand });
}

/** The industries this deployment offers, in the order the picker shows them. */
export function listOfferedStarterIndustries(source?: Environment, brand?: BrandStarterKnowledge | null): StarterIndustry[] {
  return starterIndustryOffer(source, brand).industries;
}

/** Their keys, which the admin's pages hand to the picker. */
export function offeredStarterIndustryKeys(source?: Environment, brand?: BrandStarterKnowledge | null): string[] {
  return listOfferedStarterIndustries(source, brand).map((industry) => industry.key);
}

/** Whether this deployment offers the industry with this key. */
export function isStarterIndustryOffered(key: string, source?: Environment, brand?: BrandStarterKnowledge | null): boolean {
  return listOfferedStarterIndustries(source, brand).some((industry) => industry.key === key);
}
