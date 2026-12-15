import type { NextConfig } from "next";
import { withPostHogConfig } from "@posthog/nextjs-config";

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { publicAssetVersion } from "./asset-version";
import { displayVersion, releaseVersion } from "./src/lib/release-version";
import { brandLogoSecurityHeaders, embeddableSecurityHeaders, entryLinkSecurityHeaders, publicProfileSecurityHeaders, securityHeaders, toNextHeaderList } from "./security-headers";

// One release identifies the build everywhere: browser error reports, the source
// maps uploaded to PostHog, and the deployment ID below.
const serviceVersion = releaseVersion();

// The commit of the checkout being built, for a build that Railway or the image
// workflow did not name. Docker builds leave .git out and find none.
function checkoutCommit(): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 });
  } catch {
    return undefined;
  }
}

const nextConfig: NextConfig = {
  // PostHog's source map step writes the release ID into each JS chunk after
  // Turbopack has named it, so a chunk that did not change keeps its URL while
  // its bytes change. Browsers cache those URLs as immutable and kept running
  // chunks stamped with an old release. The deployment ID adds `?dpl=` to every
  // asset URL, so each deploy's chunks are fetched fresh.
  ...(serviceVersion === "development" ? {} : { deploymentId: serviceVersion }),
  // Extra hosts (e.g. an ngrok tunnel) that may load dev-only resources such as HMR.
  allowedDevOrigins: (process.env.ALLOWED_DEV_ORIGINS ?? "").split(",").map((host) => host.trim()).filter(Boolean),
  experimental: {
    preloadEntriesOnStart: false,
    requestInsights: process.env.NODE_ENV === "development",
    // proxy.ts runs on every API route, so Next.js reads each request's body
    // first and cuts it at 10 MB unless told more. On a server that keeps files
    // on its disk, a document is uploaded through /api/storage/local, so this
    // lets the largest one allowed (KNOWLEDGE_UPLOAD_MAX_BYTES) through whole.
    proxyClientMaxBodySize: 25 * 1024 * 1024,
  },
  // Most admin routes are intentionally dynamic and the deployment has one
  // long-lived instance. Avoid retaining Next.js' default 50 MB response cache
  // in addition to the durable application caches in Postgres and Redis.
  cacheMaxMemorySize: 0,
  env: {
    NEXT_PUBLIC_SERVICE_VERSION: serviceVersion,
    // The "version: <commit>" line under the sidebar's account menu, so anyone
    // signed in can tell which code a deployment runs.
    NEXT_PUBLIC_DISPLAY_VERSION: displayVersion(process.env, checkoutCommit),
    // Keys the immutable `?v=` asset URLs to the files' content, not to a
    // deployment variable that can stay unchanged across deploys.
    NEXT_PUBLIC_ASSET_VERSION: publicAssetVersion(resolve(process.cwd(), "public"), serviceVersion),
    NEXT_PUBLIC_DEPLOYMENT_ENVIRONMENT: process.env.RAILWAY_ENVIRONMENT_NAME ?? process.env.NODE_ENV ?? "development",
    // The address and preset the brand comes from (packages/shared/src/brands/resolve.ts),
    // fixed at build so the prerendered pages, the server and the browser all
    // show the same brand. The admin warns at start when they no longer match.
    NEXT_PUBLIC_BRAND_BASE_URL: process.env.APP_BASE_URL ?? "",
    NEXT_PUBLIC_BRAND_PRESET: process.env.BRAND_PRESET ?? "",
    // No NEXT_PUBLIC_DEPLOYMENT_MODE: browser telemetry gets the mode from the
    // server at runtime (src/lib/deployment-mode.ts).
  },
  output: "standalone",
  outputFileTracingExcludes: {
    "/*": ["./.next/dev/**/*", "./.next/cache/**/*", "./.next/standalone/**/*"],
  },
  outputFileTracingIncludes: {
    "/*": ["../../node_modules/.pnpm/@swc+helpers@*/node_modules/@swc/helpers/esm/**/*"],
  },
  transpilePackages: [
    "@lobbystack/agent-core",
    "@lobbystack/contracts",
    "@lobbystack/db",
    "@lobbystack/domain",
    "@lobbystack/jobs",
    "@lobbystack/providers",
    "@lobbystack/shared",
    "@lobbystack/starter-knowledge",
    "@lobbystack/survey-templates",
    "@lobbystack/web-voice",
  ],
  serverExternalPackages: process.env.NODE_ENV === "production"
    ? [
        "@lobbystack/telemetry/node",
        "@opentelemetry/sdk-node",
        "@opentelemetry/exporter-logs-otlp-grpc",
        "@grpc/grpc-js",
      ]
    : [],
  turbopack: {
    resolveAlias: {
      "@lobbystack/telemetry": "../../packages/telemetry/dist/index.js",
      "@lobbystack/telemetry/node": "../../packages/telemetry/dist/node.js",
      "@lobbystack/telemetry/browser": "../../packages/telemetry/dist/browser.js",
    },
  },
  poweredByHeader: false,
  async headers() {
    // The iframe document routes own their own framing policy: the global DENY
    // header must not be stamped on top of the embeddable CSP.
    const embeddable = toNextHeaderList(embeddableSecurityHeaders());
    const immutableAssetCache = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];
    const embedLoaderCache = [{ key: "Cache-Control", value: "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400" }];
    // A loader for one key carries the bubble look saved in the dashboard, so edits must reach websites quickly.
    const keyedEmbedLoaderCache = [{ key: "Cache-Control", value: "public, max-age=60, s-maxage=60" }];
    return [
      { source: "/locales/:path*", headers: immutableAssetCache },
      { source: "/brand/:path*", headers: immutableAssetCache },
      { source: "/lobbystack-logo.svg", headers: immutableAssetCache },
      { source: "/embed/embed.js", headers: immutableAssetCache },
      { source: "/((?!embed\\.js|embed/|api/branding/logo$|profile/|q/[^/]+$|d/|u/).*)", headers: toNextHeaderList(securityHeaders()) },
      { source: "/api/branding/logo", headers: toNextHeaderList(brandLogoSecurityHeaders()) },
      { source: "/q/:code", headers: toNextHeaderList(entryLinkSecurityHeaders()) },
      // A package email's download and unsubscribe pages carry their token in the address.
      { source: "/d/:path+", headers: toNextHeaderList(entryLinkSecurityHeaders()) },
      { source: "/u/:path+", headers: toNextHeaderList(entryLinkSecurityHeaders()) },
      { source: "/profile/:slug*", headers: toNextHeaderList(publicProfileSecurityHeaders()) },
      { source: "/embed.js", missing: [{ type: "query", key: "key" }], headers: [...embeddable, ...embedLoaderCache] },
      { source: "/embed.js", has: [{ type: "query", key: "key" }], headers: [...embeddable, ...keyedEmbedLoaderCache] },
      { source: "/embed/:key*", headers: embeddable },
    ];
  },
};

export default process.env.POSTHOG_SOURCEMAP_API_KEY
  ? withPostHogConfig(nextConfig, {
      personalApiKey: process.env.POSTHOG_SOURCEMAP_API_KEY,
      projectId: process.env.POSTHOG_PROJECT_ID ?? "266281",
      host: "https://us.posthog.com",
      sourcemaps: { enabled: true, releaseName: "lobbystack-admin", releaseVersion: serviceVersion, deleteAfterUpload: true },
    })
  : nextConfig;
