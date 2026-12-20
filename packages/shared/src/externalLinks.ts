/**
 * External QR links (migration 0184): a QR link that opens a web address on
 * another website rather than a receptionist's page. Its sign still carries
 * the short /q/<code> address, so each scan is counted like any link's before
 * the visitor goes on (docs/features/public-profile-and-qr.md).
 *
 * The rules keep the deployment's domain from becoming a way to disguise any
 * address: https only, on a public domain name, without a user name or a
 * password before the host, and never back to the deployment itself, which
 * could make a link that opens itself and counts each turn of the loop as a
 * scan.
 */

/** Longest web address an external link opens, after it is tidied. */
export const ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH = 2_000;

/** Why a web address can't be an external link's. */
export type ExternalLinkUrlProblem = "missing" | "invalid" | "notHttps" | "credentials" | "host" | "ownSite" | "tooLong";

export type ExternalLinkUrlResult = { url: string; problem?: undefined } | { url?: undefined; problem: ExternalLinkUrlProblem };

// Names that never reach the public internet (RFC 2606, RFC 6761, RFC 6762,
// RFC 7686, RFC 8375, and the ones ICANN keeps out of the root for clashing
// with private networks).
const PRIVATE_TOP_LEVEL_NAMES = new Set(["localhost", "local", "internal", "test", "invalid", "example", "arpa", "onion", "lan", "home", "corp", "intranet", "private"]);

// A top-level name: letters, or an internationalized one in its xn-- form. A
// number there is an IP address, which a business's page never needs.
const TOP_LEVEL_NAME = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

// Addresses typed without a scheme get https://; one with a scheme keeps it,
// so http:// and the rest are refused rather than rewritten.
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const SCHEME_WITHOUT_SLASHES = /^(?:javascript|data|vbscript|file|blob|about|mailto|tel|sms|http|https|ftp):/i;

/** A host name as the URL parser leaves it, without a dot at its end, lower-cased. */
function bareHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, "");
}

/**
 * Reads the web address an external link opens: trims it, adds https:// when
 * no scheme was typed, and gives the address as the browser's parser writes it
 * (an internationalized domain in its xn-- form), or why it can't be used.
 * `ownHosts` are the host names the deployment answers on.
 */
export function readExternalLinkUrl(value: string | null | undefined, options: { ownHosts?: readonly string[] } = {}): ExternalLinkUrlResult {
  const typed = (value ?? "").trim();
  if (!typed) return { problem: "missing" };
  const candidate = SCHEME.test(typed) || SCHEME_WITHOUT_SLASHES.test(typed) ? typed : `https://${typed.replace(/^\/+/, "")}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { problem: "invalid" };
  }
  if (parsed.protocol !== "https:") return { problem: "notHttps" };
  if (parsed.username || parsed.password) return { problem: "credentials" };
  const hostname = bareHostname(parsed.hostname);
  const labels = hostname.split(".");
  const top = labels.at(-1) ?? "";
  if (labels.length < 2 || labels.some((label) => !label) || !TOP_LEVEL_NAME.test(top) || PRIVATE_TOP_LEVEL_NAMES.has(top)) return { problem: "host" };
  if ((options.ownHosts ?? []).some((own) => bareHostname(own) === hostname)) return { problem: "ownSite" };
  if (parsed.href.length > ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH) return { problem: "tooLong" };
  return { url: parsed.href };
}

/** The host names of origins such as https://demo.alloplace.com, for `ownHosts`; values that aren't origins are left out. */
export function hostnamesOf(origins: readonly string[]): string[] {
  const names = new Set<string>();
  for (const origin of origins) {
    try {
      const hostname = bareHostname(new URL(origin).hostname);
      if (hostname) names.add(hostname);
    } catch {
      // Not an origin.
    }
  }
  return [...names];
}

/** A web address as the dashboard shows it in a narrow column: its host and path, without https:// or a closing slash. */
export function externalLinkDisplay(url: string): string {
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}${parsed.hash}`;
    return `${parsed.host}${path}`;
  } catch {
    return url.replace(/^https:\/\//, "").replace(/\/$/, "");
  }
}
