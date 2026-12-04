import { createInstance } from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { MAX_COHORTS_PER_SURVEY, MAX_SURVEYS_PER_BUSINESS, SURVEY_NAME_MAX_LENGTH, SURVEY_REPEAT_DAYS_MAX } from "@lobbystack/shared";

import en from "../../../public/locales/en/surveys.json";
import { surveyErrorCode, surveyErrorMessage } from "./survey-errors";

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: "en", defaultNS: "surveys", interpolation: { escapeValue: false }, resources: { en: { surveys: en } } });
});

const t = (key: string, options: Record<string, string | number>) => i18n.t(key, options);
const refused = (code?: string, errorId?: string) => Object.assign(new Error("The server's own English."), code ? { code } : {}, errorId ? { errorId } : {});

describe("what the survey pages say when the server refuses a change", () => {
  it("reads the code a refusal came with", () => {
    expect(surveyErrorCode(refused("survey_draft_conflict"))).toBe("survey_draft_conflict");
    expect(surveyErrorCode(refused())).toBeNull();
    expect(surveyErrorCode({ code: 409 })).toBeNull();
    expect(surveyErrorCode(null)).toBeNull();
    expect(surveyErrorCode("survey_not_found")).toBeNull();
  });

  it("has a sentence of its own for every refusal the surveys API sends", () => {
    // The codes packages/domain/src/server/surveys and the routes refuse with.
    const codes = ["survey_not_found", "survey_archived", "survey_draft_conflict", "survey_limit", "survey_incomplete", "survey_not_published", "survey_published", "survey_too_large", "survey_too_long_for_calls", "receptionist_not_found", "default_receptionist", "receptionist_has_survey", "invalid_name", "invalid_repeat_days", "cohort_not_found", "cohort_limit", "cohort_name_taken", "cohort_rule_invalid", "survey_first_draft_empty", "survey_first_draft_rate_limited", "ai_provider_unavailable", "survey_template_not_found"];
    const sentences = codes.map((code) => surveyErrorMessage(refused(code), t));
    expect(new Set(sentences).size).toBe(codes.length);
    for (const text of sentences) {
      expect(text).not.toBe(en.errors.generic);
      expect(text).not.toMatch(/\{\{|\}\}|^errors\.|^cohorts\.|^templates\./);
    }
  });

  it("names the limits the server keeps", () => {
    expect(surveyErrorMessage(refused("survey_limit"), t)).toBe(`A business can keep up to ${MAX_SURVEYS_PER_BUSINESS} surveys. Archive one to add another.`);
    expect(surveyErrorMessage(refused("invalid_name"), t)).toBe(`Give the survey a name of up to ${SURVEY_NAME_MAX_LENGTH} characters.`);
    expect(surveyErrorMessage(refused("invalid_repeat_days"), t)).toBe(`Enter a whole number of days from 0 to ${SURVEY_REPEAT_DAYS_MAX}.`);
    expect(surveyErrorMessage(refused("cohort_limit"), t)).toBe(`A survey can have up to ${MAX_COHORTS_PER_SURVEY} cohorts. Remove one to add another.`);
  });

  it("gives a general message, never the server's English, for anything else", () => {
    expect(surveyErrorMessage(refused("something_new"), t)).toBe(en.errors.generic);
    expect(surveyErrorMessage(refused(), t)).toBe(en.errors.generic);
    expect(surveyErrorMessage(new TypeError("Failed to fetch"), t)).toBe(en.errors.generic);
    expect(surveyErrorMessage(undefined, t)).toBe(en.errors.generic);
  });

  it("adds the error ID a logged failure came with", () => {
    expect(surveyErrorMessage(refused(undefined, "err_123"), t)).toBe(`${en.errors.generic} Error ID: err_123`);
    expect(surveyErrorMessage(refused("something_new", "err_123"), t)).toBe(`${en.errors.generic} Error ID: err_123`);
    // A refusal the pages know needs no ID: its sentence says what to do.
    expect(surveyErrorMessage(refused("survey_archived", "err_123"), t)).toBe(en.errors.archived);
    // A first draft the model couldn't write is a logged failure, so it has no sentence of its own.
    expect(surveyErrorMessage(refused("survey_first_draft_failed", "err_123"), t)).toBe(`${en.errors.generic} Error ID: err_123`);
  });

  it("says what failed in the words a page asks for, where it knows better than a general message", () => {
    const install = "templates.errors.install";
    expect(surveyErrorMessage(refused("not_found"), t, install)).toBe(en.templates.errors.install);
    expect(surveyErrorMessage(refused(undefined, "err_123"), t, install)).toBe(`${en.templates.errors.install} Error ID: err_123`);
    expect(surveyErrorMessage(refused("survey_limit"), t, install)).toBe(`A business can keep up to ${MAX_SURVEYS_PER_BUSINESS} surveys. Archive one to add another.`);
    expect(surveyErrorMessage(refused("survey_template_not_found"), t, install)).toBe(en.templates.errors.gone);
  });
});
