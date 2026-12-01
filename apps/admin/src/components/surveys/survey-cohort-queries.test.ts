import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchSurveyCohorts, removeSurveyCohort, saveSurveyCohort, surveyCohortPollMs, surveyCohortsQueryKey, type SurveyCohortDraft } from "./survey-cohort-queries";
import { surveyCountedQueryKeys, surveyResultsQueryKey } from "./survey-results-queries";

afterEach(() => {
  vi.unstubAllGlobals();
});

type Asked = { method: string; path: string; query: Record<string, string>; body: unknown };

/** Answers every request with `reply`, and keeps what was asked. */
function server(reply: unknown, status = 200): Asked[] {
  const asked: Asked[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url, "https://admin.example.invalid");
    asked.push({ method: init?.method ?? "GET", path: pathname, query: Object.fromEntries(searchParams), body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    return Response.json(reply, { status });
  }));
  return asked;
}

const draft: SurveyCohortDraft = { name: "Detractors", description: "Gave 0 to 6", rule: { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] } };
const kept = { id: "c-1", ...draft, alert: "none", sorting: true, fits: true };

describe("the key a survey's cohorts are kept under", () => {
  it("sits under the survey's results, so whatever reads the results again reads the cohorts too", () => {
    const all = surveyResultsQueryKey("business", "survey-1");
    const key = surveyCohortsQueryKey("business", "survey-1");
    expect(key.slice(0, all.length)).toEqual([...all]);
    expect(key.length).toBeGreaterThan(all.length);
    expect(surveyCohortsQueryKey("business", "survey-2")).not.toEqual(key);
  });

  it("isn't among what was counted, so reading the counts again at the end of a sorting doesn't read the cohorts again", () => {
    const key = surveyCohortsQueryKey("business", "survey-1");
    for (const counted of surveyCountedQueryKeys("business", "survey-1")) {
      expect(key.slice(0, counted.length)).not.toEqual([...counted]);
    }
  });
});

describe("reading and changing cohorts", () => {
  it("reads a survey's cohorts for the business", async () => {
    const asked = server({ cohorts: [kept], questions: [] });
    await expect(fetchSurveyCohorts("business", "survey 1")).resolves.toEqual({ cohorts: [kept], questions: [] });
    expect(asked).toEqual([{ method: "GET", path: "/api/surveys/survey%201/cohorts", query: { businessId: "business" }, body: undefined }]);
  });

  it("adds a cohort with a POST, and gives it as the server keeps it", async () => {
    const asked = server({ cohort: kept });
    await expect(saveSurveyCohort("business", "survey-1", null, draft)).resolves.toEqual(kept);
    expect(asked).toEqual([{ method: "POST", path: "/api/surveys/survey-1/cohorts", query: { businessId: "business" }, body: draft }]);
  });

  it("saves the cohort named with a PATCH to its own address", async () => {
    const asked = server({ cohort: { ...kept, sorting: false } });
    await expect(saveSurveyCohort("business", "survey-1", "c/1", draft)).resolves.toEqual({ ...kept, sorting: false });
    expect(asked).toEqual([{ method: "PATCH", path: "/api/surveys/survey-1/cohorts/c%2F1", query: { businessId: "business" }, body: draft }]);
  });

  it("removes a cohort with a DELETE", async () => {
    const asked = server({ ok: true });
    await expect(removeSurveyCohort("business", "survey-1", "c-1")).resolves.toBeUndefined();
    expect(asked).toEqual([{ method: "DELETE", path: "/api/surveys/survey-1/cohorts/c-1", query: { businessId: "business" }, body: undefined }]);
  });

  it("fails with the server's code when a change is refused", async () => {
    server({ error: "Another cohort of this survey has that name.", code: "cohort_name_taken" }, 409);
    await expect(saveSurveyCohort("business", "survey-1", null, draft)).rejects.toMatchObject({ code: "cohort_name_taken" });
  });
});

describe("how often the cohorts are read again while a rule is being applied", () => {
  it("is every few seconds for the first minute, which covers most surveys", () => {
    expect(surveyCohortPollMs(0)).toBe(3_000);
    expect(surveyCohortPollMs(59_999)).toBe(3_000);
  });

  it("is twice a minute after that, for a sorting that takes long or has stopped", () => {
    expect(surveyCohortPollMs(60_000)).toBe(30_000);
    expect(surveyCohortPollMs(3_600_000)).toBe(30_000);
  });
});
