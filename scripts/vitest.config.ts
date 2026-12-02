import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("../", import.meta.url));

export default defineConfig({
  // Workspace packages from their sources, as tsx and the other packages' tests read them.
  resolve: {
    alias: {
      "@lobbystack/contracts": `${root}/packages/contracts/src/index.ts`,
      "@lobbystack/db": `${root}/packages/db/src/index.ts`,
      "@lobbystack/jobs": `${root}/packages/jobs/src/index.ts`,
      "@lobbystack/providers/polar/polarCatalog": `${root}/packages/providers/src/polar/polarCatalog.ts`,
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
    include: ["scripts/**/*.test.ts"],
  },
});
