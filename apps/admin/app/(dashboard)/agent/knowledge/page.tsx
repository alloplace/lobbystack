import { isStarterKnowledgeEnabled, offeredStarterIndustryKeys } from "@lobbystack/domain";
import { LiveKnowledgeSurface } from "@/components/live-knowledge-surface";

// The starter knowledge card shows where STARTER_KNOWLEDGE_ENABLED is on, and its
// picker offers the industries this deployment does (docs/features/starter-knowledge.md).
export default function AgentKnowledgePage() {
  const starterKnowledge = isStarterKnowledgeEnabled();
  return <LiveKnowledgeSurface offeredIndustries={starterKnowledge ? offeredStarterIndustryKeys() : undefined} starterKnowledge={starterKnowledge} />;
}
