import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

import { coverageConfig } from "../../vitest.coverage.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@lobbystack/contracts": `${root}/packages/contracts/src/index.ts`,
      "@lobbystack/db": `${root}/packages/db/src/index.ts`,
      "@lobbystack/providers/polar/polarCatalog": `${root}/packages/providers/src/polar/polarCatalog.ts`,
      "@lobbystack/providers/crawling/urlSafety": `${root}/packages/providers/src/crawling/urlSafety.ts`,
      "@lobbystack/shared": `${root}/packages/shared/src/index.ts`,
      "@lobbystack/starter-knowledge/catalog": `${root}/packages/starter-knowledge/src/catalog.ts`,
      "@lobbystack/starter-knowledge": `${root}/packages/starter-knowledge/src/index.ts`,
      "@lobbystack/survey-templates/catalog": `${root}/packages/survey-templates/src/catalog.ts`,
      "@lobbystack/survey-templates": `${root}/packages/survey-templates/src/index.ts`,
      "@lobbystack/telemetry/node": `${root}/packages/telemetry/src/node.ts`,
      "@lobbystack/telemetry": `${root}/packages/telemetry/src/index.ts`,
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
    coverage: coverageConfig,
  },
});
