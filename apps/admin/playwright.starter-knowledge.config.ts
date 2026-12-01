import { defineConfig } from "@playwright/test";

import journeys from "./playwright.config";
import { journeyReporters } from "./playwright-journey-report";

// The same build as the other browser journeys, started with industry starter
// knowledge switched on (docs/features/starter-knowledge.md): onboarding's
// last step asks for the industry, and the Knowledge page shows its card. It
// also leaves one industry out of what it offers, so the journey sees a
// deployment's own choice of industries reach both pickers. The other
// journeys' server has starter knowledge off, so their last step is the
// attribution step and the visual parity journeys see the screens they were
// certified on. It listens on the port after the plan step's server, so no
// server answers for another's journeys.
const openBaseURL = new URL(journeys.use?.baseURL ?? "http://localhost:13000");
const baseURL = process.env.PLAYWRIGHT_STARTER_KNOWLEDGE_BASE_URL ?? `${openBaseURL.protocol}//${openBaseURL.hostname}:${Number(openBaseURL.port || "13000") + 5}`;
const server = Array.isArray(journeys.webServer) ? journeys.webServer[0] : journeys.webServer;
if (!server) throw new Error("playwright.config.ts no longer starts a server for the starter knowledge journey to copy.");

export default defineConfig({
  ...journeys,
  testMatch: "**/starter-knowledge.e2e.ts",
  testIgnore: [],
  reporter: journeyReporters("starter-knowledge"),
  use: { ...journeys.use, baseURL },
  webServer: {
    ...server,
    url: `${baseURL}/login`,
    env: {
      ...server.env,
      PORT: new URL(baseURL).port,
      APP_BASE_URL: baseURL,
      AUTH_TRUSTED_ORIGINS: baseURL,
      STARTER_KNOWLEDGE_ENABLED: "true",
      STARTER_KNOWLEDGE_EXCLUDE: "auto_repair",
    },
  },
});
