import { vi } from "vitest";

import { emptySurveyDefinition, sameSurveyDefinition, validateSurveyDefinition, SURVEY_DEFINITION_FORMAT, type SurveyDefinition } from "@lobbystack/shared";
import { findSurveyTemplate, surveyTemplateDefinition, surveyTemplateLocale, surveyTemplateLocales, type SurveyTemplateLocale } from "@lobbystack/survey-templates";

import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import type { SurveyDetail, SurveyRow } from "./survey-queries";
import type { SurveyTemplateSummary } from "./survey-template-queries";

// What the survey tests share: a small survey that can be published, rows and
// details as the API gives them, templates of the library as its list gives
// them, and a stand-in for /api/surveys that keeps its surveys between
// requests, so a test reads back what it saved.

/** A clinic's visit survey with nothing left to finish: a score, a follow-up after a low one, a choice and a closing by answer. */
export function visitDraft(): SurveyDefinition {
  return {
    format: SURVEY_DEFINITION_FORMAT,
    purpose: "To hear how your visit went",
    opening: "Thanks for taking our short visit survey.",
    audience: "The clinic's manager",
    closing: "That's everything. Thank you for your time.",
    closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "I'm sorry we fell short." }],
    maxMinutes: 3,
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true },
      { key: "what_went_wrong", label: "What went wrong", ask: "What could we have done better?", type: "text", required: false, onlyIf: { question: "recommend", operator: "at_most", value: 6 } },
      {
        key: "visit_type",
        label: "Visit type",
        ask: "Was your visit a check-up, a treatment or something else?",
        type: "single_choice",
        required: false,
        choices: [
          { key: "check_up", label: "Check-up", synonyms: ["exam"] },
          { key: "treatment", label: "Treatment", synonyms: [] },
          { key: "something_else", label: "Something else", synonyms: [] },
        ],
      },
    ],
  };
}

export const surveyId = (suffix: string) => `00000000-0000-4000-8000-0000000000${suffix}`;

export function surveyRow(suffix: string, name: string, values: Partial<SurveyRow> = {}): SurveyRow {
  return {
    id: surveyId(suffix),
    name,
    kind: "survey",
    status: "draft",
    questionCount: 0,
    currentVersion: null,
    unpublishedChanges: false,
    receptionistIds: [],
    repeatDays: 30,
    createdAt: "2026-11-02T12:00:00Z",
    updatedAt: "2026-11-02T12:00:00Z",
    archivedAt: null,
    ...values,
  };
}

/** A survey with its draft. One with a version runs the draft it has, unless `published` says otherwise. */
export function surveyDetail(suffix: string, name: string, values: Partial<SurveyDetail> = {}): SurveyDetail {
  const draft = values.draft ?? emptySurveyDefinition();
  const row = surveyRow(suffix, name, { questionCount: draft.questions.length, ...values });
  const published = values.published ?? (row.currentVersion ? draft : null);
  return {
    ...row,
    draft,
    draftRevision: 1,
    draftIssues: validateSurveyDefinition(draft),
    ...values,
    published,
    unpublishedChanges: values.unpublishedChanges ?? (published ? !sameSurveyDefinition(draft, published) : false),
  };
}

/** The version a published survey runs, as the API names it. */
export function surveyVersion(number: number): SurveyRow["currentVersion"] {
  return { id: surveyId(`f${number}`), version: number, publishedAt: "2026-11-20T12:00:00Z" };
}

let receptionists = 0;
export function receptionist(name: string, values: Partial<ReceptionistOption> = {}): ReceptionistOption {
  receptionists += 1;
  return { id: `00000000-0000-4000-8000-${(0xa000 + receptionists).toString(16).padStart(12, "0")}`, name, description: "", handle: null, isDefault: false, status: "active", listed: true, sortOrder: receptionists, locale: null, knowledgeScope: "audience", ...values };
}

/** A template of the library as GET /api/surveys/templates lists it, read from the template package itself. */
export function templateSummary(key: string, values: Partial<SurveyTemplateSummary> = {}): SurveyTemplateSummary {
  const template = findSurveyTemplate(key);
  if (!template) throw new Error(`No survey template has the key ${key}.`);
  const { questions, maxMinutes } = template.definitions.en;
  return { key, version: template.version, group: template.group, ownGroup: false, names: { ...template.names }, summaries: { ...template.summaries }, questionCount: questions.length, maxMinutes, locales: surveyTemplateLocales(template), ...values };
}

export type SurveyApiCall = { method: string; path: string; query: URLSearchParams; body: Record<string, unknown> | undefined };
type Reply = { status: number; body: unknown };

const asRow = ({ draft: _draft, draftRevision: _revision, draftIssues: _issues, published: _published, ...row }: SurveyDetail): SurveyRow => row;

type FakeApiOptions = {
  surveys?: SurveyDetail[];
  receptionists?: ReceptionistOption[];
  /** The templates the library lists, in its order. */
  templates?: SurveyTemplateSummary[];
  /** The language the business's calls open in, which a template's preview and install start from. */
  callLocale?: string;
  reply?: (call: SurveyApiCall) => Reply | undefined | Promise<Reply | undefined>;
};

