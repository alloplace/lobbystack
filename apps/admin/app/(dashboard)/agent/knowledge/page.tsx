import { isStarterKnowledgeEnabled } from "@lobbystack/domain";
import { LiveKnowledgeSurface } from "@/components/live-knowledge-surface";

export default function AgentKnowledgePage() { return <LiveKnowledgeSurface starterKnowledge={isStarterKnowledgeEnabled()} />; }
