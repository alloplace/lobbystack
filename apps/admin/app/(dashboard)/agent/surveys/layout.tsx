import { notFound } from "next/navigation";

import { surveysEnabled } from "@/lib/surveys-setting";

// The Surveys page, a survey's editor and its results answer "not found" while
// SURVEY_ENABLED is off, as the sidebar then has no Surveys link
// (docs/features/surveys.md#switch-surveys-on).
export default function AgentSurveysLayout({ children }: { children: React.ReactNode }) {
  if (!surveysEnabled()) notFound();
  return children;
}
