import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

import { coverageConfig } from "../../vitest.coverage.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@lobbystack/agent-core": `${root}/packages/agent-core/src/index.ts`,
      "@lobbystack/contracts": `${root}/packages/contracts/src/index.ts`,
      "@lobbystack/db": `${root}/packages/db/src/index.ts`,
      "@lobbystack/domain": `${root}/packages/domain/src/index.ts`,
      "@lobbystack/jobs": `${root}/packages/jobs/src/index.ts`,
      "@lobbystack/providers/ai/embeddingProvider": `${root}/packages/providers/src/ai/embeddingProvider.ts`,
      "@lobbystack/providers/billing/factory": `${root}/packages/providers/src/billing/factory.ts`,
      "@lobbystack/providers/billing/types": `${root}/packages/providers/src/billing/types.ts`,
      "@lobbystack/providers/billing/usage": `${root}/packages/providers/src/billing/usage.ts`,
      "@lobbystack/providers/crawling/firecrawl": `${root}/packages/providers/src/crawling/firecrawl.ts`,
      "@lobbystack/providers/crawling/urlSafety": `${root}/packages/providers/src/crawling/urlSafety.ts`,
      "@lobbystack/providers/crypto/secretBox": `${root}/packages/providers/src/crypto/secretBox.ts`,
      "@lobbystack/providers/email/infoPackageEmail": `${root}/packages/providers/src/email/infoPackageEmail.ts`,
      "@lobbystack/providers/email/packageMailer": `${root}/packages/providers/src/email/packageMailer.ts`,
      "@lobbystack/providers/email/smtp": `${root}/packages/providers/src/email/smtp.ts`,
      "@lobbystack/providers/calendars/types": `${root}/packages/providers/src/calendars/types.ts`,
      "@lobbystack/providers/google/calendar": `${root}/packages/providers/src/google/calendar.ts`,
      "@lobbystack/providers/microsoft/calendar": `${root}/packages/providers/src/microsoft/calendar.ts`,
      "@lobbystack/providers/polar/adapter": `${root}/packages/providers/src/polar/adapter.ts`,
      "@lobbystack/providers/polar/polarCatalog": `${root}/packages/providers/src/polar/polarCatalog.ts`,
      "@lobbystack/providers/polar/polarBilling": `${root}/packages/providers/src/polar/polarBilling.ts`,
      "@lobbystack/providers/schedulers/access": `${root}/packages/providers/src/schedulers/access.ts`,
      "@lobbystack/providers/schedulers/types": `${root}/packages/providers/src/schedulers/types.ts`,
      "@lobbystack/providers/stripe/adapter": `${root}/packages/providers/src/stripe/adapter.ts`,
      "@lobbystack/providers/stripe/fake": `${root}/packages/providers/src/stripe/fake/index.ts`,
      "@lobbystack/providers/storage/provider": `${root}/packages/providers/src/storage/provider.ts`,
      "@lobbystack/providers/twilio/twilioProvider": `${root}/packages/providers/src/twilio/twilioProvider.ts`,
      "@lobbystack/providers": `${root}/packages/providers/src/index.ts`,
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
    environment: "node",
    exclude: ["**/node_modules/**", "**/dist/**"],
    coverage: coverageConfig,
  },
});
