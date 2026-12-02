import {
  changeSurveyForApi,
  createSurveyForApi,
  deleteSurveyForApi,
  getSurveyForApi,
  getSurveyResponseForApi,
  listSurveyResponsesForApi,
  listSurveysForApi,
  publishSurveyForApi,
  readSurveyResponsesApiFilter,
  readSurveysApiQuery,
  updateSurveyForApi,
  type SurveyAction,
} from "@lobbystack/domain";
import { apiSurveyCreateSchema, apiSurveyPublishSchema, apiSurveyUpdateSchema } from "@lobbystack/shared";

import { data, handleApiRequest, pageQuery, readApiBody, uuidParam } from "./http";

// The v1 survey operations (docs/features/surveys.md), which routes.ts binds
// into `v1` with every other operation. They read a business's surveys and
// the responses to them under the surveys:read scope, and add and change a
// survey under surveys:write. The query of a list is read by the domain's
// own readers, so the API takes the filters the survey's results page takes.

type Params<T extends string> = { params: Promise<Record<T, string>> };

const queryOf = (request: Request) => new URL(request.url).searchParams;

/** One of the four operations that change whether a survey runs and is listed. */
const act = (operation: `${SurveyAction}Survey`, action: SurveyAction) => (request: Request, { params }: Params<"survey_id">) => (
  handleApiRequest(request, operation, async ({ context, caller }) => ({ body: data(await changeSurveyForApi(context, caller, uuidParam((await params).survey_id, "survey_id"), action)) }))
);

export const surveyRoutes = {
  listSurveys: (request: Request) => handleApiRequest(request, "listSurveys", async ({ context, caller }) => ({ body: { data: await listSurveysForApi(context, caller, readSurveysApiQuery(queryOf(request))), next_cursor: null, has_more: false } })),
  getSurvey: (request: Request, { params }: Params<"survey_id">) => handleApiRequest(request, "getSurvey", async ({ context, caller }) => ({ body: data(await getSurveyForApi(context, caller, uuidParam((await params).survey_id, "survey_id"))) })),
  createSurvey: (request: Request) => handleApiRequest(request, "createSurvey", async ({ context, caller }) => ({ body: data(await createSurveyForApi(context, caller, await readApiBody(request, apiSurveyCreateSchema))) })),
  updateSurvey: (request: Request, { params }: Params<"survey_id">) => handleApiRequest(request, "updateSurvey", async ({ context, caller }) => {
    const surveyId = uuidParam((await params).survey_id, "survey_id");
    return { body: data(await updateSurveyForApi(context, caller, surveyId, await readApiBody(request, apiSurveyUpdateSchema))) };
  }),
  deleteSurvey: (request: Request, { params }: Params<"survey_id">) => handleApiRequest(request, "deleteSurvey", async ({ context, caller }) => {
    const surveyId = uuidParam((await params).survey_id, "survey_id");
    await deleteSurveyForApi(context, caller, surveyId);
    return { body: data({ id: surveyId, deleted: true }) };
  }),
  publishSurvey: (request: Request, { params }: Params<"survey_id">) => handleApiRequest(request, "publishSurvey", async ({ context, caller }) => {
    const surveyId = uuidParam((await params).survey_id, "survey_id");
    return { body: data(await publishSurveyForApi(context, caller, surveyId, await readApiBody(request, apiSurveyPublishSchema))) };
  }),
  pauseSurvey: act("pauseSurvey", "pause"),
  resumeSurvey: act("resumeSurvey", "resume"),
  archiveSurvey: act("archiveSurvey", "archive"),
  restoreSurvey: act("restoreSurvey", "restore"),
  listSurveyResponses: (request: Request, { params }: Params<"survey_id">) => handleApiRequest(request, "listSurveyResponses", async ({ context, caller }) => {
    const surveyId = uuidParam((await params).survey_id, "survey_id");
    return { body: await listSurveyResponsesForApi(context, caller, surveyId, { ...pageQuery(request), filter: readSurveyResponsesApiFilter(queryOf(request)) }) };
  }),
  getSurveyResponse: (request: Request, { params }: Params<"survey_id" | "response_id">) => handleApiRequest(request, "getSurveyResponse", async ({ context, caller }) => {
    const path = await params;
    return { body: data(await getSurveyResponseForApi(context, caller, uuidParam(path.survey_id, "survey_id"), uuidParam(path.response_id, "response_id"))) };
  }),
};
