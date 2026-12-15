import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The info packages switch, PACKAGES_ENABLED, shows the sidebar's Autoresponders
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

  it("comes with the package emails' three settings, left unset everywhere: the worker's Resend key and sending address, and the hourly limit the admin and the worker share", () => {
    const env = read(".env.example");
    for (const name of ["RESEND_API_KEY", "PACKAGE_EMAIL_FROM", "PACKAGE_EMAILS_PER_HOUR"]) expect(env).toMatch(new RegExp(`^${name}=$`, "m"));
    const template = read(".railway/template.ts");
    expect(template).toContain("PACKAGE_EMAILS_PER_HOUR: preserve()");
    expect(template).toContain('PACKAGE_EMAILS_PER_HOUR: "${{admin.PACKAGE_EMAILS_PER_HOUR}}"');
    expect(template).toContain("RESEND_API_KEY: preserve()");
    expect(template).toContain("PACKAGE_EMAIL_FROM: preserve()");
    const compose = read("docker-compose.yml");
    expect(compose.match(/PACKAGE_EMAILS_PER_HOUR: \$\{PACKAGE_EMAILS_PER_HOUR:-\}/g)).toHaveLength(2);
    expect(compose.match(/RESEND_API_KEY: \$\{RESEND_API_KEY:-\}/g)).toHaveLength(1);
    expect(compose.match(/PACKAGE_EMAIL_FROM: \$\{PACKAGE_EMAIL_FROM:-\}/g)).toHaveLength(1);
  });

  it("is on for the journeys' server, whose package journeys open the Autoresponders page from the sidebar", () => {
    expect(read("apps/admin/playwright.config.ts")).toContain('PACKAGES_ENABLED: "true"');
  });
});
