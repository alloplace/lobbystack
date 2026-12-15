import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

import { coverageConfig } from "../../vitest.coverage.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const src = fileURLToPath(new URL("./src", import.meta.url));

export default defineConfig({
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "@lobbystack/shared/product-capabilities": `${root}/packages/shared/src/product-capabilities.ts`,
      "@lobbystack/shared/brandName": `${root}/packages/shared/src/brandName.ts`,
      "@lobbystack/shared/locales": `${root}/packages/shared/src/locales.ts`,
      "@lobbystack/shared/transcript": `${root}/packages/shared/src/transcript.ts`,
      "@lobbystack/shared/widget": `${root}/packages/shared/src/widget.ts`,
      "@lobbystack/shared": `${root}/packages/shared/src/index.ts`,
      "@lobbystack/starter-knowledge/catalog": `${root}/packages/starter-knowledge/src/catalog.ts`,
      "@lobbystack/starter-knowledge": `${root}/packages/starter-knowledge/src/index.ts`,
      "@lobbystack/survey-templates/catalog": `${root}/packages/survey-templates/src/catalog.ts`,
      "@lobbystack/survey-templates": `${root}/packages/survey-templates/src/index.ts`,
      "@lobbystack/contracts": `${root}/packages/contracts/src/index.ts`,
      "@lobbystack/db": `${root}/packages/db/src/index.ts`,
      "@lobbystack/domain": `${root}/packages/domain/src/index.ts`,
      "@lobbystack/jobs": `${root}/packages/jobs/src/index.ts`,
      "@lobbystack/agent-core": `${root}/packages/agent-core/src`,
      "@lobbystack/providers/billing/errors": `${root}/packages/providers/src/billing/errors.ts`,
      "@lobbystack/providers/billing/factory": `${root}/packages/providers/src/billing/factory.ts`,
      "@lobbystack/providers/polar/polarCatalog": `${root}/packages/providers/src/polar/polarCatalog.ts`,
      "@lobbystack/providers/polar/events": `${root}/packages/providers/src/polar/events.ts`,
      "@lobbystack/providers/stripe/client": `${root}/packages/providers/src/stripe/client.ts`,
      "@lobbystack/providers/stripe/events": `${root}/packages/providers/src/stripe/events.ts`,
      "@lobbystack/providers/storage/local": `${root}/packages/providers/src/storage/local.ts`,
      "@lobbystack/providers/crawling/urlSafety": `${root}/packages/providers/src/crawling/urlSafety.ts`,
      "@lobbystack/providers/storage/provider": `${root}/packages/providers/src/storage/provider.ts`,
      "@lobbystack/providers/twilio/webhookSecurity": `${root}/packages/providers/src/twilio/webhookSecurity.ts`,
      "@lobbystack/telemetry/node": `${root}/packages/telemetry/src/node.ts`,
      "@lobbystack/telemetry/browser": `${root}/packages/telemetry/src/browser.ts`,
      "@lobbystack/telemetry/testing": `${root}/packages/telemetry/src/testing.ts`,
      "@lobbystack/telemetry": `${root}/packages/telemetry/src/index.ts`,
      "@": src,
    },
  },
  test: {
    environment: "node",
    exclude: ["**/node_modules/**", "**/.git/**", "**/.next/**"],
    // Component suites drive user-event and route navigation; the 5s default is
    // flaky when all workspaces run concurrently under `pnpm -r test`.
    testTimeout: 20000,
    hookTimeout: 20000,
    coverage: coverageConfig,
  },
});
