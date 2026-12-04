import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { SURVEY_TEMPLATES } from "./index";
import { nextSurveyTemplateLock, surveyTemplateHash, type SurveyTemplateLock } from "./versionLock";

// The same version of a template must always install the same words: the
// version is what an installed survey's audit row says it came from.

const lockFile = new URL("../versions.lock.json", import.meta.url);
const committed = JSON.parse(readFileSync(lockFile, "utf8")) as SurveyTemplateLock;
const template = SURVEY_TEMPLATES[0]!;

describe("the version lock", () => {
  it("has every template at its version, as it installs now: run pnpm survey-templates:lock after a change", () => {
    const { lock, problems } = nextSurveyTemplateLock(SURVEY_TEMPLATES, committed);
    expect(problems).toEqual([]);
    expect(lock).toEqual(committed);
  });

  it("refuses changed words at a version it already has, unless that version is relocked", () => {
    const changed = { ...template, definitions: { ...template.definitions, en: { ...template.definitions.en, opening: "Hello there." } } };
    expect(surveyTemplateHash(changed)).not.toBe(surveyTemplateHash(template));
    expect(nextSurveyTemplateLock([changed], { [template.key]: committed[template.key]! }).problems[0]).toMatch(/changed, but its version is still 1/);
    expect(nextSurveyTemplateLock([changed], { [template.key]: committed[template.key]! }, new Set([template.key])).problems).toEqual([]);
    const raised = nextSurveyTemplateLock([{ ...changed, version: 2 }], { [template.key]: committed[template.key]! });
    expect(raised.problems).toEqual([]);
    expect(raised.lock[template.key]).toEqual({ ...committed[template.key], "2": surveyTemplateHash(changed) });
  });

  it("leaves a template's summaries out of what it hashes, since nothing installs them", () => {
    expect(surveyTemplateHash({ ...template, summaries: { ...template.summaries, en: "Another line." } })).toBe(surveyTemplateHash(template));
    expect(surveyTemplateHash({ ...template, names: { ...template.names, fr: "Autre nom" } })).not.toBe(surveyTemplateHash(template));
  });

  it("only lets versions go up, and keeps a template that is gone", () => {
    expect(nextSurveyTemplateLock([template], { [template.key]: { "3": "0".repeat(64) } }).problems.join("\n")).toMatch(/Versions only go up/);
    expect(nextSurveyTemplateLock([], { [template.key]: committed[template.key]! }).problems.join("\n")).toMatch(/template is gone/);
  });
});