/**
 * A stand-in for the surveys API and the receptionist choices the pages
 * read. It answers as the routes do for the requests the pages make, keeps
 * every change, and records each request. `reply` answers a request itself,
 * for the refusals a test is about, at once or when the test lets it.
 */
export function fakeSurveyApi(options: FakeApiOptions = {}) {
  const surveys = new Map((options.surveys ?? []).map((survey) => [survey.id, survey]));
  const calls: SurveyApiCall[] = [];
  let installs = 0;
  const save = (survey: SurveyDetail) => { surveys.set(survey.id, survey); return Response.json({ survey }); };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const address = new URL(url, "https://admin.example.invalid");
    const call: SurveyApiCall = { method: init?.method ?? "GET", path: address.pathname, query: address.searchParams, body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined };
    calls.push(call);
    const replied = await options.reply?.(call);
    if (replied) return Response.json(replied.body, { status: replied.status });
    if (call.path === "/api/receptionists/choices") return Response.json({ receptionists: options.receptionists ?? [] });
    if (call.path === "/api/surveys/templates") return Response.json({ templates: options.templates ?? [] });
    if (call.path.startsWith("/api/surveys/templates/")) {
      const key = decodeURIComponent(call.path.split("/").at(-1) ?? "");
      const listed = options.templates?.find((entry) => entry.key === key);
      const template = listed ? findSurveyTemplate(key) : undefined;
      if (!listed || !template) return Response.json({ error: "Survey template not found.", code: "survey_template_not_found" }, { status: 404 });
      const asked = (call.method === "GET" ? call.query.get("locale") : call.body?.locale) ?? undefined;
      if (typeof asked === "string" && !(surveyTemplateLocales(template) as string[]).includes(asked)) return Response.json({ error: "Not a language of this template.", code: "invalid_locale" }, { status: 400 });
      const locale = typeof asked === "string" ? asked as SurveyTemplateLocale : surveyTemplateLocale(template, options.callLocale ?? "en");
      const definition = surveyTemplateDefinition(template, locale);
      if (call.method === "GET") return Response.json({ template: { ...listed, locale, definition } });
      installs += 1;
      const taken = [...surveys.values()].some((survey) => survey.name.toLowerCase() === template.names[locale].toLowerCase());
      const created = surveyDetail(`e${installs}`, taken ? `${template.names[locale]} 2` : template.names[locale], { draft: definition });
      surveys.set(created.id, created);
      return Response.json({ survey: created }, { status: 201 });
    }
    if (call.path === "/api/surveys" && call.method === "GET") {
      const archived = call.query.get("view") === "archived";
      return Response.json({ surveys: [...surveys.values()].filter((survey) => (survey.status === "archived") === archived).map(asRow) });
    }
    if (call.path === "/api/surveys" && call.method === "POST") {
      const created = surveyDetail("c1", String(call.body?.name));
      surveys.set(created.id, created);
      return Response.json({ survey: created }, { status: 201 });
    }
    const survey = surveys.get(decodeURIComponent(call.path.split("/").at(-1) ?? ""));
    if (!call.path.startsWith("/api/surveys/") || !survey) return Response.json({ error: "Survey not found.", code: "survey_not_found" }, { status: 404 });
    if (call.method === "GET") return Response.json({ survey });
    if (call.method === "DELETE") { surveys.delete(survey.id); return Response.json({ ok: true }); }
    if (call.method === "PATCH") {
      const body = call.body ?? {};
      const draft = (body.draft as SurveyDefinition | undefined) ?? survey.draft;
      return save({
        ...survey,
        ...(typeof body.name === "string" ? { name: body.name } : {}),
        ...(typeof body.repeatDays === "number" ? { repeatDays: body.repeatDays } : {}),
        ...(Array.isArray(body.receptionistIds) ? { receptionistIds: body.receptionistIds as string[] } : {}),
        draft,
        draftRevision: body.draft ? survey.draftRevision + 1 : survey.draftRevision,
        draftIssues: validateSurveyDefinition(draft),
        questionCount: draft.questions.length,
        unpublishedChanges: survey.published ? !sameSurveyDefinition(draft, survey.published) : false,
      });
    }
    switch (call.body?.action) {
      case "publish": return save({ ...survey, status: survey.status === "draft" ? "active" : survey.status, currentVersion: surveyVersion((survey.currentVersion?.version ?? 0) + 1), published: survey.draft, unpublishedChanges: false });
      case "pause": return save({ ...survey, status: "paused" });
      case "resume": return save({ ...survey, status: "active" });
      case "archive": return save({ ...survey, status: "archived", archivedAt: "2026-11-25T12:00:00Z", receptionistIds: [] });
      case "restore": return save({ ...survey, status: survey.currentVersion ? "paused" : "draft", archivedAt: null });
      default: return Response.json({ error: "Unknown action.", code: "invalid_action" }, { status: 400 });
    }
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    /** The requests made with this method to this path, oldest first. */
    requests: (method: string, path: string) => calls.filter((call) => call.method === method && call.path === path),
    /** The survey as the stand-in holds it now. */
    survey: (id: string) => surveys.get(id),
  };
}
