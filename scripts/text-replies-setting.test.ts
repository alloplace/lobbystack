import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The switch for answering texts with the receptionist, AI_TEXT_REPLIES_ENABLED,
// lets each business turn on Answer texts and lets the worker answer
// (docs/roadmap/sms-ai-replies.md). It reaches the admin and the worker
// however a deployment starts them, the same on both, and stays off unless
// someone sets it.

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the switch for answering texts", () => {
  it("is off in the env file, the Railway template and Docker Compose, which hands over only the variables it lists", () => {
    expect(read(".env.example")).toMatch(/^AI_TEXT_REPLIES_ENABLED=false$/m);
    const template = read(".railway/template.ts");
    expect(template).toContain('AI_TEXT_REPLIES_ENABLED: "false"');
    expect(template).toContain('AI_TEXT_REPLIES_ENABLED: "${{admin.AI_TEXT_REPLIES_ENABLED}}"');
    expect(read("docker-compose.yml").match(/AI_TEXT_REPLIES_ENABLED: \$\{AI_TEXT_REPLIES_ENABLED:-false\}/g)).toHaveLength(2);
  });

  it("is documented with the other variables", () => {
    expect(read("docs/deployment/guide/appendix-a-variables.md")).toMatch(/^\| `AI_TEXT_REPLIES_ENABLED` \| The admin and the worker, the same \|/m);
  });
});

// The deployment's cap on replies a day, AI_TEXT_REPLIES_PER_DAY, which only
// the worker reads: empty for the default, 2,000, and kept as the operator
// sets it.
describe("the deployment's cap on replies a day", () => {
  it("is empty in the env file and Docker Compose, and kept by the Railway template, on the worker", () => {
    expect(read(".env.example")).toMatch(/^AI_TEXT_REPLIES_PER_DAY=$/m);
    const template = read(".railway/template.ts");
    expect(template.match(/AI_TEXT_REPLIES_PER_DAY: preserve\(\)/g)).toHaveLength(1);
    expect(template.indexOf("AI_TEXT_REPLIES_PER_DAY: preserve()")).toBeGreaterThan(template.indexOf('AI_TEXT_REPLIES_ENABLED: "${{admin.AI_TEXT_REPLIES_ENABLED}}"'));
    const compose = read("docker-compose.yml");
    expect(compose.match(/AI_TEXT_REPLIES_PER_DAY: \$\{AI_TEXT_REPLIES_PER_DAY:-\}/g)).toHaveLength(1);
    expect(compose.indexOf("AI_TEXT_REPLIES_PER_DAY:")).toBeGreaterThan(compose.indexOf("\n  worker:"));
  });

  it("is documented with the other variables", () => {
    expect(read("docs/deployment/guide/appendix-a-variables.md")).toMatch(/^\| `AI_TEXT_REPLIES_PER_DAY` \| The worker \|/m);
  });
});

// Whether the receptionist looks at the pictures customers text,
// AI_TEXT_REPLIES_PICTURES, which only the worker reads: off unless the
// operator turns it on, and kept as they set it.
describe("the switch for the pictures the receptionist looks at", () => {
  it("is off in the env file and Docker Compose, and kept by the Railway template, on the worker only", () => {
    expect(read(".env.example")).toMatch(/^AI_TEXT_REPLIES_PICTURES=false$/m);
    const template = read(".railway/template.ts");
    expect(template.match(/AI_TEXT_REPLIES_PICTURES: preserve\(\)/g)).toHaveLength(1);
    expect(template.indexOf("AI_TEXT_REPLIES_PICTURES: preserve()")).toBeGreaterThan(template.indexOf('AI_TEXT_REPLIES_ENABLED: "${{admin.AI_TEXT_REPLIES_ENABLED}}"'));
    const compose = read("docker-compose.yml");
    expect(compose.match(/AI_TEXT_REPLIES_PICTURES: \$\{AI_TEXT_REPLIES_PICTURES:-false\}/g)).toHaveLength(1);
    expect(compose.indexOf("AI_TEXT_REPLIES_PICTURES:")).toBeGreaterThan(compose.indexOf("\n  worker:"));
  });

  it("is documented with the other variables", () => {
    expect(read("docs/deployment/guide/appendix-a-variables.md")).toMatch(/^\| `AI_TEXT_REPLIES_PICTURES` \| The worker \|/m);
  });
});
