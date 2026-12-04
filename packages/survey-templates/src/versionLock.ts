import { createHash } from "node:crypto";

import type { SurveyTemplate } from "./types";

// The version lock, versions.lock.json beside this package's README: for each
// template, the hash of what it installs at each version it has had. The
// version is kept in the audit row of every survey installed from it, so the
// same version must always mean the same words. A test fails when a template
// changes without a higher version, and `pnpm survey-templates:lock` writes the
// lock once it has one. Only this module and that script read the lock.

/** Each template's versions and the hash of what each installed: { customer_satisfaction: { "1": "<sha256>" } }. */
export type SurveyTemplateLock = Record<string, Record<string, string>>;

/** The JSON of a value with every object's keys in order, so the hash doesn't depend on how a file orders them. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** The hash of what a template installs: its names, which name the survey, and its surveys. Its summaries are left out. */
export function surveyTemplateHash(template: SurveyTemplate): string {
  return createHash("sha256").update(canonicalJson({ names: template.names, definitions: template.definitions })).digest("hex");
}

/**
 * The lock with every template's current version in it, or the problems that
 * stop it: a template whose words changed at a version the lock already has
 * needs a higher version, unless `relock` names it because that version never
 * shipped; a version below one already locked; and a template that is gone,
 * which surveys may have been installed from.
 */
export function nextSurveyTemplateLock(templates: readonly SurveyTemplate[], lock: SurveyTemplateLock, relock: ReadonlySet<string> = new Set()): { lock: SurveyTemplateLock; problems: string[] } {
  const next: SurveyTemplateLock = JSON.parse(JSON.stringify(lock)) as SurveyTemplateLock;
  const problems: string[] = [];
  for (const template of templates) {
    const hash = surveyTemplateHash(template);
    const versions = next[template.key] ?? {};
    const highest = Math.max(0, ...Object.keys(versions).map(Number));
    const locked = versions[String(template.version)];
    if (template.version < highest) problems.push(`${template.key}: version ${template.version} is below ${highest}, which the lock already has. Versions only go up.`);
    else if (locked && locked !== hash && !relock.has(template.key)) problems.push(`${template.key}: what it installs changed, but its version is still ${template.version}. Raise its version, or run pnpm survey-templates:lock --relock ${template.key} if version ${template.version} never shipped.`);
    else next[template.key] = { ...versions, [String(template.version)]: hash };
  }
  for (const key of Object.keys(next)) {
    if (!templates.some((template) => template.key === key)) problems.push(`${key} is in versions.lock.json, but its template is gone. Surveys may have been installed from it: keep the template.`);
  }
  return { lock: next, problems };
}
