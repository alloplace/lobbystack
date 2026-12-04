import { beforeEach, describe, expect, it, vi } from "vitest";

// What the template library's routes read and hand to the domain, and that
// they stay shut while the switch is off. The install itself is covered by
// surveyTemplates.integration.test.ts.
const fixture = vi.hoisted(() => ({ denied: false, enabled: vi.fn(), options: vi.fn(), list: vi.fn(), get: vi.fn(), install: vi.fn(), log: vi.fn() }));
const tx = vi.hoisted(() => ({ name: "tx" }));
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  withOperatorTransaction: async (_request: Request, callback: (input: unknown) => unknown, options: unknown) => {
    fixture.options(options);
    if (fixture.denied) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return await callback({ session: { user: { id: "owner" } }, businessId: "business", tx });
  },
}));
vi.mock("@lobbystack/domain", async (original) => ({
  ...await original<typeof import("@lobbystack/domain")>(),
  isSurveyTemplatesEnabled: fixture.enabled,
  listSurveyTemplatesInTransaction: fixture.list,
  getSurveyTemplateInTransaction: fixture.get,
  installSurveyTemplateInTransaction: fixture.install,
}));
vi.mock("@lobbystack/telemetry/node", async (original) => ({ ...await original<typeof import("@lobbystack/telemetry/node")>(), logEvent: fixture.log }));
import { GET as LIST } from "./route";
import { GET, POST } from "./[templateKey]/route";

const summary = { key: "quick_rating", version: 1, group: "general", ownGroup: false, names: { en: "Quick rating" }, summaries: { en: "One score." }, questionCount: 2, maxMinutes: 1, locales: ["en", "fr"] };
const survey = { id: "00000000-0000-4000-8000-0000000000d1", name: "Quick rating", status: "draft", questionCount: 2 };
const params = (templateKey: string) => ({ params: Promise.resolve({ templateKey }) });
const list = () => LIST(new Request("http://localhost:3000/api/surveys/templates?businessId=business"));
const preview = (key: string, query = "") => GET(new Request(`http://localhost:3000/api/surveys/templates/${key}?businessId=business${query}`), params(key));
const install = (key: string, body?: string) => POST(new Request(`http://localhost:3000/api/surveys/templates/${key}?businessId=business`, { method: "POST", ...(body === undefined ? {} : { body }) }), params(key));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  fixture.enabled.mockReturnValue(true);
  fixture.list.mockResolvedValue([summary]);
  fixture.get.mockResolvedValue({ ...summary, locale: "en", definition: { questions: [] } });
  fixture.install.mockResolvedValue({ survey, template: { key: "quick_rating", version: 1, locale: "fr" } });
});

describe("the template library", () => {
  it("lists the templates on offer to anyone on the team", async () => {
    const response = await list();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ templates: [summary] });
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business" });
    expect(fixture.options).toHaveBeenCalledWith(undefined);
  });

  it("gives one template with its survey for the preview, in the language asked for or the business's own", async () => {
    const response = await preview("quick_rating", "&locale=FR");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ template: { ...summary, locale: "en", definition: { questions: [] } } });
    expect(fixture.get).toHaveBeenCalledWith(tx, { businessId: "business", templateKey: "quick_rating", locale: "fr" });
    expect(fixture.options).toHaveBeenCalledWith(undefined);
    await preview("quick_rating");
    expect(fixture.get).toHaveBeenLastCalledWith(tx, { businessId: "business", templateKey: "quick_rating", locale: undefined });
  });

  it("passes on the domain's refusals", async () => {
    fixture.get.mockRejectedValue(Object.assign(new Error("Survey template not found."), { status: 404, code: "survey_template_not_found" }));
    const response = await preview("no_such_template");
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "survey_template_not_found" });
  });
});

describe("installing a template", () => {
  it("adds the copy for an owner or admin, answers with the survey, and logs which template", async () => {
    const response = await install("quick_rating", JSON.stringify({ locale: "fr" }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ survey });
    expect(fixture.install).toHaveBeenCalledWith(tx, { businessId: "business", actorUserId: "owner", templateKey: "quick_rating", locale: "fr" });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
    expect(fixture.log).toHaveBeenCalledWith("info", "survey.template_installed", { businessId: "business", userId: "owner", surveyId: survey.id, template: "quick_rating", version: 1, locale: "fr" });
  });

  it("takes an empty body, and leaves the language to the domain", async () => {
    expect((await install("quick_rating")).status).toBe(201);
    expect((await install("quick_rating", "{}")).status).toBe(201);
    expect(fixture.install).toHaveBeenNthCalledWith(1, tx, expect.objectContaining({ locale: undefined }));
    expect(fixture.install).toHaveBeenNthCalledWith(2, tx, expect.objectContaining({ locale: undefined }));
  });

  it("refuses a body it can't read before opening a transaction", async () => {
    for (const [body, code] of [["{", "invalid_json"], ["[]", "invalid_request"], [JSON.stringify({ locale: 3 }), "invalid_locale"]] as const) {
      const response = await install("quick_rating", body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code });
    }
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it("is refused to the rest of the team, and logs nothing that didn't happen", async () => {
    fixture.denied = true;
    expect((await install("quick_rating")).status).toBe(403);
    fixture.denied = false;
    fixture.install.mockRejectedValue(Object.assign(new Error("A business can keep up to 50 surveys. Archive one to add another."), { status: 409, code: "survey_limit" }));
    const response = await install("quick_rating");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "survey_limit" });
    expect(fixture.log).not.toHaveBeenCalled();
  });
});

describe("while the library is switched off", () => {
  it("answers 404 to every request and reads nothing", async () => {
    fixture.enabled.mockReturnValue(false);
    for (const response of [await list(), await preview("quick_rating"), await install("quick_rating")]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Not found.", code: "not_found" });
    }
    expect(fixture.options).not.toHaveBeenCalled();
  });
});
