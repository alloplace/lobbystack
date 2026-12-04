import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The surveys switch, SURVEY_ENABLED, shows the sidebar's Surveys link and the
// survey pages (docs/features/surveys.md#switch-surveys-on). It reaches the
// admin however a deployment starts it, and stays off unless someone sets it.

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the surveys switch", () => {
  it("is off in the env file, the Railway template and Docker Compose, which hands over only the variables it lists", () => {
    expect(read(".env.example")).toMatch(/^SURVEY_ENABLED=false$/m);
    expect(read(".railway/template.ts")).toContain('SURVEY_ENABLED: "false"');
    expect(read("docker-compose.yml")).toContain("SURVEY_ENABLED: ${SURVEY_ENABLED:-false}");
  });

  it("is on for the journeys' server, whose survey journeys open the Surveys page from the sidebar", () => {
    expect(read("apps/admin/playwright.config.ts")).toContain('SURVEY_ENABLED: "true"');
  });
});
