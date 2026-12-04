import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The survey template library's switch and lists reach the admin however a
// deployment starts it (docs/features/surveys.md). What a template must be is
// the package's own test, packages/survey-templates.

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the survey template library's settings", () => {
  it("reach the admin from the env file, the Railway template and Docker Compose, which hands over only the variables it lists", () => {
    for (const path of [".env.example", ".railway/template.ts", "docker-compose.yml"]) expect(read(path), path).toContain("SURVEY_TEMPLATES_ENABLED");
    for (const path of [".env.example", "docker-compose.yml"]) {
      for (const name of ["SURVEY_TEMPLATES_INCLUDE", "SURVEY_TEMPLATES_EXCLUDE"]) expect(read(path), `${name} in ${path}`).toContain(name);
    }
  });

  it("are on for the journeys' server, which installs a template", () => {
    expect(read("apps/admin/playwright.config.ts")).toContain('SURVEY_TEMPLATES_ENABLED: "true"');
  });
});
