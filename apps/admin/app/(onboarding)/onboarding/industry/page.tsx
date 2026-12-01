import { redirect } from "next/navigation";

import { isStarterKnowledgeEnabled } from "@lobbystack/domain";
import { OnboardingIndustrySurface } from "@/components/onboarding-industry-surface";
import { requireOnboardingStage } from "@/lib/onboarding-route";

// Onboarding's last step where STARTER_KNOWLEDGE_ENABLED is on, in the
// attribution step's place (docs/features/starter-knowledge.md). Without it,
// the attribution step stays.
export default async function OnboardingIndustryPage() {
  if (!isStarterKnowledgeEnabled()) redirect("/onboarding/attribution");
  await requireOnboardingStage("/onboarding/industry");
  return <OnboardingIndustrySurface />;
}
