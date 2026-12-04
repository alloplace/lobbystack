import { afterEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_HTTP_ERROR_FALLBACK;404"); } }));

import AgentSurveysLayout from "./layout";

// The layout stands over the Surveys page, a survey's editor and its results.
afterEach(() => { vi.unstubAllEnvs(); });

it("answers not found while SURVEY_ENABLED is unset or off, so no survey page opens by its address", () => {
  for (const value of ["", "false", "0"]) {
    vi.stubEnv("SURVEY_ENABLED", value);
    expect(() => AgentSurveysLayout({ children: "page" }), value || "unset").toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  }
});

it("shows the survey pages once SURVEY_ENABLED is on", () => {
  for (const value of ["true", "1", "yes"]) {
    vi.stubEnv("SURVEY_ENABLED", value);
    expect(AgentSurveysLayout({ children: "page" }), value).toBe("page");
  }
});
