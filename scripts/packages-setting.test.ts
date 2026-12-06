import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The info packages switch, PACKAGES_ENABLED, shows the sidebar's Info packages
// link and its pages, lets receptionists offer packages and lets the worker send
// them (docs/features/info-packages.md#switch-info-packages-on). It reaches the
// admin and the worker however a deployment starts them, the same on both, and
// stays off unless someone sets it.

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the info packages switch", () => {
  it("is off in the env file, the Railway template and Docker Compose, which hands over only the variables it lists", () => {
    expect(read(".env.example")).toMatch(/^PACKAGES_ENABLED=false$/m);
    const template = read(".railway/template.ts");
    expect(template).toContain('PACKAGES_ENABLED: "false"');
    expect(template).toContain('PACKAGES_ENABLED: "${{admin.PACKAGES_ENABLED}}"');
    expect(read("docker-compose.yml").match(/PACKAGES_ENABLED: \$\{PACKAGES_ENABLED:-false\}/g)).toHaveLength(2);
  });

  it("is on for the journeys' server, whose package journeys open the Info packages page from the sidebar", () => {
    expect(read("apps/admin/playwright.config.ts")).toContain('PACKAGES_ENABLED: "true"');
  });
});
