import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { SURVEY_TEMPLATES } from "../packages/survey-templates/src/index";
import { nextSurveyTemplateLock, type SurveyTemplateLock } from "../packages/survey-templates/src/versionLock";

// Writes the survey templates' version lock (packages/survey-templates/README.md):
//
//   pnpm survey-templates:lock                  checks every template's version, then writes the lock
//   pnpm survey-templates:lock --relock <key>   takes a changed template at the version it has, for a
//                                               version that never shipped; anything that shipped raises its version
//
// The package's own test fails while the lock is behind the templates, so CI
// catches a template whose words changed at a version that already shipped.

export const lockPath = fileURLToPath(new URL("../packages/survey-templates/versions.lock.json", import.meta.url));

function main(argv: string[]): void {
  const relockAt = argv.indexOf("--relock");
  const relock = new Set(relockAt >= 0 ? argv.slice(relockAt + 1).filter((value) => !value.startsWith("--")) : []);
  const current = existsSync(lockPath) ? (JSON.parse(readFileSync(lockPath, "utf8")) as SurveyTemplateLock) : {};
  const { lock, problems } = nextSurveyTemplateLock(SURVEY_TEMPLATES, current, relock);
  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exitCode = 1;
    return;
  }
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(`The version lock has ${SURVEY_TEMPLATES.length} templates.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
