import { isSurveyTemplatesEnabled } from "@lobbystack/domain";
import { LiveSurveysSurface } from "@/components/live-surveys-surface";

// The template library shows under the surveys where SURVEY_TEMPLATES_ENABLED
// is on (docs/features/surveys.md#start-from-a-template).
export default function AgentSurveysPage() { return <LiveSurveysSurface templates={isSurveyTemplatesEnabled()} />; }
