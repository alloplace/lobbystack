import { envFlag } from "@lobbystack/shared";

import { jsonError } from "@/lib/api-helpers";

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * Whether the dashboard offers info packages: the Autoresponders link in the
 * sidebar, the pages it leads to and their API routes
 * (docs/features/info-packages.md#switch-info-packages-on). Off unless
 * PACKAGES_ENABLED is set to true, so a deployment shows no package until its
 * operator turns them on.
 */
export function packagesEnabled(env: Environment = process.env): boolean {
  return envFlag(env, "PACKAGES_ENABLED");
}

/** Throws a 404 answer for a package route while packages are off, as if the route weren't there. */
export function requirePackagesEnabled(env: Environment = process.env): void {
  if (!packagesEnabled(env)) throw jsonError("Not found.", 404, "not_found");
}
