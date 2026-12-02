import { getSurveyForApi, getSurveyResponseForApi, listSurveyResponsesForApi, listSurveysForApi, readSurveyResponsesApiFilter, readSurveysApiQuery } from "@lobbystack/domain";

import { data, handleApiRequest, pageQuery, uuidParam } from "./http";

// The v1 survey operations (docs/features/surveys.md), which routes.ts binds
// into `v1` with every other operation. They read a business's surveys and
// the responses to them, under the surveys:read scope. The query of a list
// is read by the domain's own readers, so the API takes the filters the
// survey's results page takes.

type Params<T extends string> = { params: Promise<Record<T, string>> };

const queryOf = (request: Request) => new URL(request.url).searchParams;

export const surveyRoutes = {
  listSurveys: (request: Request) => handleApiRequest(request, "listSurveys", async ({ context, caller }) => ({ body: { data: await listSurveysForApi(context, caller, readSurveysApiQuery(queryOf(request))), next_cursor: null, has_more: false } })),
  getSurvey: (request: Request, { params }: Params<"survey_id">) => handleApiRequest(request, "getSurvey", async ({ context, caller }) => ({ body: data(await getSurveyForApi(context, caller, uuidParam((await params).survey_id, "survey_id"))) })),
  listSurveyResponses: (request: Request, { params }: Params<"survey_id">) => handleApiRequest(request, "listSurveyResponses", async ({ context, caller }) => {
    const surveyId = uuidParam((await params).survey_id, "survey_id");
    return { body: await listSurveyResponsesForApi(context, caller, surveyId, { ...pageQuery(request), filter: readSurveyResponsesApiFilter(queryOf(request)) }) };
  }),
  getSurveyResponse: (request: Request, { params }: Params<"survey_id" | "response_id">) => handleApiRequest(request, "getSurveyResponse", async ({ context, caller }) => {
    const path = await params;
    return { body: data(await getSurveyResponseForApi(context, caller, uuidParam(path.survey_id, "survey_id"), uuidParam(path.response_id, "response_id"))) };
  }),
};
