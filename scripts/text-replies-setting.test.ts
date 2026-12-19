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
