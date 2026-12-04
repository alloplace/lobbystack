import { LiveSurveyEditorSurface } from "@/components/live-survey-editor-surface";

export default async function AgentSurveyEditorPage({ params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;
  return <LiveSurveyEditorSurface surveyId={surveyId} />;
}
