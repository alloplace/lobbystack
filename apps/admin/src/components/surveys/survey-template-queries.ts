import type { SurveyTemplateDetail, SurveyTemplateSummary } from "@lobbystack/domain";

import { requestJson } from "@/lib/request-json";
import { surveysQueryKey, type SurveyDetail } from "./survey-queries";

// What the Surveys page's template library reads from /api/surveys/templates,
// the addresses it calls and the keys its queries are cached under
// (docs/features/surveys.md#start-from-a-template). The list carries names,
// summaries and counts only; a template's questions are read when its
// preview opens.

export type { SurveyTemplateDetail, SurveyTemplateSummary };

/** The templates a business is offered. */
export const surveyTemplatesQueryKey = (businessId: string | undefined) => [...surveysQueryKey(businessId), "templates"] as const;

/** One template's survey, in the language asked for or, with none, the business's own. */
export const surveyTemplateQueryKey = (businessId: string | undefined, templateKey: string, locale: string | undefined) => [...surveyTemplatesQueryKey(businessId), templateKey, locale ?? ""] as const;

/** The API address of the library's list. */
export function surveyTemplatesUrl(businessId: string): string {
  return `/api/surveys/templates?${new URLSearchParams({ businessId }).toString()}`;
}

/** The API address of one template: its preview, and where it is installed. */
export function surveyTemplateUrl(businessId: string, templateKey: string, locale?: string): string {
  const query = new URLSearchParams({ businessId });
  if (locale) query.set("locale", locale);
  return `/api/surveys/templates/${encodeURIComponent(templateKey)}?${query.toString()}`;
}

export async function fetchSurveyTemplates(businessId: string): Promise<{ templates: SurveyTemplateSummary[] }> {
  return await requestJson<{ templates: SurveyTemplateSummary[] }>(surveyTemplatesUrl(businessId));
}

export async function fetchSurveyTemplate(businessId: string, templateKey: string, locale?: string): Promise<{ template: SurveyTemplateDetail }> {
  return await requestJson<{ template: SurveyTemplateDetail }>(surveyTemplateUrl(businessId, templateKey, locale));
}

/** Installs a template as a new draft survey of the business, in `locale` or, with none, in the language the server chooses. */
export async function installSurveyTemplate(businessId: string, templateKey: string, locale?: string): Promise<SurveyDetail> {
  const body = JSON.stringify(locale ? { locale } : {});
  return (await requestJson<{ survey: SurveyDetail }>(surveyTemplateUrl(businessId, templateKey), { method: "POST", body })).survey;
}
