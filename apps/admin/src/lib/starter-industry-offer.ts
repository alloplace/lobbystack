import { brandStarterKnowledge, currentBrand, envFlag, type BrandStarterKnowledge } from "@lobbystack/shared";
import { resolveStarterIndustryOffer } from "@lobbystack/starter-knowledge/catalog";

type Environment = Readonly<Record<string, string | undefined>>;

export type StarterIndustryOfferProblem = {
  /** nothing_left: the settings offer no industry, so they are ignored. unknown_key: a key names no industry, so it is passed over. */
  reason: "nothing_left" | "unknown_key";
  /** The keys the settings name that no industry has. */
  unknown: string[];
  detail: string;
};

/**
 * What a server should say, as it starts, about the industries its starter
 * knowledge offers (docs/features/starter-knowledge.md): a key that
 * STARTER_KNOWLEDGE_INCLUDE, STARTER_KNOWLEDGE_EXCLUDE or the brand's file
 * names and no industry has is passed over, and settings that leave no
 * industry are ignored, so the pickers offer them all. Either way the
 * deployment shows something other than what was typed, and no page says
 * why. Null when the settings read as written, where starter knowledge is
 * off, and in a build, which loads the same startup file but serves no one.
 */
export function starterIndustryOfferProblem(env: Environment = process.env, brand: BrandStarterKnowledge | null = brandStarterKnowledge(currentBrand().id)): StarterIndustryOfferProblem | null {
  if (!envFlag(env, "STARTER_KNOWLEDGE_ENABLED") || env.NEXT_PHASE === "phase-production-build") return null;
  const { unknown, ignored } = resolveStarterIndustryOffer({ include: env.STARTER_KNOWLEDGE_INCLUDE, exclude: env.STARTER_KNOWLEDGE_EXCLUDE, brand });
  const keys = unknown.length === 1 ? `the key ${unknown[0]}` : `the keys ${unknown.join(", ")}`;
  if (ignored) {
    return {
      reason: "nothing_left",
      unknown,
      detail: `STARTER_KNOWLEDGE_INCLUDE, STARTER_KNOWLEDGE_EXCLUDE and the brand's starterKnowledge lists leave no industry to offer${unknown.length ? `, and no industry has ${keys}` : ""}. They are ignored, so onboarding, the Knowledge page and the API offer every industry. GET /api/v1/starter-knowledge/industries lists the keys.`,
    };
  }
  if (!unknown.length) return null;
  return {
    reason: "unknown_key",
    unknown,
    detail: `No industry has ${keys}, which STARTER_KNOWLEDGE_INCLUDE, STARTER_KNOWLEDGE_EXCLUDE or the brand's starterKnowledge lists name, so ${unknown.length === 1 ? "it is" : "they are"} passed over. GET /api/v1/starter-knowledge/industries lists the keys.`,
  };
}
