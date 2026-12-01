import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { JobEnvelope } from "@lobbystack/contracts";
import { sortSurveyCohortsPage } from "@lobbystack/domain";

// Only the page's work is replaced: the payload is read by the domain's own reader.
vi.mock("@lobbystack/domain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lobbystack/domain")>();
  return { ...actual, sortSurveyCohortsPage: vi.fn() };
});

import { handleJob } from "./handlers";

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const domain = { db: undefined as never };

function job(businessId: string | null, payload: Record<string, unknown>): JobEnvelope {
  return { jobId: randomUUID(), type: "survey.sortCohorts", queue: "default", businessId, payload, trace: {}, idempotencyKey: randomUUID(), scheduled: false };
}

/** The JSON lines the worker logged at one level. */
function lines(spy: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return spy.mock.calls.flatMap(([line]) => { try { return [JSON.parse(String(line)) as Record<string, unknown>]; } catch { return []; } });
}

describe("survey.sortCohorts", () => {
  it("sorts the first page of the survey its payload names, and logs what the page did in counts alone", async () => {
    const businessId = randomUUID();
    const surveyId = randomUUID();
    const chain = `survey-cohort:${randomUUID()}:sort:1`;
    vi.mocked(sortSurveyCohortsPage).mockResolvedValue({ cohorts: 2, responses: 500, joined: 37, done: false });
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(handleJob(job(businessId, { surveyId, chain }), { domain })).resolves.toEqual({ status: "completed", entityId: surveyId });

    expect(sortSurveyCohortsPage).toHaveBeenCalledTimes(1);
    expect(sortSurveyCohortsPage).toHaveBeenCalledWith(domain, { businessId, surveyId, chain });
    expect(lines(info)).toEqual([{ level: "info", message: "survey.cohorts_sorted", businessId, surveyId, cohorts: 2, responses: 500, joined: 37, done: false }]);
  });

  it("goes on from where the page before it stopped, with the cohorts that page sorted by", async () => {
    const businessId = randomUUID();
    const surveyId = randomUUID();
    const cohortId = randomUUID();
    const chain = `survey-cohort:${cohortId}:sort:3`;
    const after = { at: "2026-12-01T17:05:09.123456Z", id: randomUUID() };
    vi.mocked(sortSurveyCohortsPage).mockResolvedValue({ cohorts: 1, responses: 12, joined: 0, done: true });
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(handleJob(job(businessId, { surveyId, chain, revisions: { [cohortId]: 3 }, after }), { domain })).resolves.toEqual({ status: "completed", entityId: surveyId });

    expect(sortSurveyCohortsPage).toHaveBeenCalledWith(domain, { businessId, surveyId, chain, step: { revisions: { [cohortId]: 3 }, after } });
    expect(lines(info)).toEqual([{ level: "info", message: "survey.cohorts_sorted", businessId, surveyId, cohorts: 1, responses: 12, joined: 0, done: true }]);
  });

  it("skips a page with nothing to do, as a job delivered twice or overtaken by a later change finds it, without a line", async () => {
    const businessId = randomUUID();
    const surveyId = randomUUID();
    vi.mocked(sortSurveyCohortsPage).mockResolvedValue({ cohorts: 0, responses: 0, joined: 0, done: true });
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(handleJob(job(businessId, { surveyId, chain: "survey-cohort:gone:sort:1" }), { domain })).resolves.toEqual({ status: "skipped", entityId: surveyId });

    expect(lines(info)).toEqual([]);
  });

  it("skips a payload it can't read without touching the database: no survey, or a later page whose place is damaged", async () => {
    const businessId = randomUUID();
    const surveyId = randomUUID();
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    for (const payload of [{}, { surveyId: "the visit survey", chain: "c" }, { surveyId }, { surveyId, chain: "c", revisions: { [randomUUID()]: 1 }, after: { at: "yesterday", id: randomUUID() } }]) {
      await expect(handleJob(job(businessId, payload), { domain })).resolves.toEqual({ status: "skipped" });
    }

    expect(sortSurveyCohortsPage).not.toHaveBeenCalled();
    expect(lines(info)).toEqual([]);
  });

  it("fails when its page fails, so the job is tried again: nothing else queues it", async () => {
    vi.mocked(sortSurveyCohortsPage).mockRejectedValue(new Error("deadlock detected"));
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(handleJob(job(randomUUID(), { surveyId: randomUUID(), chain: "survey-cohort:c:sort:1" }), { domain })).rejects.toThrow("deadlock detected");

    expect(lines(info)).toEqual([]);
  });

  it("refuses a job without a business", async () => {
    await expect(handleJob(job(null, { surveyId: randomUUID(), chain: "survey-cohort:c:sort:1" }), { domain })).rejects.toThrow("requires a business context");
    expect(sortSurveyCohortsPage).not.toHaveBeenCalled();
  });
});
