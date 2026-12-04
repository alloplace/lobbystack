import { LiveSurveyResultsSurface } from "@/components/live-survey-results-surface";

export default async function AgentSurveyResultsPage({ params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;
  return <LiveSurveyResultsSurface surveyId={surveyId} />;
}
